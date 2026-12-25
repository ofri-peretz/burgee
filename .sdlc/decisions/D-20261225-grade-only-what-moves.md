---
id: D-20261225-grade-only-what-moves
subject: 'a pull request that changes only root tooling no longer grades burgee; a build script or a grading script still does'
taken: 'Taken — the owner''s directive of 2026-12-24'
date: '2026-12-25'
superseded_by: —
---

**The owner, 2026-12-24:** "We need to based on memory and cache, deltas and parallelism, while moving
out from the CI things that aren't a must for the CI".

This narrows [`D-20261223-ratchet-when-it-can-move`](./D-20261223-ratchet-when-it-can-move.md). A file
directly in `scripts/`, `vitest.root.config.ts`, `eslint.config.mjs` and `lefthook.yml` no longer grade
burgee. The scripts a package's build runs, `compat-shards.ts` and `compat-page.ts` still do. Any other
root file still grades, and so does every package a host is graded against.

`scripts/heavy-ci-nightly-lock.test.ts` derives the scripts that must grade from `turbo.json`, the
packages' build commands and the steps of the grade job, so a new build script cannot be skipped.

## Measured before deciding

- Replayed over the last 66 merges that were not releases: 39 graded burgee before, 27 would now.
- A graded pull request holds four runners for 110 to 135 s. The account runs 20 jobs at once.

**The cost:** a root script that moves a grade in a way neither the build nor the grade job names is
found by the nightly run, which grades everything and opens an issue.
