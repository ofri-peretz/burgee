---
id: D-20261226-more-heavy-locks-by-change
subject: 'Four more heavy root locks run on a pull request only when it changes what they read'
taken: 'Taken — the owner''s directive of 2026-12-24'
date: '2026-12-26'
superseded_by: —
---

**"The feedback loop is important enough to make some mistakes … while moving out checks that are 'less' important and work on them asynchronously."**

D-20261224-heavy-locks-by-change skips four heavy locks on a pull request that cannot have moved
them. `deploy-lock`, `install-graph-lock`, `independence-install-lock` and `bin-help-lock` now follow
the same rule. `scripts/heavy-locks-skip.mjs` names the files each one reads, and
`scripts/heavy-locks-skip-lock.test.ts` holds it to that list, file by file.

All eight still run on every push to main, where a red run holds the release, in the merge queue, in
the nightly run and on a pull request labelled `run-full-ci`.

## Measured before deciding

- In two recent runs of the Repository Locks job these four took about 50 of 103 to 143 seconds of
  test time; `deploy-lock` alone took about 30.
- Of the last 120 merges, `deploy-lock` could have been skipped on 86, `independence-install-lock`
  and `bin-help-lock` on 67.

**The cost:** a break in one of the four through a file its list does not name is found on main,
minutes after the merge, and not on the pull request.
