# Architecture

Rigdue is one Cloudflare Worker with two jobs: serve a JSON API under `/api/*`, and serve the static
single-page interface from `public/`. There is no framework, no bundler and no build step — the files in the
repository are exactly the files that are deployed.

## Request flow

```
GET /                        -> env.ASSETS (public/index.html)
GET /api/health              -> store probe
GET /api/fuel                -> EIA weekly diesel price (cached six hours)
GET /api/carriers            -> the signed-in account's carriers, else every stored carrier
GET /api/auth/me             -> the session's account and carriers
POST /api/auth/register|login|logout -> accounts and sessions
GET /api/report/264184       -> store.getCarrier() -> census/SAFER/MOTUS + save if missing -> buildReport()
GET /api/carrier/264184/safety -> the four SMS tables (skipped when the stored snapshot is fresh) -> buildReport()
anything else (404, GET)     -> index.html (single page, hash routing)
```

`worker/index.js` is the whole router. API responses are `content-type: application/json` with
`cache-control: no-store`, because a report is derived from today's date. Unhandled errors log the stack and
return `{ error: "Unexpected server error" }` with status 500 rather than leaking internals.

## Modules

| Module | Responsibility | I/O |
| --- | --- | --- |
| `worker/index.js` | routing, JSON envelopes, asset fallback | yes |
| `worker/rules.js` | the twenty-three checks, scoring, calendar, CSA rows | **none — pure** |
| `worker/store.js` | D1 and in-memory stores, schema migrations, carrier upsert, date materialisation | D1 |
| `worker/fmcsa.js` | live lookup: census feed + SAFER snapshot (keyless), QCMobile when a WebKey is set | HTTP |
| `worker/motus.js` | MOTUS filings merged into the record: insurance on file vs required, BOC-3 agent, grant date, suspension orders | HTTP |
| `worker/sms.js` | SMS open data: measure and alert per BASIC, recent inspections and violations, repeat codes, crashes, inspection VINs | HTTP |
| `worker/equipment.js` | NHTSA vPIC VIN decode and recall campaigns, cached per isolate | HTTP |
| `worker/fuel.js` | weekly U.S. diesel price for the cost-per-mile panel; EIA v2 API or its public weekly page, cached six hours | HTTP |
| `worker/auth.js` | password hashing, session tokens, cookie serialisation | **none — pure** |
| `worker/calendar.js` | the `.ics` calendar file and the weekly digest text | **none — pure** |

`rules.js` is deliberately pure: `buildReport(record, now = new Date())` takes a carrier record, its drivers
and its BASIC rows, and returns the report object. That makes the domain logic testable without a database, a
network or a clock, and keeps the Worker handler thin.

## Data model

One carrier record per USDOT number, with three related collections:

- **carrier** — identity (`dot`, `legal_name`, `dba_name`, `state`), authority (`authority_status`,
  `authority_granted`, `boc3_on_file`, `authority_types`), registration (`mcs150_date`, `ucr_year`,
  `irp_year`), insurance (`insurance_expiry`, `insurance_carrier`), fleet size (`power_units`), safety
  (`safety_rating`, `out_of_service_date`, `safety_json`), the MOTUS filings (`motus_json`) and drug-program
  coverage (`random_pool_pct`).
- **drivers** — `name`, `cdl_expiry`, `med_card_expiry`, `mvr_date`, `clearinghouse_query_date`. Dates only.
- **basics** — one row per CSA BASIC: `basic_key`, `percentile` (nullable), `violations`, `inspections`.

The schema is in [DATA.md](DATA.md).

## Reports

`buildReport` produces:

- `score` (0–100), `grade` (`ready` / `watch` / `action`), `gradeLabel`, and per-severity `counts`;
- `gaps` — every triggered check, sorted critical → warning → upcoming, then by due date;
- `calendar` — the dated subset within 365 days, ascending;
- `drivers` — one summary row per driver with days remaining on each document;
- `basics` — all seven BASICs with their percentile and threshold flag;
- `safety` — the SAFER 24-month inspection and crash counts, rendered above the BASICs;
- `carrier` — a trimmed carrier block for the header, including the MOTUS filings;
- `unverified` — the fields no public FMCSA source publishes.

Scoring is a penalty model: `critical = 16`, `warning = 7`, `info = 2`, subtracted from 100 and floored at 4
(so a badly non-compliant carrier still shows a number rather than a broken-looking zero). Grades: ≥85 Ready,
≥60 Needs attention, otherwise Action needed. Any record that still has unverified fields is capped at 79, so
a carrier is never called *Ready* on partial evidence.

## Dates as day offsets

A stored numeric date is a **day offset** from today; `store.js` turns it into an ISO date at read time
(`materialize`) and passes ISO strings through unchanged. Live lookups write ISO dates, so the offset form now
exists only as tolerance for rows written by the old demo seed.

This exists because of a real defect: when the dataset was stored as absolute dates computed at module load, a
runtime with a frozen clock produced 1970-01-01 rows and a registration year of 1970, which poisoned the
scoring. `ensureSchema()` no longer seeds or rebuilds anything — it creates tables, adds the post-release
columns, and deletes any leftover demo rows (`source IS NULL`) once.

## Stores

`getStore(env)` returns a D1-backed store when `env.DB` exists, and falls back to an in-memory store if D1
throws. D1 layout: `carriers` (PK `dot`), `drivers` (FK `dot`), `basics` (PK `dot, basic_key`), created with
`CREATE TABLE IF NOT EXISTS` on first request. A lookup is upserted into `carriers` on `dot`, so the carrier
list is exactly the set of carriers anyone has checked.

The memory store is not a test double bolted on: it is the default local experience and the safety net in
production if the binding is missing.

## Front end

`public/app.js` is a single module: fetch, render, print. The report is plain template strings with an `esc()`
helper on every interpolated string, so carrier names and driver names cannot inject markup.

Two levels of navigation, both hash-based:

- top-level views — `#check` (default), `#features` (the 36-slide tour), `#about` (the product) and `#about-us` (the team);
- report tabs — Gaps, 12-month calendar, Your records, Drivers, Safety (CSA), Trucks & recalls, Cost per mile — and `#check/<tab>` opens one of them;
- account panels — `#account/<section>` (`calendar`, `team`, `email`, `files`, `broker`, `binder`, `password`, `changes`) opens the account view scrolled to that panel.

A feature slide links to the exact screen for its feature. `/features/NN` is the share address: the Worker puts slide NN's title, text and photo in the `og:` and `twitter:` card and in the preload hint, and the tour opens that slide. `#features/NN` opens slide NN directly. Without JavaScript, the page carries a static list of the 36 features (`<noscript>`), and `features.js` hides its own fallback copy when the deck builds.

Printing is a stylesheet concern, not a second renderer: `@media print` hides the chrome, the tabs and the
about views, and prints the visible panel as a one-page snapshot.

## Accounts

Registration is email and password only. `worker/auth.js` hashes the password with PBKDF2-SHA-256 (100,000
iterations, 16-byte salt — the Workers runtime caps PBKDF2 at 100,000) and stores algorithm, cost, salt and hash in one column, so the cost can be raised later
and old rows still verify. A login stores a random 32-byte token in an `HttpOnly; SameSite=Lax` cookie and keeps only
the token's SHA-256 in `sessions`, so a copy of the database cannot be replayed as a login. Sessions last 30 days.

A signed-in lookup writes a `user_carriers` row, which is what makes the carrier list personal and what authorises
`PUT profile` / `POST drivers` without the shared edit code. Anonymous reads are unchanged: any USDOT number is still
public to look up. Ten failed passwords from one address in ten minutes are refused per isolate; that counter is not
shared between isolates, so a distributed attempt is only slowed.

The interface puts the two forms on the `#account` view and swaps that view for the signed-in panel. It learns the
account from `GET /api/auth/me`, never from a value it stores itself.

## Accounts, seats and the calendar

A signed-in account owns three things: a list of carriers (`user_carriers`), a private calendar token, and the
items it has ticked off (`done_items`). A team invite copies the owner's carriers into the invitee's list with
`shared_by` set and a role. A `viewer` can open a report and read the calendar, but `writeProblem` refuses a
profile or driver write. Removing a member deletes the rows that member got from that owner.

`applyDone(report, doneKeys)` in `rules.js` removes ticked gaps and recomputes counts, score and grade with the
same weights as `buildReport`. The rule itself never changes, so clearing the tick puts the finding back. The
tick is per account, not per carrier: a spouse and a dispatcher keep their own checklists.

Automation: `worker/calendar.js` turns each carrier's calendar items into `VEVENT`s with a stable UID, so a date
that moves updates the existing event. `GET /api/calendar/:token.ics` reads without a cookie — the token is the
key, which is why the account page says to treat it like a password. Two Cron Triggers run: `0 13 * * 1` for the
Monday digest and `30 13 * * *` for the reminder pass, both through the same Resend sender as the contact form.
`event.cron` decides which job runs, so the digest is not sent seven times a week.

A carrier has one owner (`carrier_owners`). The first signed-in lookup claims it; a later account can still read
the report but does not join its list, and the page says why. A team invite is the supported way to share it.
The owner can publish a `share_token`, and `/b/<token>` renders the same report as a read-only HTML page for a
broker. Files (`documents`) are stored as base64 in D1, capped at 1.4 MB, because a bucket is another service and
a carrier's proof files are small. `visits` keeps the last score and gap keys per account, so the next report can
say what moved; writes do not update it, so a save shows up as a change on the next load.

Reminders use three bands (31–90, 8–30 and 0–7 days). A band covers a range rather than one exact day, so a
missed cron run does not lose the notice. `reminders` records each item and band that was sent. Passwordless
sign-in reuses `email_tokens` with kind `login` and a 15-minute life, and the link is only sent to an address
that already has an account.

## Deployment

`deploy.json` is a Workers static-assets manifest. Every worker module is listed explicitly — the platform
resolves imports from the module list, so an import of `./rules.js` fails silently if that file is not in the
manifest. `spa: false`, and the Worker itself falls back to `index.html` for unknown GET paths.

## Known limits

- Email only leaves the Worker when `RESEND_API_KEY` is set. Without it, reset, confirmation, invite and
  reminder links are logged and never sent, and the pages say so.
- A proof file is capped at 1.4 MB and 20 per carrier; a scanned ten-page policy will not fit.
- The broker page shows the owner's view, including items the owner marked done. It is not a separate audit.
- The failed-login counter lives in one isolate's memory, so it slows a brute-force attempt but does not stop it
  across isolates.
- Reports are computed per request, so a reminder email reads each carrier's report once on the way out.
- `authority_granted` comes from MOTUS when FMCSA has a record; for a carrier MOTUS has never seen it stays
  null, so new-entrant timing is unknown for that record.
- The insurance filing, the minimum it must meet, the BOC-3 agent and the grant date are all published by
  MOTUS. The insurance **renewal date**, the UCR and IRP years are published nowhere, so they need carrier
  input and a record missing them is capped at 79.
- The cost-per-mile panel prices fuel only. MPG, monthly miles and every non-fuel cost stay the carrier's own
  numbers in the browser; no default is invented.

## Routes added after the first release

```
GET  /api/search?name=            -> public census file by company name (max 8 matches)
GET  /api/rules                   -> every check, its citation, the review date, the change log
GET  /insurance                   -> static insurance page (insurance.html)
POST /api/carrier/:dot/drivers/:id/link   -> one-use driver link, 7 days
GET  /d/:token                    -> the driver's own form (token is the only key)
POST /api/driver-link/:token      -> driver dates plus an optional file; the link then stops
PUT  /api/carrier/:dot/wait/:key  -> park an item on someone, with a date and a note
DEL  /api/carrier/:dot/wait/:key  -> unpark it
GET  /api/carrier/:dot/binder     -> printable audit binder (signed in, carrier on the account)
POST /api/feedback                -> tester feedback: one check on the report, or the binder box; saved in `feedback`, read with `npm run feedback`
POST /api/account/password        -> change the password, sign out the other devices
GET|POST /api/account/sessions    -> list signed-in devices, or sign out the others
GET  /api/account/export.json     -> the whole account in one JSON file
GET  /features/NN                 -> index.html with slide NN in the link preview meta
```

Every non-GET request is refused unless its `Origin` is this site (`crossOrigin()` in `worker/index.js`).
Responses carry a content security policy, `nosniff`, `frame-ancestors 'none'` and a referrer policy
(`harden()`), so a stored file cannot run script in the site's name.
