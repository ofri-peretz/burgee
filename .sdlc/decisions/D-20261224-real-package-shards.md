---
id: D-20261224-real-package-shards
subject: 'the real packages are graded on three runners, and ink against ink runs two files at a time'
taken: 'Taken — the owner set the goal that the real-package grading finishes within 150 seconds on a pull request'
date: '2026-12-24'
superseded_by: —
---

`grade`'s `real packages` part is now three: `ink` alone, `clack` beside `execa`, and every other
host (`scripts/compat-shards.ts`, computed, so a new host is graded without an edit). `ink`'s suite
against the real `ink` runs two files at a time, up from one (`Host.controlConcurrency`);
`controlroom/ink` is still graded one at a time.

## Measured before deciding

The one job took 450 to 573 s. Per host, nightly Linux runs of 2026-12-23: `ink` 163 to 189 s,
`clack` 74 to 75 s, `execa` 51 to 61 s. `ink` alone was over the budget, so splitting by host could
not reach it. Locally on 4 cores, `ink` took 219 s at one file at a time and 130 to 144 s at two,
1304 / 1304 in all three runs. `controlroom/ink` at two read 1303 once in two runs and recovered on
the retry, so it stays at one.

`clack` and `execa` run at once because `clack` is idle: 20 cases of its excluded `path.test.ts`
each wait out a 5 s timeout, 100 of its suite's seconds.

**The cost:** two more jobs per pull request. The control no longer runs `ink` the way upstream does.

## Rejected

- Splitting `ink`'s files across runners: the gate reads one grade per host, so the oracle would
  need to merge partial grades and re-run them there.
- Caching the suites' `node_modules`: about 80 of 529 s locally, and one more stored result to key.
- Not running `clack`'s excluded file: the control requires every exclusion to match a case.
