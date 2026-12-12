# Rigdue

**FMCSA compliance calendar and readiness report for small US motor carriers (1–20 power units).**

Enter a USDOT number and Rigdue returns every registration, insurance filing, safety window and driver
document that is late or about to expire — ranked by severity, each with the regulation behind it and the
concrete next step.

> Informational tool. Not legal advice. Not affiliated with, endorsed by, or acting for FMCSA or the
> U.S. Department of Transportation.

---

## Status

| | |
| --- | --- |
| Stage | Working prototype, deployed |
| Live (own Cloudflare account) | https://rigdue.hossam-8200.workers.dev |
| Freebuff Sites (original build) | `truckfile-89m0sp` — unpublished 2026-12-06 |
| Preview | `truckfile-89m0sp-preview` — unpublished 2026-12-06 |
| Runtime | Cloudflare Workers (ES modules) + D1 + static assets |
| Live FMCSA data | On by default, keyless: DOT open-data census feed, the SAFER company snapshot and MOTUS filings (`FMCSA_WEBKEY` optional enrichment) |
| Carrier records | Real FMCSA records only. No demo carriers are seeded; every stored carrier came from a lookup |

The deployed hostname still carries the project's first working title, *truckfile*. The product name is
**Rigdue**.

## What it does

- **Readiness score** — 0–100 with a *Ready / Needs attention / Action needed* grade.
- **Accounts** — register with an email and password. A signed-in lookup joins your own carrier list, and those
  carriers accept your dates without the shared edit code. Reading a report needs no account.
- **Dashboard** — every carrier on the account, sorted by score, with its next deadline.
- **Calendar subscription** — one private `.ics` link that puts every deadline into Google Calendar, Outlook or
  the phone calendar.
- **Done tracking** — tick an item off and the score is recomputed from what is left; the rule itself is untouched.
- **Reset and confirmation email** — a one-use link for a forgotten password, and an address confirmation.
- **Team seats** — invite a dispatcher, a spouse or a bookkeeper as an editor or a viewer.
- **Export** — the gap list as CSV or JSON, and a print sheet headed with the account.
- **Printable checklists** — the driver qualification file and the new-entrant audit, on two sheets.
- **Monday digest** — a weekly email of what is due in the next 30 days, sent by a Cron Trigger.
- **Dated reminders** — an email as each deadline comes within 90, 30 and 7 days, once per deadline.
- **One owner per carrier** — the first account that checks a carrier owns it and its dates. A second account can read the report; it changes dates only when the owner invites it.
- **Files** — upload the insurance certificate, medical cards or MVRs to a carrier (up to 1.4 MB each) and keep the proof beside the date.
- **Broker status page** — a read-only `/b/<token>` page with authority, insurance dates and open items, for a broker, insurer or shipper.
- **Passwordless sign-in** — a one-use email link, valid 15 minutes, instead of a password.
- **Search, sort and what changed** — find a saved carrier by name or USDOT, sort by the next deadline, and read what moved since your last visit.
- **Company-name lookup** — a new carrier often knows its name before its USDOT number. `/api/search?name=` reads the public census file and returns the matching USDOT numbers.
- **Driver self-service link** — the office makes a one-use, 7-day `/d/<token>` link for one driver. The driver enters their own CDL, medical card, MVR and Clearinghouse dates and can photograph the card; the file lands in the carrier's file list.
- **Driver file meter** — per driver, the four items Rigdue can see (CDL, medical card, MVR, Clearinghouse) as 0/4 to 4/4, with what is missing named.
- **Filing check against your records** — the FMCSA MOTUS filing, the insurer on it and the renewal date you entered are compared, and a disagreement is named before it costs the authority.
- **Insurance page** — `/insurance` explains financial responsibility in plain English with a working USDOT check of the filing on file, the required minimum, the insurer, the BOC-3 agent and the authority date.
- **Rule review page** — `/api/rules` and `#rules` list every check, its citation, the date it was last read against the regulation, and what changed. The same date is on each report.
- **Audit binder** — a printable `/api/carrier/<dot>/binder` set: carrier record, open items with the next step, driver dates and the files on hand, in the order an auditor asks.
- **Waiting on someone** — park an item on the insurer, an agent or a state, with a date and a note. It stays in the list and in the score, because a parked item is not a closed one.
- **Password and devices** — change the password while signed in (it signs out the other devices), list the signed-in devices and sign them out from one place.
- **Account export** — every carrier, entered date, driver and file name in one JSON file.
- **Severity-ranked gaps** — what is wrong, why it costs money, and what to do, each with its regulatory source.
- **Twelve-month calendar** — every dated obligation for the next year, in the order it will hit.
- **Your records** — the dates FMCSA never publishes (insurance expiry, UCR and IRP years, BOC-3, authority grant) plus CDL, medical card, MVR and Clearinghouse dates per driver. Entering them turns the gap list into a real expiry calendar and lifts the score cap.
- **Driver file tracker** — CDL, DOT medical card, annual MVR and Clearinghouse annual query per driver.
- **Filings from FMCSA's register** — the liability insurance actually on file against the minimum required, the BOC-3 process agent, the authority grant date and any suspension or revocation order, read from MOTUS (the system that replaced Licensing & Insurance on 14 May 2026).
- **Real CSA data** — the measured rate per BASIC and FMCSA's own alert flag from the Safety Measurement System, with the inspections and violations behind them in plain English, and the defects written up again and again.
- **Trucks and recalls** — the VINs from the carrier's roadside inspections, decoded through NHTSA vPIC, with every open NHTSA safety recall on those make, model and year trucks. Any other VIN can be checked by hand.
- **Cost per mile** — the national weekly diesel price from the EIA, and what that makes fuel cost per mile at the carrier's own MPG and monthly miles.
- **Printable snapshot** — a one-page summary for a broker, insurer or new-entrant auditor.
- **Real carrier data** — any USDOT number resolves to its FMCSA record: legal name, USDOT status, operating authority, MCS-150 date, 24 months of roadside inspections and 24 months of crashes, straight from the SAFER snapshot.

Twenty-three checks in total: fifteen registration, insurance, safety-window, crash-record and driver checks,
the seven CSA BASICs measured against FMCSA's alert flag, and repeat violations at the same defect. The full
list with triggers, severities and citations is in [docs/RULES.md](docs/RULES.md).

## Run locally

```bash
node scripts/dev.mjs        # http://localhost:3002
PORT=3010 node scripts/dev.mjs
```

No dependencies and no build step. The Worker handler runs on plain Node with a small file-backed assets
shim, and falls back to an in-memory store when no D1 binding is present.

## API

| Method | Path | Returns |
| --- | --- | --- |
| `GET` | `/api/health` | `{ ok, store: "d1" \| "memory", fmcsa: boolean, safer: boolean, motus: boolean, sms: boolean, equipment: "nhtsa", fuel: "eia" }` |
| `GET` | `/api/carriers` | carriers already looked up and saved, with source and last check time — your own list when signed in |
| `POST` | `/api/auth/register` | create an account with email and password; starts a session |
| `POST` | `/api/auth/login` | sign in and start a session |
| `POST` | `/api/auth/logout` | end the session and clear the cookie |
| `GET` | `/api/auth/me` | the signed-in account, its carriers and its calendar link, or `{ user: null }` |
| `POST` | `/api/auth/forgot` | create a password-reset link (emailed when `RESEND_API_KEY` is set) |
| `POST` | `/api/auth/reset` | set a new password from a reset link |
| `POST` | `/api/auth/verify` | confirm an address from a one-use link |
| `POST` | `/api/auth/link` | email a one-use sign-in link (15 minutes); the answer is the same for an unknown address |
| `POST` | `/api/auth/login-link` | exchange a sign-in link token for a session |
| `GET` `POST` | `/api/account/share?dot=` | the read-only broker link for a carrier; `POST` makes or rotates it (owner only) |
| `POST` | `/api/account/test-email` | send the account a test message, to prove mail delivery works |
| `GET` `POST` | `/api/carrier/:dot/documents` | list or upload a proof file (base64 JSON, 1.4 MB cap, 20 per carrier) |
| `GET` `DELETE` | `/api/documents/:id` | read or delete one stored file |
| `GET` | `/b/:token` | the broker status page, no cookie (the token is the key) |
| `GET` | `/api/dashboard` | each carrier on the account with score, grade, next deadline |
| `GET` | `/api/calendar/:token.ics` | every deadline as a calendar file (no cookie; the token is the key) |
| `GET` | `/api/export/:dot.csv` | the gap list as CSV (or `.json`) |
| `PUT` `DELETE` | `/api/carrier/:dot/done/:key` | tick an item off, or put it back |
| `GET` `POST` | `/api/team`, `/api/team/invite`, `/api/team/accept`, `/api/team/remove` | seats |
| `GET` | `/api/digest/preview` | the Monday email as text |
| `GET` | `/api/report/:dot` | the full report for one USDOT number (404 if unknown) |
| `PUT` | `/api/carrier/:dot/profile` | save insurance expiry and carrier, UCR/IRP year, BOC-3 status and agent, authority grant date; returns the rebuilt report |
| `POST` | `/api/carrier/:dot/drivers` | add a driver with CDL, medical card, MVR and Clearinghouse dates |
| `DELETE` | `/api/carrier/:dot/drivers/:id` | remove a driver and their dates |
| `POST` | `/api/contact` | contact-form submission; saved in `messages`, emailed through Resend when `RESEND_API_KEY` is set |
| `POST` | `/api/feedback` | tester feedback from one check, or from the box on the audit binder; saved in `feedback` |
| `GET` | `/api/fuel` | the weekly U.S. diesel price the cost-per-mile panel uses (EIA, cached six hours) |
| `GET` | `/api/equipment/:dot` | the carrier's trucks decoded from its inspection VINs, with open NHTSA recalls |
| `GET` | `/api/vin?vin=…` | one VIN decoded through NHTSA vPIC and checked against the recall database |

The three endpoints that write carrier records — `PUT profile`, `POST drivers`, `DELETE drivers/:id` — accept either
the `x-rigdue-code` header set to the deployment's `EDIT_CODE`, or a signed-in account that has looked that carrier
up. Without either they answer 401 (or 403 when signed in but the carrier is not on your list), and while no code is
configured they answer 503. Reads stay public.

Accounts use a password hashed with PBKDF2-SHA-256 and a 30-day session in an `HttpOnly` cookie; only the SHA-256
of the session token is stored. Ten wrong passwords from one address in ten minutes are refused.

```bash
curl -s localhost:3002/api/health
curl -s localhost:3002/api/report/264184 | head -40
curl -s localhost:3002/api/fuel
```

## Deploy

`deploy.json` is the Workers manifest: one ES-module entrypoint, all ten worker modules listed explicitly
(so the relative imports resolve), and `public/` served as static assets.

Bindings:

- **`DB`** — D1 database. Optional. Tables are created on the first request and looked-up carriers are upserted
  into them; demo rows from earlier builds are deleted once on startup. Without D1 the app keeps carriers in memory.
- **`FMCSA_WEBKEY`** — optional secret, not required. Unknown USDOT numbers are resolved live from the FMCSA
  public census feed; when this secret is set, the QCMobile API is tried first and the public feed is the fallback.
- **`EDIT_CODE`** — the code that opens writes (records and drivers). Set as a Worker secret; the interface offers
  an edit-code field and remembers it in that browser. Unset means every write is refused, so set it before use.
- **Cron Trigger** — `0 13 * * 1` in `wrangler.jsonc` runs the Monday digest, and `30 13 * * *` runs the
  daily reminder pass (90, 30 and 7 days). The digest only fires on the Monday trigger. Both email through
  `RESEND_API_KEY`; without that key they log one line and send nothing.
- **`EIA_API_KEY`** — optional secret. Without it the weekly diesel price is read from the EIA's public weekly
  page; with a free key from <https://www.eia.gov/opendata/register.php> the same series is read from the v2 API.
- **Tester feedback** — read with `npm run feedback` (a D1 query for the newest 50 notes). Each note is also
  emailed when `RESEND_API_KEY` is set, so the mailbox works as an inbox.
- **`RESEND_API_KEY`** — optional secret. When set, `POST /api/contact` emails each submission to
  `hossam.8200@gmail.com` through Resend; without it the message is still saved in D1 and the form says so.
  `CONTACT_TO` and `CONTACT_FROM` override the defaults if the mailbox or verified sender changes.

## Repository layout

```
worker/index.js     router: /api/*, otherwise pass through to static assets
worker/rules.js     the domain core — the twenty-three checks, scoring, calendar (pure, no I/O)
worker/store.js     D1 + in-memory stores, schema and migrations, carrier upsert, date materialisation
worker/fmcsa.js     live lookup: public census feed + SAFER snapshot, QCMobile when a WebKey is set
worker/motus.js     MOTUS filings: insurance on file vs required, BOC-3 agent, grant date, orders
worker/sms.js       SMS open data: measure and alert per BASIC, inspections, violations, crashes
worker/equipment.js NHTSA vPIC VIN decode and recall campaigns
worker/fuel.js      weekly U.S. diesel price: EIA v2 API when a key is set, public page otherwise
worker/auth.js      passwords (PBKDF2-SHA-256), session tokens and cookies
worker/calendar.js  the .ics calendar file and the weekly digest text
public/             index.html, styles.css, app.js — the interface, no framework, no build
scripts/dev.mjs     dependency-free local server
deploy.json         Workers manifest
```

More detail:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — request flow, modules, data model, decisions and trade-offs.
- [docs/RULES.md](docs/RULES.md) — every check: trigger, severity, due date, citation, suggested action.
- [docs/DATA.md](docs/DATA.md) — D1 schema, FMCSA open-data, SAFER and MOTUS sources.
- [docs/ROADMAP.md](docs/ROADMAP.md) — what ships next and what is deliberately out of scope.
- [docs/LEGAL-AND-SCOPE.md](docs/LEGAL-AND-SCOPE.md) — what the product may and may not do in the US market.
- [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md) — deploying the same Worker + D1 to your own Cloudflare account.

## Data

There is no sample data. Every carrier comes from three keyless public FMCSA sources, fetched in parallel on the
first lookup and then stored:

1. **Company Census File** on <https://data.transportation.gov> (Socrata view `az4n-8mr2`) — legal and DBA name,
   physical state, USDOT status, power units, MCS-150 date, safety rating.
2. **SAFER company snapshot** on <https://safer.fmcsa.dot.gov> — entity type, out-of-service date, operating
   authority, MC number, driver count, 24 months of roadside inspections with out-of-service counts, and 24
   months of reportable crashes (fatal, injury, tow-away).
3. **MOTUS** on <https://data.transportation.gov> — the registration system that replaced Licensing & Insurance
   on 14 May 2026, published as Socrata tables (`inys-ebih` carrier, `yu5v-wbh6` authority history, `wb4f-neki`
   revocations, `6snj-ed7q` BOC-3, `x96h-evps` insurance). It supplies the liability coverage on file and the
   minimum that authority requires, the BOC-3 process agent, the authority grant date, and any suspension or
   revocation order.

What none of the three carries is the insurance **renewal date**, the UCR and IRP years, CSA BASIC percentiles
and driver qualification dates. Those are reported as **not confirmed** rather than guessed, and a record
missing them is capped at 79 / *Needs attention*, so it can never be graded *Ready* on incomplete evidence.
`FMCSA_WEBKEY`, when set, adds the QCMobile developer API ahead of the public feed.

The diesel price in the cost-per-mile panel is separate from the carrier record: one series from the U.S.
Energy Information Administration (`EMD_EPD2D_PTE_NUS_DPG`, the weekly U.S. No. 2 retail average), read
without a key and cached for six hours.

## Scope and disclaimers

- Read-only. Rigdue does not file anything with FMCSA on a carrier's behalf, and is not a process agent.
- Stores dates only: no licence numbers, no SSNs, no drug-test results.
- Not affiliated with or endorsed by FMCSA or the U.S. Department of Transportation. Informational tool, not
  legal advice. Carrier data is shown as FMCSA publishes it.
