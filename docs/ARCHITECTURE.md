# Architecture

Rigdue is one Cloudflare Worker with two jobs: serve a JSON API under `/api/*`, and serve the static
single-page interface from `public/`. There is no framework, no bundler and no build step — the files in the
repository are exactly the files that are deployed.

## Request flow

```
GET /                        -> env.ASSETS (public/index.html)
GET /api/health              -> store probe
GET /api/carriers            -> store.listCarriers()
GET /api/report/3125847      -> store.getCarrier() -> FMCSA adapter if missing -> buildReport()
anything else (404, GET)     -> index.html (single page, hash routing)
```

`worker/index.js` is the whole router. API responses are `content-type: application/json` with
`cache-control: no-store`, because a report is derived from today's date. Unhandled errors log the stack and
return `{ error: "Unexpected server error" }` with status 500 rather than leaking internals.

## Modules

| Module | Responsibility | I/O |
| --- | --- | --- |
| `worker/index.js` | routing, JSON envelopes, asset fallback | yes |
| `worker/rules.js` | the twenty checks, scoring, calendar, CSA rows | **none — pure** |
| `worker/store.js` | D1 and in-memory stores, schema, seed, date materialisation | D1 |
| `worker/seed.js` | three sample carriers as day offsets | none |
| `worker/fmcsa.js` | QCMobile lookup and field mapping, dormant without a key | HTTP |

`rules.js` is deliberately pure: `buildReport(record, now = new Date())` takes a carrier record, its drivers
and its BASIC rows, and returns the report object. That makes the domain logic testable without a database, a
network or a clock, and keeps the Worker handler thin.

## Data model

One carrier record per USDOT number, with three related collections:

- **carrier** — identity (`dot`, `legal_name`, `dba_name`, `state`), authority (`authority_status`,
  `authority_granted`, `boc3_on_file`, `authority_types`), registration (`mcs150_date`, `ucr_year`,
  `irp_year`), insurance (`insurance_expiry`, `insurance_carrier`), fleet size (`power_units`), safety
  (`safety_rating`) and drug-program coverage (`random_pool_pct`).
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
- `carrier` — a trimmed carrier block for the header.

Scoring is a penalty model: `critical = 16`, `warning = 7`, `info = 2`, subtracted from 100 and floored at 4
(so a badly non-compliant carrier still shows a number rather than a broken-looking zero). Grades: ≥85 Ready,
≥60 Needs attention, otherwise Action needed.

## Dates as day offsets

The seed stores `insurance_expiry: 18`, not `2026-12-20`. `store.js` turns an offset into an ISO date at read
time (`materialize`), and accepts either form so rows written by an older seed still work.

This exists because of a real defect: when the dataset was stored as absolute dates computed at module load,
a runtime with a frozen clock produced 1970-01-01 rows and a registration year of 1970, which poisoned the
scoring. The seed is now computed per call (`seedData()` runs on demand, never at module init), and
`ensureSchema()` validates a probe row (`insurance_expiry` must be an offset, `ucr_year >= 2000`) and rebuilds
the dataset when it is not.

## Stores

`getStore(env)` returns a D1-backed store when `env.DB` exists, and falls back to an in-memory store if D1
throws. D1 layout: `carriers` (PK `dot`), `drivers` (FK `dot`), `basics` (PK `dot, basic_key`), created with
`CREATE TABLE IF NOT EXISTS` on first request.

The memory store is not a test double bolted on: it is the default local experience and the safety net in
production if the binding is missing — the app degrades to a read-only demo instead of returning 500s.

## Front end

`public/app.js` is a single module: fetch, render, print. The report is plain template strings with an `esc()`
helper on every interpolated string, so carrier names and driver names cannot inject markup.

Two levels of navigation, both hash-based:

- top-level views — `#check` (default), `#about` (the product) and `#about-us` (the team);
- report tabs — Gaps, 12-month calendar, Drivers, Safety (CSA).

Printing is a stylesheet concern, not a second renderer: `@media print` hides the chrome, the tabs and the
about views, and prints the visible panel as a one-page snapshot.

## Deployment

`deploy.json` is a Workers static-assets manifest. Every worker module is listed explicitly — the platform
resolves imports from the module list, so an import of `./rules.js` fails silently if that file is not in the
manifest. `spa: false`, and the Worker itself falls back to `index.html` for unknown GET paths.

## Known limits

- No authentication, no accounts: the record set is the sample fleet plus any USDOT resolved live.
- Reports are computed per request; there is no nightly job and no notification channel yet.
- `authority_granted` is null for live FMCSA lookups, so new-entrant timing is unknown for those carriers.
- The QCMobile adapter fills only what QCMobile exposes; insurance and UCR still need carrier input.
