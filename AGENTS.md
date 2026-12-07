# Working on Rigdue

## Rule: every change lands in two places

A change is not done until it is in **both**:

1. **Cloudflare** — the Worker at https://rigdue.hossam-8200.workers.dev (account `e6a8cd520f751f09b304c5b3d6a85fe3`, D1 `rigdue`).
2. **Git** — committed and pushed to `origin/main` on GitHub.

Local edits, an unpushed commit, or a deploy without a commit do not count. Do both, then verify both:

```bash
npx wrangler@4 deploy
curl -s https://rigdue.hossam-8200.workers.dev/api/health
git push origin HEAD:main
git rev-list --left-right --count HEAD...origin/main   # must be 0  0
```

## Deploying

- `npx wrangler@4 deploy` — reads `deploy.json` (six worker modules: `index`, `store`, `rules`, `fmcsa`, `motus`, `fuel`).
- `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` come from the environment. Never write them to a file.
- Secrets go in with `npx wrangler secret put NAME`. `EDIT_CODE` unset means every write returns 503.

## Pushing

- Auth uses the environment secret `$git` through a repo-local credential helper; nothing is stored on disk.
- Verify a push actually authenticated: the repo is public, so `git ls-remote` and `git fetch` succeed anonymously and prove nothing.

## Local development

```bash
PORT=3011 setsid nohup node scripts/dev.mjs > /tmp/rigdue-local.log 2>&1 &
```

Stop it by PID. **Never** `pkill -f "scripts/dev.mjs"` — the pattern also matches the agent's own shell.

## Rules for the product

See `docs/RULES.md`. The short version: monitor and report, never file on a carrier's behalf, never guess a date the product cannot see, and treat missing evidence as "not confirmed" (score capped at 79) rather than non-compliant.
