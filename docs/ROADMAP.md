# Roadmap

Built for a one-person operation: each step has to be shippable alone, with no sales team, no onboarding call
and no support rota.

## Now — the working prototype

- [x] Twenty-three cited compliance checks (registration, insurance, safety windows, crash record, driver files, CSA, repeat violations)
- [x] 0–100 readiness score with a Ready / Needs attention / Action needed grade
- [x] Severity-ranked gap list and 12-month calendar
- [x] Driver file tracker (CDL, medical card, MVR, Clearinghouse)
- [x] CSA review from the SMS open data: measured rate and FMCSA alert per BASIC, recent inspections and violations in plain English, repeat defects, crash detail
- [x] Printable one-page snapshot
- [x] D1 persistence with a memory fallback; every lookup saved, no demo carriers
- [x] About page and in-product overview
- [x] Email and password accounts: a session cookie, a per-account carrier list, and dates you can save without the shared edit code
- [x] Dashboard, private calendar subscription, done tracking, team seats, CSV/JSON export, printable checklists, password reset and the Monday digest
- [x] Dated reminders at 90, 30 and 7 days, one per deadline, from a daily Cron Trigger
- [x] One owner per carrier, a one-use email sign-in link, a document store and a read-only broker page
- [x] Carrier search and sort, and a "since your last visit" note on each report
- [x] A driver self-service link, so drivers enter their own CDL, medical card, MVR and Clearinghouse dates
- [x] A driver file meter per driver (the four items the product can see)
- [x] FMCSA's filing check against the carrier's own dates, with a named disagreement
- [x] An `/insurance` page with a working USDOT filing check, and a company-name lookup
- [x] A rule review page, the review date on each report and a public change log
- [x] A printable audit binder, parked items ("waiting on"), account export, and password and device control
- [x] About us page with the co-founder profile
- [x] Product documentation under `docs/`
- [x] Repository published at github.com/hossam8200/rigdue
- [x] Live USDOT lookup, keyless, from the FMCSA public census feed
- [x] Trucks and open recalls: VINs decoded from the carrier's own inspections through NHTSA vPIC, checked against the NHTSA recall database, plus a manual VIN lookup
- [x] SAFER snapshot enrichment: out-of-service orders, operating authority, 24-month inspections and crashes
- [ ] QCMobile adapter (optional enrichment, needs a WebKey that FMCSA support must unblock)

## Next — make it a product someone can pay for

1. **Turn on email delivery.** `RESEND_API_KEY` is not set on the deployment, so reset, confirmation, invite and
   reminder mail is created and logged but not sent. Nothing else on this list matters until it is set.
2. **Self-serve entry for the unverified three.** Insurance expiry, UCR year and BOC-3 are not in any public
   FMCSA feed (the L&I site is captcha-gated). The per-carrier form exists; the next step is to prompt for
   the three fields right after a first lookup, so a complete record can reach *Ready*.
3. **Pricing page and checkout.** A single seat per carrier, monthly, cancel anytime. Sold by the report, not
   by a call.

## Later — only if the first two land

- **Document vault.** Upload the insurance certificate, medical cards and MVRs; each checklist item links to
  its proof. Storage: R2 objects keyed by carrier, dates still the only structured data.
- **Broker-ready compliance packet.** One shareable link showing current authority, insurance and safety status
  for onboarding packets.
- **Multi-carrier dashboard** for the bookkeepers, permit services and consultants who already manage several
  small fleets — the natural second customer, and the one who brings carriers with them.
- **FMCSA open-data sync.** Nightly refresh of the census, authority and SMS rows instead of the hourly-on-view
  refresh, and a percentile rank computed the way the SMS peer groups do it.
- **Spanish interface.** A meaningful share of owner-operators, and cheap to add once the copy is stable.

## Out of scope, permanently

- Filing anything with FMCSA on a carrier's behalf (MCS-150, BMC-91, UCR) — that is a registered filing service
  and a different liability profile.
- Acting as a BOC-3 process agent. A process agent must be resident in the state it serves; that cannot be run
  from outside the US, so the product links carriers to agents instead.
- Legal advice, representation in enforcement actions, or dispute/refund recovery products.
- Handling money that belongs to carriers: no escrow, no factoring, no client funds.

## Technical debt worth paying down

- The domain logic has no automated tests; `buildReport` is pure and ready for a table-driven test suite.
- Rules are computed per request. Once accounts exist, they should be computed on write plus a daily sweep, and
  cached per carrier.
- The deployed hostname still says `truckfile`; moving to a custom domain is a product-naming task, not a code
  one.
