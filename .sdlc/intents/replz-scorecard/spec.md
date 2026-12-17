# Design — `replz scorecard`

Intent: [`intent.md`](./intent.md). **Status:** review.

Written on 2026-12-17, after the build (2026-11-25, burgee#1858; pass^3 from re-runs 2026-11-30,
burgee#1936; per-check firing 2026-12-01, burgee#1955), so the intent has a spec a person can
accept. R1 to R9 state what was built and where each is checked. R10 and R11 are the intent's
open step 2 and are not built; they are written down so the next change has a requirement to
close, not a new idea.

---

## Requirements

- **R1** `replz scorecard` reads the first-parent history of `--ref` (default `origin/main`) and
  scores the pull requests merged in the last `--days` (default 30). A pull request is a commit
  whose subject ends in `(#n)`; a release (`chore(release)`, `Version Packages`) and a straight
  push are not counted.
- **R2** A fix is a `fix:`, `fix(scope):` or `fix!:` commit that is not `fix(docs)`, `fix(deps)` or
  the follow of an upstream release (`follow`, `re-vendor`, `re-grade`, `bump`); a revert is a
  `Revert "` commit. A fix or revert that names pull requests points at them (`named`).
- **R3** A fix that names none is traced by SZZ: each code line it removed or changed is blamed at
  its parent (`git blame -w -M -C`), at most `MAX_RANGES` ranges, one blame at a time. Tests,
  fixtures, snapshots, declarations, docs and generated files are not code, and a blank, comment
  or import line carries no behaviour, so neither is blamed. A fix is never blamed on itself; a
  name outranks a trace.
- **R4** Each escape is `confirmed` when the case folder holds `bug-<n>.yaml`, `dismissed` when
  `.sdlc/replz/triage.json` gives it a reason, else `suspect`. A dismissal with no number or no
  reason is refused with its fix. The escape rate counts confirmed and suspect escapes among the
  window's merged pull requests; a dismissed one is not an escape.
- **R5** Receipts are the merged pull requests whose message passes provedone's `verdict`
  (`Verified-by:`, or a reasoned none), over the merged pull requests.
- **R6** Recall is the last stage's found bugs over the bug cases, and false alarms the flagged
  clean controls over the controls, both from the last `replz run --record` entry; with no run
  both are `unmeasured`, never 0.
- **R7** `--ci` reads every completed workflow run in the window through `gh api`, in slices of
  `SLICE_HOURS` so no slice reaches the API cap (a slice at the cap throws). Per check, pass^3 is
  the green runs' pass rate cubed, where every attempt before the passing one failed on code that
  passes; an attempt held for approval never ran and is not a failure; runs that never passed,
  were cancelled or skipped are left out. Without `--ci`, pass^3 is `unmeasured`.
- **R8** With `--ci`, each check's runs that ended red are counted (firing), the most first; the
  checks that never failed in the window are named as the ones to prove or prune, and a run
  GitHub failed before any job started is named apart.
- **R9** Every measure prints its value (or `unmeasured`), what it counts, and a `next:` line that
  names pull requests or a command. `--ratchet <file>` holds the card to `maxEscapeRate`,
  `minReceipts`, `minRecall` and `minPassK`, exits 1 naming each band left with its fix, and holds
  an unmeasured value to no band. The command is `read_only` to agents.
- **R10** burgee's weekly workflow reads CI (`--ci`) and holds pass^3 to a `minPassK` band, as
  eslint, interlace, blog, serverless and subagent-gateway already do.
- **R11** Per-station firing counts beyond CI checks: how often each hookset hook blocked, so each
  station gets its own catch rate.

## Design

- `packages/replz/src/scorecard.ts` holds the pure part: `parseMainLog`, the classifiers
  (`isRelease`, `isFix`, `isRevert`, `isCode`, `isInert`), `oldRanges`, `blameShas`, `traceFix`,
  `scorecard`, `scorecardText` and `breaches`.
- `packages/replz/src/reruns.ts` holds the CI part: `runQueries`, `waitQueries`, `parseRuns`,
  `passK`, `firing`, `firingText` and `passKMeasure`.
- `packages/replz/src/cli.ts` holds `runScorecard` and the `scorecard` command; git and `gh` are
  seams, so tests run on a real throwaway repository and canned `gh` lines.
- `.sdlc/bands/verification-scorecard.json` is burgee's ratchet, read by
  `.github/workflows/verification-scorecard.yml` every Monday.

## Verification

`npx vitest run --root packages/replz src/scorecard.test.ts src/reruns.test.ts src/cli.test.ts`
exits non-zero when any built requirement below breaks (87 passed on 2026-12-17).

The weekly workflow ran green on 2026-11-30, 2026-12-07 and 2026-12-14 (scheduled runs of
Verification Scorecard). Re-run on `origin/main` at f21142d on 2026-12-17,
`node packages/replz/dist/bin.js scorecard --ratchet .sdlc/bands/verification-scorecard.json`
exits 0 with escape rate 9.0% and receipts 58.5%, inside the bands; recall, false alarms and
pass^3 print `unmeasured` with their `next:` lines.

## Status

| R   | Status        | Where                                                         | Check                                                                                                                                                       |
| :-- | :------------ | :------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | **Built**     | `scorecard.ts` (`parseMainLog`, `isRelease`, `scorecard`)     | `scorecard.test.ts` › `counts merged pull requests in the window, without releases or straight pushes`, `counts a pull request merged on the first day…` |
| R2  | **Built**     | `scorecard.ts` (`isFix`, `isRevert`)                          | `scorecard.test.ts` › `classifiers` (4 cases), `anchors each subject rule at the start…`                                                                  |
| R3  | **Built**     | `scorecard.ts` (`isCode`, `isInert`, `oldRanges`, `traceFix`) | `scorecard.test.ts` › `oldRanges`, `traceFix`, `finds escapes by name and by trace…`, `runScorecard on a real repository` › `traces a fix to the pull request…` |
| R4  | **Built**     | `scorecard.ts` (`scorecard`), `cli.ts` (`readDismissed`)      | `scorecard.test.ts` › `points the escape rate at the suspects…`, `takes a dismissed escape out of the rate…`; the triage refusal in `traces a fix…`       |
| R5  | **Built**     | `scorecard.ts` (`receiptMeasure`)                             | `scorecard.test.ts` › `counts a receipt, including a reasoned none…`                                                                                      |
| R6  | **Built**     | `scorecard.ts` (`runMeasures`)                                | `scorecard.test.ts` › `leaves recall and false alarms unmeasured until replz has run…`, `reads recall at the last stage…`                                  |
| R7  | **Built**     | `reruns.ts` (`runQueries`, `waitQueries`, `parseRuns`, `passK`) | `reruns.test.ts` › `runQueries`, `waitQueries`, `parseRuns`, `passK`; `scorecard.test.ts` › `does not count an attempt that waited for approval…`      |
| R8  | **Built**     | `reruns.ts` (`firing`, `firingText`)                          | `reruns.test.ts` › `firing` (4 cases), `firingText` (6 cases); `scorecard.test.ts` › `counts the runs each check ended red…`                              |
| R9  | **Built**     | `scorecard.ts` (`scorecardText`, `breaches`), `cli.ts`        | `scorecard.test.ts` › `breaches`, `the edges of a band`, `prints one line per measure…`; `cli.test.ts` › the `effects` map (`scorecard: 'read_only'`)     |
| R10 | Not built     | nothing yet                                                   | —                                                                                                                                                           |
| R11 | Not built     | nothing yet                                                   | —                                                                                                                                                           |

**Built: 9. Not built: 2.**

## Rejected alternatives

- **A single score.** Anthropic publishes none; one number would hide which stage to fix. Each
  measure stands alone with its own `next:`.
- **A model to judge escapes.** The scorecard runs free on a schedule; a traced escape is a
  suspect, and a person confirms it as a case or dismisses it with a reason.
- **Blaming every changed line.** The first triage (2026-11-25) found comment, import and
  upstream-follow lines the commonest wrong suspects, so they are not traced.
- **Counting re-runs in place of failures.** A re-run of a run that never went green may be a
  real bug; only green runs say anything about a flake.

## Out of scope

- Forges other than GitHub.
- Confirming or dismissing escapes: that is a person's triage, recorded in cases and
  `triage.json`.
