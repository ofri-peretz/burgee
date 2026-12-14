# Intent — B1 — median turns (`num_turns`) an agent spends per benchmark task on the floor-meeting demo. Skipped without a credential, exactly as the tokens band is. breached its control band

> Stage 1 artifact, written automatically by `scripts/control-bands.ts`. Stage 6
> detected this; a human decides what it means.

**Status:** draft · **Opened:** 2026-12-08-9058ca2-weekly-ci · **Owner:** control-bands watcher

---

## Why now

`agent-turns-per-task` tripped the **one point beyond 3σ** rule and is sitting **above**
its control band.

| | |
| :--- | :--- |
| Latest | 4 |
| Window mean | 3.0500 |
| σ | 0.2179 |
| Window | 20 points |
| Tier | 3σ |

B1 — median turns (`num_turns`) an agent spends per benchmark task on the floor-meeting demo. Skipped without a credential, exactly as the tokens band is.


Observations in the window:

| Date | Value |
| :--- | ---: |
| 2026-10-13-0b63425-ci | 3 |
| 2026-10-13-5ff8316-ci | 3 |
| 2026-10-13-c736740-ci | 3 |
| 2026-10-13-fc8620f-ci | 3 |
| 2026-10-18-cafa069-ci | 3 |
| 2026-10-18-98a0004-ci | 3 |
| 2026-10-18-52e996d-ci | 3 |
| 2026-10-18-5bf78db-ci | 3 |
| 2026-10-18-56b9262-ci | 3 |
| 2026-10-18-1013b65-ci | 3 |
| 2026-10-18-4c03dea-ci | 3 |
| 2026-10-27-4c336da-weekly-ci | 3 |
| 2026-10-27-7909fe2-dispatch-40518014447-ci | 3 |
| 2026-10-27-8588e0d-dispatch-40528288811-ci | 3 |
| 2026-10-27-72e3551-dispatch-40539828491-ci | 3 |
| 2026-11-03-29fc969-weekly-ci | 3 |
| 2026-11-10-1350444-weekly-ci | 3 |
| 2026-11-17-965243c-weekly-ci | 3 |
| 2026-11-24-d126156-weekly-ci | 3 |
| 2026-12-08-9058ca2-weekly-ci | 4 |

## What is wanted

The metric is back inside its band, and the cause is understood well enough that a
check would have caught it — or the band is wrong and this file says why, in which
case `.sdlc/bands/control-bands.json` changes and this intent records the reasoning.

## Affected users and systems

Whatever `agent-turns-per-task` measures. Start from its entry in `.sdlc/bands/control-bands.json`
and the `sdlc-locks-evals-bands` design.

## Constraints

Do not widen the band to make this go away. A band widened to fit an excursion
measures nothing afterwards. If the band is genuinely wrong, say so here and change
it deliberately.

## Success criteria

- `npm run control-bands -- --check` exits 0 for `agent-turns-per-task` on the next run.
- The cause is named here, and a check exists that would have gone red on it — or
  this file records why the band itself was wrong.

## Open questions

- Is this a real regression, a change in what we measure, or a change in the corpus?
- Which commit is the first one outside the band?
