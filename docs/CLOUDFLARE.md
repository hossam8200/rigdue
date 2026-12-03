# Deploying Rigdue to your own Cloudflare account

Rigdue currently runs on Freebuff Sites (`truckfile-89m0sp.freebuff.site`), which is Cloudflare
infrastructure under Freebuff's account. This is the runbook for moving it to an account you own.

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

## Steps (the agent runs these once the secrets exist)

1. `npx wrangler@4 whoami` — confirm the token and account.
2. `npx wrangler@4 d1 create rigdue` — creates the D1 database and prints its `database_id`.
3. Put that `database_id` into `wrangler.jsonc` (replacing the placeholder) — a config value, not a secret.
4. `npx wrangler@4 d1 execute rigdue --remote --file=worker/schema.sql` — create the three tables. Optional: the
   Worker creates them on its first request anyway.
5. `npx wrangler@4 deploy` — uploads the four worker modules, `public/` as static assets, and attaches `DB`.
6. Verify on the deployed URL: `/api/health` says `store: "d1"`, a real lookup (`/api/report/264184`) returns
   the SAFER fields, `/api/carriers` lists it afterwards, `/` and `/styles.css` return 200.

## URL

With no zone in the account, the Worker is published on the account's `workers.dev` subdomain:

```
https://rigdue.<your-subdomain>.workers.dev
```

If the account has never used Workers, register the subdomain once in the dashboard (Workers & Pages →
your subdomain). A custom domain needs a zone in the same account first; then it is attached with
`npx wrangler@4 deploy` plus a Workers custom-domain route, or from the dashboard.

## Carriers in the new database

The new D1 starts empty. Every carrier is rebuilt by looking it up once — `/api/report/<dot>` fetches it from
FMCSA and saves it — so the two carriers checked so far (`264184`, `3874928`) are repopulated with two requests
after deploy. Driver files and CSA BASIC percentiles were never stored for them, because FMCSA publishes
neither.

## Going back

The Freebuff deployment is untouched by this migration and keeps serving until you ask for it to be unpublished.
