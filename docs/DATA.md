# Data

## What is stored

Dates only — no licence numbers, no SSNs, no test results, no document scans. That is a deliberate product
decision: the fields below are enough to compute every deadline, and nothing below is a sensitive identifier.

### `carriers`

| Column | Type | Notes |
| --- | --- | --- |
| `dot` | TEXT | primary key, digits only |
| `legal_name` | TEXT | required |
| `dba_name` | TEXT | nullable |
| `state` | TEXT | two-letter base state |
| `authority_status` | TEXT | `active`, `inactive`, `out_of_service` |
| `authority_types` | TEXT | docket prefixes, e.g. `MC` |
| `authority_granted` | TEXT | date or day offset; drives new-entrant timing |
| `power_units` | INTEGER | fleet size |
| `mcs150_date` | TEXT | last MCS-150 update |
| `ucr_year` | INTEGER | registration year on file |
| `insurance_expiry` | TEXT | BMC-91/91X expiry |
| `insurance_carrier` | TEXT | shown in the report header |
| `boc3_on_file` | INTEGER | 0/1 |
| `safety_rating` | TEXT | `None`, `Satisfactory`, `Conditional`, `Unsatisfactory` |
| `irp_year` | INTEGER | apportioned registration year |
| `random_pool_pct` | INTEGER | share of drivers covered by the random pool this year |

### `drivers`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INTEGER | autoincrement |
| `dot` | TEXT | owning carrier |
| `name` | TEXT | display name or initials |
| `cdl_expiry` | TEXT | date |
| `med_card_expiry` | TEXT | DOT medical certificate |
| `mvr_date` | TEXT | last annual motor vehicle record pull |
| `clearinghouse_query_date` | TEXT | last annual limited query |

### `basics`

| Column | Type | Notes |
| --- | --- | --- |
| `dot` | TEXT | part of the primary key |
| `basic_key` | TEXT | part of the primary key, one of the seven SMS BASICs |
| `percentile` | INTEGER | nullable — null means "no data", not zero |
| `violations` | INTEGER | violations in the measurement period |
| `inspections` | INTEGER | inspections in the measurement period |

Schema creation and seeding run on the first request (`ensureSchema`). Existing rows are never mutated; the
dataset is rebuilt only when it is empty or when the probe row shows a bad clock (see
[ARCHITECTURE.md](ARCHITECTURE.md#dates-as-day-offsets)).

## Seed format

`worker/seed.js` returns `[{ carrier, drivers, basics }]` where every date field is a **day offset** from today:
`-41` is 41 days ago, `18` is 18 days from now. `store.js` materialises offsets into ISO dates at read time, and
passes any string that is not numeric through unchanged.

Add a sample carrier by appending to `seedData()`; the sample chips in the interface read from
`/api/carriers`, so it appears without touching the front end.

## Live FMCSA data

### 0. Public census feed (default, no credentials)

- `worker/fmcsa.js` calls the Company Census File on the DOT open-data portal:
  `GET https://data.transportation.gov/resource/az4n-8mr2.json?$limit=1&dot_number={dot}`
- No key, no account, no Login.gov. It answers for any carrier registered with FMCSA.
- Fields used: legal name, physical state, `status_code` and `docket1_status_code` (authority status), `docket1prefix`,
  `power_units`, `mcs150_date`, `safety_rating`.
- Fields it does **not** carry are returned as `partial` and surfaced in the report as one "could not be checked
  automatically" item: insurance filing and expiry, UCR year, BOC-3, authority grant date, CSA percentiles and
  driver qualification dates.
- Because a record is incomplete, a live report is capped at 79 (*Needs attention*) rather than ever showing *Ready*.

### 1. QCMobile API (optional enrichment)

Tried first, and only when `FMCSA_WEBKEY` is set. The public feed above is the fallback.

- Free, but requires a developer account created with Login.gov: <https://mobile.fmcsa.dot.gov/QCDevsite/>
- Generate a **WebKey**, then set it as the Worker secret `FMCSA_WEBKEY`.
- `worker/fmcsa.js` calls `GET /qc/services/carriers/{dot}?webKey=...`, maps the response and returns a record
  with `drivers: []` and `basics: []` — so live carriers show registration items but no driver or CSA rows
  until those are entered.
- Requests are made server-side only; the key never reaches the browser.

Fields QCMobile does **not** provide, and which therefore stay null on a live lookup: insurance expiry, UCR
year, IRP year, authority grant date, random pool coverage.

### 2. Open data (bulk)

Public datasets at <https://data.transportation.gov> — carrier census, operating authority, SMS results and the
daily crash file. These are the right source for anything that needs to be refreshed in bulk rather than looked
up one carrier at a time, and are the intended basis for the planned nightly sync.

## Terms and attribution

- QCMobile data is provided by FMCSA under its developer terms of use; it is not redistributed as a bulk
  dataset by this project.
- The tool must not imply FMCSA review, approval or endorsement of the product (18 U.S.C. §709). See
  [LEGAL-AND-SCOPE.md](LEGAL-AND-SCOPE.md).
- Percentiles are relative to carriers with a similar number of inspections, per the SMS methodology; they are
  not a safety rating.
