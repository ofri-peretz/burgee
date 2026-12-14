# Design — `replz compare`

Intent: [`intent.md`](./intent.md). **Status:** review.

Written on 2026-12-14, after the build (2026-11-26, burgee#1873), so the intent can move to
`shipped` with a spec a person has accepted. It states what was built and where each requirement
is checked; it adds no requirement the code does not already meet.

---

## Requirements

- **R1** A config, `.sdlc/replz/compare.yaml` by default (`--config`), with `command` and
  `inputs` required and `setup`, `normalize` and `approved` optional. Every other field, an
  empty string, a `normalize` entry that is not a regular expression, and an approval digest that
  is not 12 lowercase hex digits are refused with the field named and a `fix:`.
- **R2** `replz compare --base <ref> [--head <ref>]` adds a git worktree at the base, runs
  `setup` there, then `command` once per input file (sorted by name, the file on stdin), and
  removes the worktree whether the run passed or threw. The head is the working tree, uncommitted
  changes included, unless `--head` names a ref, which gets its own worktree the same way.
- **R3** Each output compared is the exit code, stdout and stderr, with every match of each
  `normalize` pattern replaced by `<n>` (its index) in both trees, so noise never differs.
- **R4** A difference fails the run, naming the input, the first changed line (counted from 1,
  `(end)` where one side is shorter) and the `approve:` entry that accepts it, with both outputs'
  digests (the first 12 hex digits of the normalised output's sha256).
- **R5** An `approved` entry passes a difference only for that input and those two exact digests;
  an entry no difference matched is reported as stale.
- **R6** A missing config, a missing or empty inputs folder, and a setup that exits non-zero are
  refused with a `fix:`, and the worktree already made is removed.
- **R7** The command is declared `read_only` to agents (burgee's `effects`).
- **R8** Every pull request that touches packages, the compare config, the lockfile or the lane
  runs the built `compare` against the PR's base commit, and its exit code reaches the job.

## Design

- `packages/replz/src/compare.ts` holds the pure part: `parseCompareConfig` (truefit schema,
  seniority's YAML), `normalised`, `digest`, `firstDifference`, `judge` and `compareText`.
- `packages/replz/src/cli.ts` holds `runCompare`, the worktrees and the shell, through the same
  `Worktrees` and `Shell` seams `run` uses, so tests run on fakes and no real tree is touched.
- `.sdlc/replz/compare.yaml` dogfoods it on replz itself: three replz command lines in
  `.sdlc/replz/compare-inputs`, the version line normalised.
- `.github/workflows/replz-compare.yml` runs it per PR. The base worktree gets its own `npm ci`
  and build (the config's `setup`); both trees share `~/.npm` and one Turbo cache directory saved
  per base commit.

## Verification

`npx vitest run packages/replz/src/compare.test.ts packages/replz/src/cli.test.ts scripts/replz-compare-workflow-lock.test.ts`
exits non-zero when any requirement below breaks. The original gap, drift no pass/fail test
pinned, is caught by the lane itself: its first run failed on `--help` gaining `mine` and
`compare` until that change was approved with its reason.

## Status

| R   | Status    | Where                                                              | Check                                                                                                                                         |
| :-- | :-------- | :----------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | **Built** | `compare.ts` (`parseCompareConfig`, `COMPARE`)                     | `compare.test.ts` › `parseCompareConfig` (6 cases)                                                                                            |
| R2  | **Built** | `cli.ts` (`runCompare`, `outputsIn`, `readInputs`)                 | `cli.test.ts` › `runs setup and every input through the base worktree and the working tree, and passes when only noise differs`               |
| R3  | **Built** | `compare.ts` (`normalised`)                                        | `compare.test.ts` › `holds the exit code and both streams, with each pattern replaced by its number`                                          |
| R4  | **Built** | `compare.ts` (`digest`, `firstDifference`, `compareText`)          | `compare.test.ts` › `names the first line that differs…`, `heads the counts, shows each change with the entry that approves it…`             |
| R5  | **Built** | `compare.ts` (`judge`)                                             | `compare.test.ts` › `passes a change a person approved for those two exact outputs, and reports an approval nothing matched as stale`         |
| R6  | **Built** | `cli.ts` (`runCompare`, `existing`)                                | `cli.test.ts` › `refuses a missing config, an empty inputs folder and a setup that fails, removing the worktree it made`                       |
| R7  | **Built** | `cli.ts` (`compare` command)                                       | `cli.test.ts` › the `effects` map (`compare: 'read_only'`)                                                                                    |
| R8  | **Built** | `.github/workflows/replz-compare.yml`                              | `scripts/replz-compare-workflow-lock.test.ts` (5 cases)                                                                                       |

**Built: 8. Not built: 0.**

## Rejected alternatives

- **Snapshot files committed beside the inputs.** A snapshot records what the output was, not
  that a person meant the change; regenerating it in bulk hides every drift at once. An approval
  is bound to the two exact outputs and carries a reason, and goes stale when either moves.
- **Comparing against the head's own build of the base.** Sharing `node_modules` or `dist`
  between trees lets the head's code leak into the base's run; each tree installs and builds
  itself, and only the caches are shared.
- **A required check.** Making it required is a branch-protection change, which is the owner's
  call; until then a red run shows on the PR without blocking it, and the workflow lock holds that
  it is not listed as required.

## Out of scope

- Inputs other than a folder of files on stdin (arguments per input, environment per input).
- Structured diffs (JSON-aware, unordered): the first changed line is enough to act on.
- Comparing across repositories or against published npm versions; compat-oracle does the
  incumbent comparison.
