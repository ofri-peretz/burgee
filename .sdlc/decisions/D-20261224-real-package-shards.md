---
id: D-20261224-real-package-shards
subject: 'the real packages are graded on three runners, and ink stays one file at a time'
taken: 'Taken — the owner set the goal that the real-package grading finishes within 150 seconds on a pull request'
date: '2026-12-24'
superseded_by: —
---

`grade`'s `real packages` part is now three: `ink` alone, `clack` beside `execa`, and every other
host (`scripts/compat-shards.ts`, computed, so a new host is graded without an edit). The three build
only the oracle and what it imports.

## Measured before deciding

The one job took 450 to 573 s. Per host, nightly Linux runs of 2026-12-23: `ink` 163 to 189 s,
`clack` 74 to 75 s, `execa` 51 to 61 s.

`clack` and `execa` run at once because `clack` is idle: 20 cases of its excluded `path.test.ts`
each wait out a 5 s timeout, 100 of its suite's seconds.

**The cost:** two more jobs per pull request. `real ink` stays over the 150 s budget: `ink` alone is.

## Rejected

- Running `ink`'s files two at a time. It cut the local run from 219 s to 124 to 144 s, and it
  interferes: on two cores `snake ends with a win when it fills the board` failed three runs in
  three at two, and passed two in two at one. CI read 1303 / 1304 at two and stayed green only on
  the allowance recorded for a different darwin case.
- Splitting `ink`'s files across runners: the gate reads one grade per host, so the oracle would
  need to merge partial grades and repeat them there, and it is a third added job.
- Caching the suites' `node_modules`: about 80 of 529 s locally, and one more stored result to key.
- Not running `clack`'s excluded file: the control requires every exclusion to match a case.
