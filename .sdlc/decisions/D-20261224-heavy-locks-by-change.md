---
id: D-20261224-heavy-locks-by-change
subject: 'Four heavy root locks run on a pull request only when it changes what they read'
taken: 'Taken — the owner''s directive of 2026-12-24'
date: '2026-12-24'
superseded_by: —
---

**"We need to based on memory and cache, deltas and parallelism, while moving out from the CI things that aren't a must for the CI."**

`ink-alias-lock`, `pack-list-lock`, `typescript-matrix` and `declaration-reach` run in Repository
Locks only when a pull request changes something they read: a package, an example (for
`ink-alias-lock`), the lockfile, the root's configuration, a shared build script, or the job itself.
`scripts/heavy-locks-skip.mjs` holds the rule. The other root locks still run on every pull request.

All four still run on every push to main, in the merge queue, in the nightly run and on a pull
request labelled `run-full-ci`. A red push to main holds the release.

This narrows one sentence of D-20261012-ci-affected-pr-lanes, "The repository's own locks … always
run in full, because they read the whole tree", for these four only: each of them reads a part of
the tree that can be named. The rest of that decision stands.

## Measured before deciding

- The four are the slowest of the 196 files: 39.0, 35.2, 22.4 and 18.5 s in a job whose tests took
  125.6 s.
- Of the last 60 merges, releases aside, 27 changed nothing any of the four reads. The three package
  locks were untouched by 28, `ink-alias-lock` by 43.

**The cost:** a lock that starts reading a new path outside the rule is not run by a change to that
path until it reaches main. `scripts/heavy-locks-skip-lock.test.ts` holds the paths known today.
