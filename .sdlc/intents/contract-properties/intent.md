# Intent — `contract-properties`: property-based tests generated from the contract, with no server running

> Opened 2026-11-23 from the verification gap analysis
> ([doc](https://claude.ai/artifact/BCjCqoaRfDvtQeha24HrNi)). The post this follows names
> property-based tests as the tests an agent cannot game, because their inputs come from a
> different bias than the code. The owner's direction the same day: Interlace OSS is the toolkit
> for every verification station, and every product CLI is a burgee program. This is the
> "contract property tests" station. Working name.

**Status:** shipped · **Opened:** `2026-11-23` · **Owner:** `@ofri-peretz` · **Shipped:** 2026-12-13 on [`be652a219d`](https://github.com/ofri-peretz/burgee/commit/be652a219d), every criterion and the end state checked against `main` at that commit · accepted under the owner's 2026-11-24 delegation (the loop decides intents within a written plan)

---

## What is wanted

`apicontract props <contract>` (the subcommand follows apicontract's name when it changes) turns
the contract model into fast-check arbitraries and runs four properties against the code
apicontract generates, with no server:

- **Round-trip.** Every generated value decodes and re-encodes to the same value through the
  generated codec.
- **Validator agrees with the schema.** Every generated value passes the generated validator, and
  every value from a mutated arbitrary (one constraint broken) fails it with the right pointer.
- **Diff soundness.** When `diff` says a change is compatible for callers, every request valid
  under the old contract is valid under the new one, and every response valid under the new one
  is valid under the old. A counterexample is a classifier bug, shown as the smallest failing value.
- **Idempotent normalisation.** Normalising a contract twice gives the same model as once.

It also writes the arbitraries as a file a consumer's own tests can import, so a team gets
property tests for its handlers from the same contract.

## Why now

- apicontract's own comparison table marks "Fuzz / property-based tests" as `—`, not planned
  (`.sdlc/intents/contractdiff/comparison.md`, the testing table). Schemathesis is the one
  incumbent with it, and it needs a running server.
- fast-check is used in 5 files across this repository (`grep -rl fast-check --include=*.ts packages scripts`
  without `node_modules`, 2026-11-23), none of them in apicontract, whose classifier is the code
  that most needs inputs nobody chose.
- `apicontract-diff` already uses `compat.qnt` as a spec oracle; diff soundness is the same claim
  checked on generated data instead of on the model.

## Affected users and systems

`packages/contractdiff` (a `props` command and an arbitraries generator); consumer test suites that
import the generated arbitraries.

## Constraints

- No running server, ever; the static design is apicontract's position against Schemathesis.
- fast-check is a dependency of the generated test file only, never of apicontract's runtime.
- Seeds are printed and replayable; a failure names the smallest counterexample.
- A keyword the generator cannot produce values for is reported, never silently skipped.

## Success criteria

- All four properties run at 1,000 cases each on every contract in the corpus lane's pinned set.
- At least one planted classifier bug (a breaking change classified compatible) is caught by diff
  soundness, red before the fix and green after.
- The generated arbitraries cover every JSON Schema keyword the validator supports, listed in a
  coverage table with the command that produced it.
- **End state (the owner, 2026-11-23: every concept to its strongest form):** diff soundness runs
  on every PR that touches the classifier, and every published Interlace package with a contract
  imports its generated arbitraries in at least one test.

## Shipped — 2026-12-13

**Status raised to `shipped`.** The last pending package (linegauge, burgee#2076) merged on
2026-12-13, so every criterion and the end state hold on `main` at `be652a219d`. The readings and
each package's adoption are in [`spec.md`](./spec.md) ("Corpus lane" and "End state"); this table
is what the weekly `intent-evidence.yml` re-runs.

| Criterion | Command | Output |
| :-- | :-- | :-- |
| 1. all four properties at 1,000 cases on every pinned contract | bench run [47715815705](https://github.com/ofri-peretz/burgee/actions/runs/47715815705), bench.yml dispatched with props-full, 2026-12-07 (not a local command: the full corpus takes the job's 180 minutes) | 4,265 of 4,265 documents and 506 of 506 pairs, 0 unmeasured, 0 counterexamples |
| 2. a planted classifier bug caught by diff soundness | `npx vitest run --root packages/contractdiff src/props-run.test.ts -t "a classifier that calls a breaking change compatible"` | exit 0, `src/props-run.test.ts`, `1 passed` |
| 3. the arbitraries cover every keyword the validator reads (`GENERATED` and `REPORTED` in `props-generate.ts` are the table) | `npx vitest run --root packages/contractdiff src/props-keywords.test.ts` | exit 0, `src/props-keywords.test.ts`, `48 passed` |
| End state, first half: diff soundness on every classifier PR | `npx vitest run --config vitest.root.config.ts scripts/props-soundness-workflow-lock.test.ts` | exit 0, `scripts/props-soundness-workflow-lock.test.ts`, `4 passed` |
| End state, second half: every published package with a contract imports its arbitraries (10 adopted, none pending) | `npx vitest run --config vitest.root.config.ts scripts/published-arbitraries-lock.test.ts` | exit 0, `scripts/published-arbitraries-lock.test.ts`, `32 passed` |

## Defaults taken

Each is a default, not a decision; overturning one in review is a new decision file.

- It lives in apicontract as a command, not as a separate package.
- 1,000 cases per property per run; the weekly lane raises it to 100,000.
