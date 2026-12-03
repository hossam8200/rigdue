# Scope, legal position and disclaimers

Rigdue is a **read-only informational tool**. This file records the boundaries the product is built to stay
inside, and why.

## What the product may do

- Read publicly available FMCSA data and carrier-supplied dates.
- Compute deadlines from regulations and tell the carrier what is late, what is coming, and what to do.
- Cite the regulation behind each item so the carrier can verify it.
- Produce a summary the carrier may share with a broker, insurer or auditor.

## What it may not do

| Not allowed | Why |
| --- | --- |
| File anything with FMCSA on a carrier's behalf (MCS-150, BMC-91/91X, UCR) | Turns the product into a registered filing service with its own authorisation and liability |
| Act as a BOC-3 process agent | 49 CFR 366.3T requires a process agent resident in each state served; cannot be done from abroad |
| Present itself as approved, endorsed or reviewed by FMCSA or DOT | 18 U.S.C. §709 prohibits implying federal agency approval |
| Give legal advice or represent a carrier in an enforcement action | Unauthorised practice of law, and outside the product's competence |
| Hold or move carrier funds | Escrow, factoring and collections are separate regulated businesses |

## No FMCSA accreditation is required

Selling compliance **software** to US carriers does not require FMCSA authorisation: FMCSA registers carriers
and brokers, not vendors. The constraints are the three above — no implied federal endorsement, no acting on
the carrier's behalf, no legal advice — plus the terms attached to the data itself.

## Data terms

- QCMobile data is used through a developer WebKey and FMCSA's developer terms of use. It is queried per
  carrier, not mirrored or redistributed in bulk.
- SAIFER/SAFER company-snapshot pages are public FMCSA records, read one carrier at a time and shown to the
  carrier as published.
- Open datasets from <https://data.transportation.gov> are public; attribution and the published licence travel
  with any derived output.
- Carrier records are FMCSA public data, shown as published. No demo or placeholder carriers are seeded, and
  values FMCSA does not publish are marked unverified instead of estimated.

## Disclaimer text used in the product

> Informational tool. Not legal advice. Not affiliated with or endorsed by FMCSA or the U.S. Department of
> Transportation. Dates, fees and thresholds reflect 49 CFR and the 2026 UCR schedule and may change; verify
> anything you rely on against the current regulation or with a compliance professional.

## Privacy

- Structured data is dates, names and USDOT numbers only: no CDL numbers, no SSNs, no drug-test results, no
  document images in this build.
- No analytics, no third-party scripts, no advertising pixels in the interface.
- API responses are `no-store`; a report is derived from today's date and is not cached at the edge.
- Once accounts exist, per-carrier data must be scoped to the owning user at the query level, never by an
  identifier supplied by the browser.

## Jurisdiction note

The operator is based outside the United States and sells to US carriers. The product therefore stays in the
advisory/informational lane, makes no filings, and holds no client funds — which keeps the regulatory surface
to consumer-protection basics: accurate descriptions, no impersonation of a government agency, and a clear
statement of what the tool is and is not.
