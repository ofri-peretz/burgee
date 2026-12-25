---
id: D-20261225-heavy-locks-ci-files
subject: 'A change to the CI job or its setup no longer runs the four heavy root locks on a pull request'
taken: 'Taken — the owner''s directive of 2026-12-24'
date: '2026-12-25'
superseded_by: —
---

**"The feedback loop is important enough to make some mistakes … while moving out checks that are 'less' important and work on them asynchronously."**

D-20261224-heavy-locks-by-change kept the four heavy locks for a change to
`.github/workflows/quality-full.yml`, `.github/actions/setup/` or a root `vitest*.ts`. Those files
decide how a lock is run, not what it reads, so they no longer keep them. Everything else in that
decision stands: packages, examples, the lockfile, `package.json`, `turbo.json`, the Node version
and the shared build scripts still run them on the pull request.

All four still run on every push to main, where a red run holds the release, in the merge queue, in
the nightly run and on a pull request labelled `run-full-ci`.

## Measured before deciding

- Of the last 59 merges, releases aside, 31 ran the heavy locks. 13 of those changed only the files
  above.
- The job's lock step takes 63 to 64 s without the four, and 98 to 159 s with them.

**The cost:** a setup change that breaks one of the four is found on main, minutes after the merge,
and not on the pull request.
