---
id: D-20261223-docs-release-twice-a-day
subject: 'When the docs sites deploy: twice a day and only the ones that changed, instead of on every merge'
taken: 'Taken — the owner asked for it on 2026-12-23 ("Can merge stuff, but it doesn''t mean that they will be released … twice a day")'
date: '2026-12-23'
superseded_by: —
---

**1. A merge deploys nothing.** `scheduled-release.yml` replaces `auto-deploy.yml`. It runs at
7 a.m. and 7 p.m. Eastern and by hand, and dispatches the same `deploy-docs.yml`.

**2. Only a site whose content changed is deployed.** `scripts/stale-docs.mts` diffs the commit
each live site serves against `main`. When nothing changed, nothing is dispatched.

**3. npm does not wait.** `release.yml` is unchanged, so a site can trail its package by up to
twelve hours.

**4. Shared build inputs wait for Monday morning.** The lockfile and `turbo.json` touch every site
and change what almost none of them shows.

## Measured before deciding

On 2026-12-23, four merges started 50 production deploys. Two of them redeployed all 18 sites, one
of which only recorded benchmark results. turbo reports every workspace changed for most merges
(D-059), so no filter on the old trigger would have fixed it.

## Rejected

- Keeping deploy-on-merge with the narrower check: a busy day still pays for each merge.
- Following a package's own dependencies: one small library would redeploy half the sites. Its
  release bumps each dependent's `package.json`, which the check does see.
