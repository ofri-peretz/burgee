---
id: D-20261224-runtime-smoke-nightly
subject: 'bun and deno run the demos at night, where a failure opens an issue, and no longer on a pull request, where it could not fail'
taken: 'Taken — the owner''s directive of 2026-12-24'
date: '2026-12-24'
superseded_by: —
---

**The owner, 2026-12-24:** "moving out from the CI things that aren't a must for the CI, we can move
them to be scheduled jobs that produce issues to the repository."

`runtime-smoke.yml` runs both jobs every night at 03:50 UTC and on a dispatch. `continue-on-error` is
gone, so a broken demo fails the run and `nightly-report.yml` opens the issue. On a pull request both
jobs are skipped by their `if:`, which takes no runner and still reports the two required checks.

This changes where [`cli-packaging`](../intents/cli-packaging/spec.md) R6 runs ("on every push and PR;
`continue-on-error: true`"). What it runs is the same.

## Measured before deciding

- Each job held a runner for 25 to 33 s on every pull request (medians), and on every push to `main`.
  The account runs 20 jobs at once over all its repositories.
- With `continue-on-error: true` neither could turn a pull request red. In the last 40 runs no step of
  either job failed.

**The cost:** a demo that breaks on bun or deno is found the night after the merge. Before, it was
found by whoever opened a green job and read its log.
