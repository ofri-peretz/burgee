---
id: D-20261224-real-grades-nightly
subject: 'the real packages and the B4 weight, reliability and floor gate leave the pull request: they run at night, or when a label asks'
taken: 'Taken — the owner''s directive of 2026-12-24'
date: '2026-12-24'
superseded_by: —
---

**The owner, 2026-12-24:** "moving out from the CI things that aren't a must for the CI, we can move
them to be scheduled jobs that produce issues to the repository", and "The feedback loop is important
enough to make some mistakes".

**1. A pull request no longer grades the real packages.** `grade` starts its four burgee parts there
and all eight at night, in the merge queue, on a dispatch and with `run-full-ci`. This replaces point
2 of [D-20261223-os-cells-and-controls-nightly](./D-20261223-os-cells-and-controls-nightly.md), which
still graded them when the oracle or the lockfile changed. The label is read when the run starts.

**2. `bench.yml`'s `gate` runs on a pull request only with `run-full-ci` or `bench:agent`.** The
nightly `cheap` and `floor` jobs hold the same three axes to the same gates.

**3. The weight page check stays on every pull request**, now on `burgee rest`, the shortest burgee
part, so a change to an entry point's bytes still fails before the merge.

**4. The lock job builds the packages and the demo, not the 18 docs sites.** Every lock still runs.
The Ubuntu compat cell passed the same suite (192 files) after exactly this build.

A red night opens an issue: `ratchet` files its own, and `nightly-report.yml` watches both workflows.

## Measured before deciding

- Medians over the 8 newest merged pull requests: real ink 207 s, the bench gate 203 s, real previous
  majors 140 s, real slow 133 s, real packages 130 s. None is a required check.
- The account runs 20 jobs at once over all its repositories, so these five also delayed the others.
- With nothing cached, the lock job's build took 211 and 245 s (two runs of 2026-12-24); the compat
  cell's took 37 s.
- The bench gate failed in 3 of 400 pull request runs since 2026-11-26, on 2 branches. The real parts
  failed in none since they became jobs of their own; the grade before that caught one branch.

**The cost:** such a break is now found the night after the merge. About one branch in a month did
that for each. An oracle or lockfile change can ask for the full run with `run-full-ci`.

## Rejected

- Keeping the real parts for oracle changes through a scope job: every pull request would wait for
  that job first, and the grade caught one branch in a month.
- More runners per part: the account's limit is on jobs at once.
