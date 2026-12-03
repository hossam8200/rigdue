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
| Production | https://truckfile-89m0sp.freebuff.site |
| Preview | https://truckfile-89m0sp-preview.freebuff.site |
| Runtime | Cloudflare Workers (ES modules) + D1 + static assets |
| Live FMCSA data | On by default, keyless, via the DOT open-data census feed; `FMCSA_WEBKEY` is optional enrichment |

The deployed hostname still carries the project's first working title, *truckfile*. The product name is
**Rigdue**.

## What it does

- **Readiness score** — 0–100 with a *Ready / Needs attention / Action needed* grade.
- **Severity-ranked gaps** — what is wrong, why it costs money, and what to do, each with its regulatory source.
- **Twelve-month calendar** — every dated obligation for the next year, in the order it will hit.
- **Driver file tracker** — CDL, DOT medical card, annual MVR and Clearinghouse annual query per driver.
- **Safety (CSA) review** — the seven BASICs against the 65 intervention threshold.
- **Printable snapshot** — a one-page summary for a broker, insurer or new-entrant auditor.
- **Sample fleet** — three carriers (healthy, failing, brand new) so the report is explorable with no account.

Twenty checks in total: thirteen registration, insurance, safety-window and driver checks plus the seven CSA
BASICs. The full list with triggers, severities and citations is in [docs/RULES.md](docs/RULES.md).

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
| `GET` | `/api/health` | `{ ok, store: "d1" \| "memory", fmcsa: boolean }` |
| `GET` | `/api/carriers` | the carriers available for the sample chips |
| `GET` | `/api/report/:dot` | the full report for one USDOT number (404 if unknown) |

```bash
curl -s localhost:3002/api/health
curl -s localhost:3002/api/report/3125847 | head -40
```

## Deploy

`deploy.json` is the Workers manifest: one ES-module entrypoint, all five worker modules listed explicitly
(so the relative imports resolve), and `public/` served as static assets.

Bindings:

- **`DB`** — D1 database. Optional. Tables are created and the sample fleet seeded on the first request; if D1
  is unavailable or holds data from a bad clock, the app rebuilds it and falls back to memory on failure.
- **`FMCSA_WEBKEY`** — optional secret, not required. Unknown USDOT numbers are resolved live from the FMCSA
  public census feed; when this secret is set, the QCMobile API is tried first and the public feed is the fallback.

## Repository layout

```
worker/index.js     router: /api/*, otherwise pass through to static assets
worker/rules.js     the domain core — the twenty checks, scoring, calendar (pure, no I/O)
worker/store.js     D1 + in-memory stores, schema, seeding, day-offset materialisation
worker/seed.js      sample fleet as day offsets from "today"
worker/fmcsa.js     live lookup: public census feed first, QCMobile when a WebKey is set
public/             index.html, styles.css, app.js — the interface, no framework, no build
scripts/dev.mjs     dependency-free local server
deploy.json         Workers manifest
```

More detail:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — request flow, modules, data model, decisions and trade-offs.
- [docs/RULES.md](docs/RULES.md) — every check: trigger, severity, due date, citation, suggested action.
- [docs/DATA.md](docs/DATA.md) — D1 schema, seed format, FMCSA QCMobile and open-data sources.
- [docs/ROADMAP.md](docs/ROADMAP.md) — what ships next and what is deliberately out of scope.
- [docs/LEGAL-AND-SCOPE.md](docs/LEGAL-AND-SCOPE.md) — what the product may and may not do in the US market.

## Data

`worker/seed.js` holds three carriers shaped like public FMCSA records. Dates are stored as **day offsets**
from "today" and materialised at read time, so a demo seeded months ago is still coherent.

Any other USDOT number is resolved live from the FMCSA Company Census File on
<https://data.transportation.gov> — no key, no account. That feed carries identity, authority status, fleet
size, driver count, MCS-150 date and safety rating, but not insurance filings, UCR, BOC-3 or CSA percentiles,
so a live record reports those as unverified and is never graded *Ready* on incomplete evidence.

## Scope and disclaimers

- Read-only. Rigdue does not file anything with FMCSA on a carrier's behalf, and is not a process agent.
- Stores dates only: no licence numbers, no SSNs, no drug-test results.
- Not affiliated with or endorsed by FMCSA or the U.S. Department of Transportation. Informational tool, not
  legal advice. Sample carriers are illustrative, not real companies.
