---
id: D-20261225-lint-changed-files
subject: 'A pull request lints the files it changed; main lints the whole tree'
taken: 'Taken — the owner''s directive of 2026-12-24'
date: '2026-12-25'
superseded_by: —
---

**"We need to based on memory and cache, deltas and parallelism, while moving out from the CI things that aren't a must for the CI."**

`Lint (Interlace plugins)` runs ESLint on the files a pull request changed. It still lints the whole
tree when the change can move the verdict on an untouched file: the ESLint config or suppressions,
any `package.json` or `tsconfig*.json`, the lockfile, the Node version, truepass, the setup action,
or the job itself. `scripts/lint-changed.mjs` holds the rule.

A push to main, the merge queue, a manual run and a re-run of a pull request's job lint everything.
A red push to main holds the release. oxlint and the guidance lint are unchanged.

## Measured before deciding

- Over the eight pull requests #2189 to #2196 the job took 90 to 140 s, and ESLint 49 to 82 s of it,
  for about 3,800 files.
- ESLint on one file took 10 s on a cold laptop, and on about twelve files 3 to 5 s.
- Of the last 40 merges, 34 would have linted only their own files: 2.6 on average, 7 at most.

**The cost:** a rule that reads other files can miss a finding in a file the pull request did not
touch, such as a module left unused when its last import goes. That finding appears on the push to
main. An import cycle is still caught, because a changed file is part of it.
