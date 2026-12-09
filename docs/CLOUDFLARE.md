# Deploying Rigdue to your own Cloudflare account

Rigdue runs on Cloudflare Workers, in the owner's own account. It was built on Freebuff Sites
(`truckfile-89m0sp.freebuff.site`, Cloudflare infrastructure under Freebuff's account) and migrated here;
this file is both the record of that migration and the runbook for repeating it.

| | |
| --- | --- |
| Live URL | https://rigdue.hossam-8200.workers.dev |
| Account ID | `e6a8cd520f751f09b304c5b3d6a85fe3` |
| D1 database | `rigdue` — `64140f65-549d-4bd4-baf7-3b06f8ef615c` (region WNAM) |
| Tables | `carriers`, `drivers`, `basics`, `profiles`, `messages`, `users`, `sessions`, `user_carriers`, `done_items`, `changes`, `email_tokens`, `invites`, `carrier_owners`, `documents`, `reminders`, `visits` — created on the first request |
| Deployed | 2026-12-03, 2026-12-06 with the edit code, 2026-12-07 with MOTUS filings and the EIA diesel price; verified: health `d1`/`safer`/`motus`/`fuel`, `/api/report/264184` (score 75, $5M on file against $1M required), `/api/report/3874928` (79, backfilled), `/api/report/4845581` (a live suspension notice, critical), `/api/fuel` (2026-11-30, $5.474), page + assets, and writes refused without a code |

Everything is already in the repository: `wrangler.jsonc` (Worker + assets + D1 binding), `worker/schema.sql`
(the D1 tables) and the Worker itself, unchanged. The configuration has been run through `wrangler dev` in
workerd locally and serves the same API and pages as production.

## What is needed

Two values, set as **project secrets** (Settings → Project settings → Secrets), never in chat or in a file:

| Name | What it is |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API token scoped to the account that will host the site |
| `CLOUDFLARE_ACCOUNT_ID` | that account's ID (from the Cloudflare dashboard URL) |

Token permissions, all on that one account:

- **Workers Scripts: Edit** — deploy the Worker and its assets
- **D1: Edit** — create the database and inspect rows
- **Account Settings: Read** — resolve the account

No zone/DNS permission is needed unless you later attach a custom domain.

Further secrets are set on the Worker itself, independent of the deploy token:

| Name | What it does |
| --- | --- |
| `EDIT_CODE` | the code the interface sends as `x-rigdue-code` to save records and drivers. Without it every write answers 503; with it, a wrong code answers 401. Add it in the dashboard (Workers → rigdue → Settings → Variables and Secrets → Add, type Secret) or with `npx wrangler secret put EDIT_CODE`. |
| `RESEND_API_KEY` | enables email delivery for the contact form (`POST /api/contact`). Without it, submissions are still saved in D1 and the form says delivery is not configured. |
| `EIA_API_KEY` | optional. Not needed: without it the diesel price is read from EIA's public weekly page. With a free key from <https://www.eia.gov/opendata/register.php> the same series is read from the v2 API instead. |

Set it with `npx wrangler secret put RESEND_API_KEY` (value pasted at the prompt, never in a file). The Worker sends
from Resend's shared `onboarding@resend.dev` to the account owner's own address, which works before any domain is
verified; verify a domain and set `CONTACT_FROM` once a branded sender is wanted. `CONTACT_TO` defaults to
`hossam.8200@gmail.com`.

## Steps (run once per account; already done for the current one)

1. `npx wrangler@4 whoami` — confirm the token and account.
2. `npx wrangler@4 d1 create rigdue` — creates the D1 database and prints its `database_id`.
3. Put that `database_id` into `wrangler.jsonc` (replacing the placeholder) — a config value, not a secret.
4. `npx wrangler@4 d1 execute rigdue --remote --file=worker/schema.sql` — create the tables. Optional: the
   Worker creates them on its first request anyway.
5. `npx wrangler@4 deploy` — uploads the six worker modules, `public/` as static assets, and attaches `DB`.
6. Verify on the deployed URL: `/api/health` says `store: "d1"` and `motus`/`fuel`, a real lookup
   (`/api/report/264184`) returns the SAFER fields and the MOTUS filings, `/api/carriers` lists it afterwards,
   `/api/fuel` returns the week's diesel price, `/` and `/assets` return 200, and a `PUT` without the edit code
   answers 503 until `EDIT_CODE` is set.

## URL

With no zone in the account, the Worker is published on the account's `workers.dev` subdomain:

```
https://rigdue.<your-subdomain>.workers.dev
```

The current deployment uses the subdomain `hossam-8200`: https://rigdue.hossam-8200.workers.dev

If the account has never used Workers, register the subdomain once in the dashboard (Workers & Pages →
your subdomain). A custom domain needs a zone in the same account first; then it is attached with
`npx wrangler@4 deploy` plus a Workers custom-domain route, or from the dashboard.

## Carriers in the new database

A fresh D1 starts empty. Every carrier is rebuilt by looking it up once — `/api/report/<dot>` fetches it from
FMCSA and saves it — so the carriers checked so far (`264184`, `3874928`, `4845581`) were repopulated with one
request each and are already in this database. A carrier stored before MOTUS was read is refreshed once, at most
hourly, so its filings appear without a manual re-lookup. Driver files and CSA BASIC percentiles were never
stored for them, because FMCSA publishes neither.

## Going back

Both Freebuff environments (`truckfile-89m0sp` and its preview) were unpublished on 2026-12-06, so this Worker is
the only Rigdue on the internet. The site and its data still exist in Freebuff Sites and can be republished from
there if it is ever needed.
