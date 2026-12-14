# Intent — `replz compare`: the same inputs through the base and the head

> The differential station of the verification toolkit: compat-oracle diffs burgee against the
> incumbents it replaces, and nothing else in any repo diffs a change against the code it changes.
> A new command, so a minor of replz 1.x.

**Status:** shipped · **Opened:** `2026-11-26` · **Owner:** `@ofri-peretz` · **Shipped:** 2026-12-14 on [`c381205c57`](https://github.com/ofri-peretz/burgee/commit/c381205c57), the criterion checked against `main` at that commit · spec accepted by the owner's merge of #2087

---

## What is wanted

- **`replz compare`** runs one command over a folder of inputs, once at a base ref and once at
  the head (the working tree by default), and fails on every output that changed.
- Noise a run always varies (timings, temporary paths, dates) is replaced by `normalize`
  patterns before the outputs are compared, so a difference left is one the change made.
- A difference a person accepts is listed under `approved` with the two outputs' digests and a
  reason. An approval holds for those exact outputs only: when either side moves, it no longer
  matches and the difference fails again. An approval nothing matched is reported as stale.

## Why now

A pass/fail suite tolerates any drift no test pinned. Old-versus-new on the same inputs catches
the drift, and the approved list is the record of each output change somebody meant.

## Constraints

- No dependency outside the burgee family; the trees are git worktrees, as `run` makes them.
- The config is the repository's own file: its patterns are trusted as the repository's code.

## Success criteria

- `replz compare` on burgee passes when only noise differs, and fails naming the first changed
  line and the entry that approves it when an output changes.

## Status

Built on 2026-11-26 (`packages/replz/src/compare.ts`). [`.sdlc/replz/compare.yaml`](../../replz/compare.yaml)
runs three replz command lines through origin/main and the working tree. Its first run failed on
`--help`, which gained `mine` and `compare`; that change is approved there with its reason, and the
second run passed with 2 the same and 1 approved. Since 2026-11-26 it runs on every pull request
that touches packages (`.github/workflows/replz-compare.yml`): the base is a worktree with its own
`npm ci` and build, both trees share the ~/.npm cache and one Turbo cache directory saved per base
commit. That approval went stale once #1873 merged and was dropped.
Since 2026-12-13 `scripts/replz-compare-workflow-lock.test.ts` holds that workflow: its triggers,
the built `compare --base` with the exit code kept through `tee`, and an inputs folder that is not
empty. Since 2026-12-14 [`spec.md`](./spec.md) states what was built (R1–R8, all built);
the owner merged it on 2026-12-14, so the intent moved to `shipped`.

## Shipped — 2026-12-14

**Status raised to `shipped`.** R1–R8 are built and [`spec.md`](./spec.md) names the test for each.
This table is what the weekly `intent-evidence.yml` re-runs.

| Criterion | Command | Output |
| :-- | :-- | :-- |
| passes when only noise differs, through a real base worktree | `npx vitest run --root packages/replz src/cli.test.ts -t "passes when only noise differs"` | exit 0, `src/cli.test.ts`, `1 passed` |
| fails naming the first changed line | `npx vitest run --root packages/replz src/compare.test.ts -t "names the first line that differs"` | exit 0, `src/compare.test.ts`, `1 passed` |
| shows each change with the entry that approves it | `npx vitest run --root packages/replz src/compare.test.ts -t "shows each change with the entry that approves it"` | exit 0, `src/compare.test.ts`, `1 passed` |
| an approval holds for those two exact outputs only | `npx vitest run --root packages/replz src/compare.test.ts -t "a person approved for those two exact outputs"` | exit 0, `src/compare.test.ts`, `1 passed` |
| runs on every pull request that touches packages, with its exit code kept | `npx vitest run --config vitest.root.config.ts scripts/replz-compare-workflow-lock.test.ts` | exit 0, `scripts/replz-compare-workflow-lock.test.ts`, `5 passed` |
| on burgee itself | CI run [49221944872](https://github.com/ofri-peretz/burgee/actions/runs/49221944872) on #2088, 2026-12-14 (not a local command: it needs a base worktree with its own install) | `3 input(s) through c381205c57 and the working tree: 3 the same, 0 approved, 0 changed` |
