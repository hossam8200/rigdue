# Rule reference

Every check Rigdue runs: when it fires, at what severity, what due date it carries, the rule behind it, and
the action it suggests. All implemented in `worker/rules.js`.

Severity meanings:

- **Critical** — the carrier is (or is about to be) illegal or uninsured; a load can be rejected, a citation
  issued, or the authority revoked.
- **Warning** — legal today, but a missed step turns it critical within weeks, or an auditor would write it up.
- **Upcoming** — informational, dated, and worth putting on the calendar.

## Registration and authority

| # | Check | Fires when | Severity | Due date | Source |
| --- | --- | --- | --- | --- | --- |
| 1 | Operating authority active | `authority_status !== "active"` | critical | — | FMCSA Licensing & Insurance |
| 2 | BOC-3 process agent on file | the carrier recorded `boc3_filed = "no"` (unknown is not confirmed, not a finding) | critical | — | 49 CFR Part 366 |
| 3 | Liability insurance filing | BMC-91/91X expiry within 30 days, or already lapsed | critical if lapsed, warning within 30 days | `insurance_expiry` | FMCSA L&I (BMC-91/91X) |
| 3a | Insurance on file meets the minimum | the BIPD on file in MOTUS is below the minimum that authority requires | critical | — | FMCSA MOTUS registration |
| 3b | Suspension or revocation order | MOTUS `RevokeSuspend` carries an order for the carrier | critical | order effective date | FMCSA MOTUS RevokeSuspend |
| 4 | MCS-150 update | due within 120 days, or overdue — 18 months from authority grant for a new entrant, otherwise 24 months from the last update | critical if overdue, warning within 45 days | computed | 49 CFR 390.19 |
| 5 | UCR registration | `ucr_year` is before the current year (a missing year is not confirmed, not a finding) | critical | 1 January | Unified Carrier Registration Plan |
| 6 | IRP apportioned registration | `irp_year` before the current year | warning | 31 January | International Registration Plan |

## Safety windows

| # | Check | Fires when | Severity | Due date | Source |
| --- | --- | --- | --- | --- | --- |
| 7 | Out-of-service order | `out_of_service_date` is set on the SAFER snapshot | critical | — | FMCSA SAFER snapshot |
| 8 | Crash record, 24 months | fatal or injury crashes in the SAFER window | critical if fatal, warning for injury | — | FMCSA SAFER snapshot (24 months) |
| 9 | New-entrant safety audit | authority granted, and the audit window has not closed more than a year ago | warning once the 18-month window is open, else upcoming | authority granted + 18 months | 49 CFR 385.308 |
| 10–16 | Seven CSA BASICs | FMCSA's SMS alert flag is set on the BASIC, or a recorded percentile is ≥ 65 | critical at ≥ 80, warning otherwise | — | FMCSA Safety Measurement System |
| 23 | Repeat violation | the same violation code is written three or more times in the 24-month window | warning | — | FMCSA SMS violation records |

The seven BASICs are Unsafe Driving, Hours-of-Service Compliance, Driver Fitness, Controlled Substances /
Alcohol, Vehicle Maintenance, Hazardous Materials Compliance and the Crash Indicator. Each row carries a short
"what it means" and "if it moves" explanation for the carrier.

## Driver files

| # | Check | Fires when | Severity | Due date | Source |
| --- | --- | --- | --- | --- | --- |
| 17 | DOT medical certificate | expiry within 45 days, or expired | critical if expired, warning within 30 days | `med_card_expiry` | 49 CFR 391.45 |
| 18 | CDL | expiry within 60 days, or expired | critical if expired, warning within 30 days | `cdl_expiry` | 49 CFR 383.23 |
| 19 | Annual MVR review | last pull more than 365 days ago | warning | last pull + 365 days | 49 CFR 391.25 |
| 20 | Clearinghouse annual query | last query more than 365 days ago | warning | last query + 365 days | 49 CFR Part 382 Subpart G |
| 21 | Random testing coverage | recorded pool coverage below 50% | warning | — | 49 CFR 382.305 |
| 22 | No driver files tracked | the carrier has no drivers on file | upcoming | — | 49 CFR Part 391 |

## Data notice, not a check

When a lookup leaves fields that no public FMCSA source publishes — the insurance renewal date, UCR and IRP
years, driver qualification dates, and BOC-3 or the grant date when MOTUS has no record — the report adds one
warning item that lists exactly what to confirm. It is not counted among the twenty-three checks, and its
wording says these items are not confirmed rather than treating them as findings.

Since MOTUS is read on every lookup, the BOC-3 filing and the authority grant date are usually no longer in
that list: FMCSA publishes both. The insurance **filing** is published too, which is why 3a can fire; only its
renewal date is still the carrier's to supply.

## Why each item carries three fields

- **detail** — the fact, with dates and days, not a generic sentence.
- **why** — the commercial consequence, which is what makes a carrier act: a revoked authority, a rejected
  load, a voided claim, an audit finding.
- **action** — one step, phrased as an instruction, that closes the item. Not "review compliance"; "book the
  DOT physical; the examiner issues the card the same visit and a copy goes in the file".

## Self-reported records and the 79 cap

FMCSA does not publish an expiry date for any of these, so they can only come from the carrier: the insurance
renewal date, UCR year, IRP year, BOC-3 status, authority grant date, and every driver qualification date.
(The BOC-3 filing itself and the authority grant date are published in MOTUS, so they count as present when
MOTUS has a record and only fall back to the carrier's entry when it does not.) They are stored in the
`profiles` and `drivers` tables — never in `carriers`, so a fresh lookup cannot overwrite them — and entered
under **Your records** on the report. Writing them requires the deployment's `EDIT_CODE` as the
`x-rigdue-code` header; reads need nothing.

Anything still missing at report time becomes one warning, *"N items not confirmed by you yet"*, and the
list of what is missing is returned as `unverified`:

```
unverified = missing(insurance_expiry, ucr_year, irp_year, boc3_filed, authority_granted, drivers)
```

That is why an untouched live record always reads *Needs attention* and can reach *Ready* only after the carrier
supplies its own dates. CSA percentiles are deliberately not in the list: FMCSA does not publish the percentile
rank for anonymous queries. The measure and FMCSA's own alert flag *are* published, so the Safety tab shows those
— a BASIC is flagged from the alert, never from an estimated rank.

## Scoring

```
penalty = 16 × critical + 7 × warning + 2 × upcoming
raw     = clamp(100 − penalty, 4, 100)
score   = unverified.length ? min(raw, 79) : raw
```

| Score | Grade | Label |
| --- | --- | --- |
| 85–100 | `ready` | Ready |
| 60–84 | `watch` | Needs attention |
| 4–59 | `action` | Action needed |

The floor of 4 is intentional: a fleet with a dead authority and five expired medical cards should read as
"4, action needed", not as a zero that looks like a rendering bug. The 79 ceiling exists for the same reason in
reverse: a record missing insurance evidence must not read as *Ready*. Once the carrier enters every missing
date, the ceiling no longer applies and a clean record can score 85 or above.

## Adding a rule

1. Add the `push({...})` block in `buildReport`, with `key`, `area`, `title`, `detail`, `why`, `severity`,
   `source`, `action`, and `dueDate` when the item is dated.
2. If it needs new carrier or driver fields, add them to the schema and `CARRIER_COLUMNS` in `store.js`, to the
   lookup mapping in `fmcsa.js`, and to the `carrier` mapping in `buildReport` if the interface shows it.
3. Update this file.
