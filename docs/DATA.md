# Data

## What is stored

Dates, plus the files the carrier chooses to upload. No licence numbers, no SSNs and no test results: the fields
below are enough to compute every deadline, and the `documents` table holds only what a carrier sends as proof
(an insurance certificate, a medical card, an MVR). Files are capped at 1.4 MB and twenty per carrier.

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
| `source` | TEXT | which live source wrote the row: `fmcsa-public`, `safer`, `qc-mobile`, `motus` |
| `entity_type` | TEXT | SAFER entity type, e.g. `CARRIER/SHIPPER/CARGO TANK/BROKER` |
| `mc_number` | TEXT | `MC-`/`MX-`/`FF-` number from SAFER |
| `out_of_service_date` | TEXT | date of an out-of-service order, null when none |
| `safety_json` | TEXT | SAFER 24-month inspection and crash counts (see below) |
| `motus_json` | TEXT | MOTUS filings: coverage on file vs required, BOC-3 agent, grant date, orders (see below) |
| `sms_json` | TEXT | SMS snapshot: measure and alert per BASIC, inspection and OOS totals, recent inspections and violations, repeat codes, crashes, VINs (see 0d) |
| `checked_at` | TEXT | ISO timestamp of the last FMCSA lookup |

`safety_json` holds the SAFER snapshot counts: `inspectionsTotal`, `vehicleInspections`, `driverInspections`,
`hazmatInspections`, `vehicleOos`, `driverOos`, `hazmatOos`, `crashesFatal`, `crashesInjury`, `crashesTow`,
`crashesTotal`, `windowEnd` and `driverCount`.

`motus_json` holds the MOTUS result: `authorityStatus`, `authorityTypes`, `legalName`, `state`,
`requiredCoverage` (the minimum the authority requires), `coverageOnFile` (the BIPD on file), `granted`, `boc3`
(`agent`, `city`, `state`), `orders` (`type`, `served`, `effective`), `insurer`, `policyEffective` and
`checkedAt`.

`ucr_year`, `insurance_expiry`, `insurance_carrier`, `boc3_on_file` and `irp_year` are legacy columns from the
first build. The report reads those values from `profiles`, which is what the carrier's own entry writes; the
columns stay so older rows and the migration code keep working.

### `profiles`

The dates no public FMCSA source carries, entered once per carrier under **Your records**. Kept in their own
table so an FMCSA lookup (which upserts the whole `carriers` row) can never overwrite them.

| Column | Type | Notes |
| --- | --- | --- |
| `dot` | TEXT | primary key, the carrier |
| `insurance_expiry` | TEXT | ISO date from the BMC-91/91X certificate |
| `insurance_carrier` | TEXT | insurer name, shown in the report |
| `ucr_year` | INTEGER | UCR registration year on file |
| `irp_year` | INTEGER | IRP apportioned registration year |
| `boc3_filed` | TEXT | `yes`, `no`, or null when the carrier is not sure |
| `boc3_agent` | TEXT | process agent name |
| `authority_granted` | TEXT | ISO date the authority was granted |
| `updated_at` | TEXT | ISO timestamp of the last save |

### `messages`

Contact-form submissions. Written before any email attempt, so a message is never lost to a provider failure
or a deployment without `RESEND_API_KEY`.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INTEGER | autoincrement |
| `name` | TEXT | required |
| `email` | TEXT | required, used as the reply address |
| `dot` | TEXT | optional USDOT number from the form |
| `message` | TEXT | required, capped at 2,000 characters |
| `created_at` | TEXT | ISO timestamp |
| `delivered` | INTEGER | 1 when Resend accepted the email |

### `users`, `sessions`, `user_carriers`

Accounts, kept apart from carrier records so a lookup never touches them.

| Table | Column | Notes |
| --- | --- | --- |
| `users` | `id`, `email`, `password_hash`, `created_at` | `email` is unique and lowercased; the hash column holds `pbkdf2-sha256$cost$salt$hash` |
| `sessions` | `token_hash`, `user_id`, `created_at`, `expires_at` | the SHA-256 of the cookie token, never the token |
| `user_carriers` | `user_id`, `dot`, `added_at`, `role`, `shared_by` | written when a signed-in account looks a carrier up; `role` is `editor` or `viewer`, and `shared_by` marks a row that came from a team invite |
| `done_items` | `user_id`, `dot`, `item_key`, `done_at` | items this account marked as handled; the rule still exists, the gap is only hidden for that account |
| `changes` | `id`, `user_id`, `dot`, `field`, `old_value`, `new_value`, `created_at` | the change log for entered dates and drivers |
| `email_tokens` | `token_hash`, `user_id`, `kind`, `expires_at` | one-use links: `verify` and `reset`, hashed and deleted on use |
| `invites` | `id`, `token_hash`, `owner_id`, `email`, `role`, `expires_at`, `accepted_at` | team invitations, valid 14 days |
| `carrier_owners` | `dot`, `user_id`, `claimed_at`, `share_token` | the one account that owns a carrier, plus the key of its read-only broker page |
| `documents` | `id`, `user_id`, `dot`, `name`, `mime`, `size`, `data`, `created_at` | proof files as base64 in the row, capped at 1.4 MB and 20 per carrier, so no bucket is needed |
| `reminders` | `user_id`, `dot`, `item_key`, `milestone`, `sent_at` | one row per deadline and band (90, 30, 7), so a reminder is never sent twice |
| `visits` | `user_id`, `dot`, `seen_at`, `score`, `gaps` | the last report this account saw, for the "since your last visit" note |

`users` also carries `verified` (address confirmed), `calendar_token` (the private calendar link key) and
`digest` (1 while the Monday email is on).

Nothing else is stored about a person: no name, no phone, no address, no login history. Deleting a row from `users`
leaves its `user_carriers` rows orphaned but harmless.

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

Schema creation and column migrations run on the first request (`ensureSchema`): `CREATE TABLE IF NOT EXISTS`
followed by `ALTER TABLE carriers ADD COLUMN` for the seven columns added after the first release. Rows written by
an earlier build that carried the three demo carriers have no `source`, and are deleted once on startup so only
looked-up carriers remain. Every lookup is upserted on `dot`, so re-checking a carrier refreshes its row.

## Carrier records

There is no seed dataset. A carrier row exists because someone looked up its USDOT number, and the interface's
carrier chips read from `/api/carriers`, which lists exactly those rows with their `source` and `checkedAt`.

`store.js` still materialises numeric date fields as **day offsets** (`-41` is 41 days ago, `18` is 18 days from
now) and passes ISO strings through unchanged. Live lookups always write ISO dates, so the offset form is only
legacy tolerance.

Drivers and CSA BASIC rows are never written by a lookup: FMCSA publishes neither, so a real carrier starts with
no driver files and no BASIC percentiles, and the report says so.

## Live FMCSA data

### 0. Public census feed (default, no credentials)

- `worker/fmcsa.js` calls the Company Census File on the DOT open-data portal:
  `GET https://data.transportation.gov/resource/az4n-8mr2.json?$limit=1&dot_number={dot}`
- No key, no account, no Login.gov. It answers for any carrier registered with FMCSA.
- Fields used: legal name, physical state, `status_code` and `docket1_status_code` (authority status), `docket1prefix`,
  `power_units`, `mcs150_date`, `safety_rating`.
- Fields it does **not** carry are returned as `partial` and surfaced in the report as one "could not be checked
  automatically" item: the insurance renewal date, UCR year, CSA percentiles and driver qualification dates.
  MOTUS supplies the filing, the BOC-3 agent and the grant date (see 0c).

### 0b. SAFER company snapshot (default, no credentials)

- `GET https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string={dot}`
- Server-rendered HTML, no key, no captcha on this page. `worker/fmcsa.js` strips it to text lines and reads it by
  label (`parseSaferSnapshot`), then merges the result over the census row.
- Adds: entity type, authoritative USDOT status, out-of-service date, operating-authority list, MC number,
  driver count, and 24 months of roadside inspections and reportable crashes with out-of-service counts.
- If a USDOT number is not in the census file yet but is in SAFER (a very new registration), the SAFER record is
  used on its own with `source: "safer"`.
- The legacy Licensing & Insurance page (`li-public.fmcsa.dot.gov`) sits behind a challenge question and was
  frozen on 14 May 2026; it is not read. MOTUS, its replacement, is read instead (see 0c).
- Until the carrier enters the remaining dates and its drivers, the report says which items are unverified and is
  capped at 79 (*Needs attention*) rather than ever showing *Ready* on incomplete evidence.

### 0c. MOTUS (default, no credentials)

FMCSA froze Licensing & Insurance on **14 May 2026** and moved registration, insurance filings, BOC-3 and
authority actions to **MOTUS**. FMCSA publishes MOTUS on the same open-data portal as a family of Socrata tables,
so they answer by USDOT number with no key and no account. `worker/motus.js` reads five of them in parallel:

| Dataset | ID | What is read |
| --- | --- | --- |
| Motus Carrier – All With History | `inys-ebih` | `op_auth_type`, `op_auth_status`, `min_cov_amount` (coverage required), `bipd_file` (coverage on file), legal name, state |
| Motus AuthHist – All With History | `yu5v-wbh6` | `reason` and `status_change_date`, for the authority grant date |
| Motus RevokeSuspend – All With History | `wb4f-neki` | `order1_type_desc`, `order1_serve_date`, `order1_effective_date` |
| Motus BOC3 – All With History | `6snj-ed7q` | `co_name`, `city`, `state_code` of the process agent |
| Motus Insur | `x96h-evps` | `insurance_company_name`, `effective_date` of a current filing, when present |

Notes that matter when reading the result:

- The **active** tables (`nakq-58th`, `x96h-evps`, `mhr5-hjyc`) only hold the few hundred registrations processed
  since MOTUS went live. The `- All With History` siblings are the full population and are what is queried.
- A carrier holds one row per authority type, so coverage required is the **maximum** `min_cov_amount` across its
  rows and coverage on file the maximum `bipd_file`. A broker row carries a bond figure, not a BIPD, which is why
  the maximum is used rather than the first row.
- MOTUS publishes an effective date for a filing but **no expiry date**. The renewal date stays the carrier's own
  entry; the report never derives it.
- The merged result is stored in `motus_json` and overrides SAFER for authority status and grant date, because
  MOTUS is the system FMCSA enforces from today.
- Socrata throttles by address and a Worker shares its egress address with every other tenant, so both adapters
  retry a 429 once after 400 ms.
- A carrier stored before this source existed is refreshed once (at most hourly) so the filings appear without a
  manual re-lookup.

### 0d. Safety Measurement System (default, no credentials)

FMCSA publishes the SMS input files as Socrata tables on the same portal, so the report can show real CSA data
by USDOT number with no key. `worker/sms.js` reads four of them:

| Dataset | ID | What is read |
| --- | --- | --- |
| SMS AB PassProperty | `4y6x-dmck` | one row per carrier: inspection and out-of-service totals, plus a measure and alert flag per BASIC |
| SMS Input – Inspection | `rbkj-cgst` | date, state, level, VIN, plate, per-BASIC violation counts, OOS totals |
| SMS Input – Violation | `8mt8-2mdr` | violation code, BASIC, severity and OOS weights, `section_desc` in plain English |
| SMS Input – Crash | `4wxs-vbns` | report date, state, fatalities, injuries, tow-away, weather, road surface, citation |

Notes that matter when reading the result:

- The **percentile rank** is not in these tables. What is published is the measure and FMCSA's own alert flag, so
  the report shows those and says plainly that the rank is not published, rather than estimating one.
- Dates are `DD-MON-YY` text, which SoQL cannot order or range-filter, so the last 26 months are written out as
  month tokens and the rows are sorted here. Inspections and violations are requested newest first so a large
  carrier's row cap keeps its recent activity.
- The hazmat BASIC and the Crash Indicator are not columns in `4y6x-dmck`. Crashes are reported from the crash
  table directly; the indicator itself is not recomputed.
- The VINs on the carrier's inspections are the equipment list: no typing, and no separate asset register.
- A week is soon enough to refresh, since the SMS tables are a monthly snapshot.
- The four tables are read by `GET /api/carrier/<dot>/safety`, after the report has already rendered, because
  they are the slowest part of a first lookup (about 7 seconds on a large carrier). The report paints from the
  census, SAFER and MOTUS alone and the safety tab fills in behind it; the score is recomputed when it lands,
  because FMCSA's BASIC alerts are part of it. The snapshot is saved on its own so the refresh never disturbs the
  registration record's age.

### 0e. NHTSA equipment and recalls (default, no credentials)

- `GET https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/{vin}?format=json` — VIN to make, model, model
  year, body class, GVWR and brake system.
- `GET https://api.nhtsa.gov/recalls/recallsByVehicle?make=&model=&modelYear=` — every safety campaign NHTSA has
  for that vehicle. Campaign dates arrive day-first (`19/12/2019`) and are converted to ISO before display.
- A fleet of identical tractors costs one recall request: decodes are grouped by make, model and year.
- Recalls are a maintenance obligation, not an FMCSA compliance item, so they never affect the readiness score.

### 1. QCMobile API (optional enrichment)

Tried first, and only when `FMCSA_WEBKEY` is set. The public feed above is the fallback.

- Free, but requires a developer account created with Login.gov: <https://mobile.fmcsa.dot.gov/QCDevsite/>
- Generate a **WebKey**, then set it as the Worker secret `FMCSA_WEBKEY`.
- `worker/fmcsa.js` calls `GET /qc/services/carriers/{dot}?webKey=...`, maps the response and returns a record
  with `drivers: []` and `basics: []` — so live carriers show registration items but no driver or CSA rows
  until those are entered.
- Requests are made server-side only; the key never reaches the browser.

Fields QCMobile does **not** provide, and which therefore stay null on a live lookup: insurance expiry, UCR
year, IRP year, random pool coverage. When it answers, SAFER still supplies the crash and inspection counts, so
both tiers are merged before the report is built.

### 2. Open data (bulk)

Public datasets at <https://data.transportation.gov> — carrier census, operating authority, SMS results and the
daily crash file. These are the right source for anything that needs to be refreshed in bulk rather than looked
up one carrier at a time, and are the intended basis for the planned nightly sync.

### 3. Diesel price (EIA)

- `worker/fuel.js` reads series `EMD_EPD2D_PTE_NUS_DPG` — U.S. weekly No. 2 diesel retail price, dollars per gallon.
- With `EIA_API_KEY` set it uses the v2 API; without one it reads the public weekly page
  `eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=EMD_EPD2D_PTE_NUS_DPG&f=W` and takes the newest date/value pair.
- Cached for six hours per isolate. A price older than ten days is returned with `stale: true`.
- Only the price is used, and only in the cost-per-mile panel: MPG, monthly miles and every non-fuel cost stay the
  carrier's own numbers, entered in the browser and never sent to the server.

## Terms and attribution

- QCMobile data is provided by FMCSA under its developer terms of use; it is not redistributed as a bulk
  dataset by this project.
- The tool must not imply FMCSA review, approval or endorsement of the product (18 U.S.C. §709). See
  [LEGAL-AND-SCOPE.md](LEGAL-AND-SCOPE.md).
- Percentiles are relative to carriers with a similar number of inspections, per the SMS methodology; they are
  not a safety rating.

### `driver_links`

One-use links so a driver can enter their own dates from a phone. Only the SHA-256 of the token is stored, the
link is tied to one driver of one carrier, and it stops after the driver saves or after 7 days.

| Column | Type | Notes |
| --- | --- | --- |
| `token_hash` | TEXT | primary key, SHA-256 of the URL token |
| `user_id` | INTEGER | the account that made the link; uploaded files go to it |
| `dot` | TEXT | the carrier |
| `driver_id` | INTEGER | the `drivers.id` the link may write |
| `created_at` | TEXT | ISO timestamp |
| `expires_at` | TEXT | ISO timestamp, 7 days after creation |
| `used_at` | TEXT | set on the first save; a used link is refused |

### `waits`

An item parked on a person or a company, with a date and a note. It is deliberately **not** a "done" row: the
item stays in the gap list and in the score, so parking cannot be used to hide a deadline.

| Column | Type | Notes |
| --- | --- | --- |
| `user_id`, `dot`, `item_key` | | primary key; `item_key` is the gap key from the report |
| `until` | TEXT | ISO date the carrier expects an answer, nullable |
| `note` | TEXT | who or what it is waiting on, 120 characters |
| `created_at` | TEXT | ISO timestamp |

Sessions now carry `created_at`, so the account page can list the signed-in devices (date and expiry, never the
token) and sign all but the current one out.
