---
id: D-20261227-fewer-jobs-per-pull-request
subject: "Which of the jobs a pull request starts need a runner of their own"
taken: 'Taken — the owner, 2026-12-27: "Tell me all jobs that are running for each repo, do we need all of them ?", with the choice delegated to Claude'
date: "2026-12-27"
superseded_by: —
---

**Two of the 26 go.** `trigger-guard` becomes a step of Fast checks, and `claude-code-review.yml`
is removed.

- `trigger-guard` runs in [`quality.yml`](../../.github/workflows/quality.yml) through the shared
  action `ofri-peretz/ts-monorepo-ci/trigger-guard`, with the same event list. Fast checks is a
  required check and fails when the step fails, so the check still blocks a merge.
- `review` reviewed nothing: `CLAUDE_CODE_OAUTH_TOKEN` is not set in this repository, so every run
  printed "Claude review skipped" and passed. It was not a required check.

## Measured before deciding

26 jobs start on an ordinary pull request, and 61 % finish in under 30 seconds. `trigger-guard` is
about 2 seconds of work. The free plan runs 20 jobs at once over all repositories, so a job that
does almost nothing holds a runner another check is waiting for.

**The cost:** a failing guard now shows as Fast checks in the list of checks, with its own row in the
Quality Gate summary, and no longer under its own name.

## Consequences

- `trigger-guard` leaves the required checks in branch protection when this merges.
- To review pull requests with Claude again, call `.github/actions/triggerlist-review` from a new
  workflow. eslint has one to copy.
