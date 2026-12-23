---
id: D-20261223-os-cells-and-controls-nightly
subject: 'Which checks over ten minutes leave the pull request: the three Node 24 cells and the grade of the real packages run nightly, and a red night opens an issue'
taken: 'Taken — the owner''s directive of 2026-12-23'
date: '2026-12-23'
superseded_by: —
---

**The owner, 2026-12-23:** "We need to ensure we're moving out of the CI anything that takes too
long into a sechduler that opens GH issues in that repo", "Or optimize it".

This amends [D-20261101-heavy-ci-runs-nightly](./D-20261101-heavy-ci-runs-nightly.md), which kept
both on a pull request.

**1. The three Node 24 cells of `compat.yml` run no suite on a pull request.** They still report,
because their names are required on `main`; each says on its page that it tested nothing. They run
nightly, in the merge queue, on a dispatch, on the release pull request and with `run-full-ci`.
`nightly-report.yml` already opens an issue for a red or unfinished one.

**2. The ratchet grades the real packages only when the pull request can move that grade**: the
oracle and its vendored suites, the lockfile, or any path not listed as harmless. Burgee's own grade,
both majors, runs on every pull request as before. The ratchet's nightly step opens an issue.

## Measured before deciding

Medians over six pull request runs: Windows cell 941 s, ratchet 908 s (496 s of it the real
packages), macOS cell 890 s after 306 s waiting for a machine, Linux cell 528 s.

What the cells caught, over the 279 pull request runs with a result since 2026-11-26:

- Linux: 27 failures. `Unit Tests (Turbo)` failed on the same commit in 26, the ratchet in the other.
- macOS alone: 2. Windows alone: 4. **These are the cost: such a break is now found the night after
  the merge, or on the release pull request, and not before the merge.**
- The real packages: 1 run (`fix/cross-spawn-7.1`), a pull request that still grades them.

Of 70 merges in the 14 days before, 27 would have skipped the real packages.

## Rejected

- Dropping the names from the required checks: that loosens the branch's protection, and the names
  are needed for the release pull request and the queue.
- Caching the real packages' grade: a key that is wrong once passes a stale grade in silence.
- Running macOS and Windows on package changes only: that is what ran before, and most pull requests
  change a package.
