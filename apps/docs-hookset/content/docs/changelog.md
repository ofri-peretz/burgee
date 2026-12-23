---
title: Changelog
description: "Every release of hookset, newest first, from its CHANGELOG.md — what changed and the pull request it came from."
---

## 1.16.0

### Minor Changes

- [#2147](https://github.com/ofri-peretz/burgee/pull/2147) [`3a50148`](https://github.com/ofri-peretz/burgee/commit/3a501488594c6cb94aaa91d4d0d55cb07985355f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset check` now reads `.claude/skills.lock`, the file a sync from `ofri-peretz/skills` writes. A
  skill the lock lists and the repo lacks is an error; one the repo edited is a warning, because the
  sync keeps a repo's own edits. `hookset init --claude` leaves the skills in the lock alone and still
  writes its own copy of the others. A repo without the file sees no change.

## 1.15.1

### Patch Changes

- [#2122](https://github.com/ofri-peretz/burgee/pull/2122) [`24c0f95`](https://github.com/ofri-peretz/burgee/commit/24c0f95024019bf2b941db3bf2e34821c1944a6d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `verify-before-stop` no longer blames a session for code it did not write. Ownership is now per checkout, so moving to another worktree does not claim what was already uncommitted there, and overlapping Bash calls each keep their own snapshot.

## 1.15.0

### Minor Changes

- [#2116](https://github.com/ofri-peretz/burgee/pull/2116) [`e1a3828`](https://github.com/ofri-peretz/burgee/commit/e1a38281708f00148432cf535f1748466099908c) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Stop agents stalling on merge conflicts. `guard-bash` denies bailing out (`--abort`, `rebase --skip`), taking one side for the whole tree (`checkout --ours .`, `-X theirs`, `-s ours`) and tools that wait on a terminal (`mergetool`, `add -p`, `rebase -i`), and says how to resolve instead. `init --claude` sets `GIT_EDITOR=true`, `GIT_SEQUENCE_EDITOR=true`, `GIT_MERGE_AUTOEDIT=no`, `GIT_TERMINAL_PROMPT=0` and `GIT_PAGER=cat` in `.claude/settings.json`, and `check` fails (`claude-git-env`) without them.

### Patch Changes

- [#2118](https://github.com/ofri-peretz/burgee/pull/2118) [`c958d18`](https://github.com/ofri-peretz/burgee/commit/c958d187e0d17e52b0d01d4194e774adf7358d5e) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The Bash guard also denies `cherry-pick --skip`, `am --skip` and whole-tree `restore --ours|--theirs`.

## 1.14.0

### Minor Changes

- [#2112](https://github.com/ofri-peretz/burgee/pull/2112) [`a6df649`](https://github.com/ofri-peretz/burgee/commit/a6df64921ae1e9cece24e94b020dacb8b26443aa) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset init --claude` installs Matt Pocock's codebase-design and improve-codebase-architecture skills (deep-module vocabulary; a scan that reports where to deepen, as HTML), vendored at 6634aff3.

## 1.13.0

### Minor Changes

- [#2108](https://github.com/ofri-peretz/burgee/pull/2108) [`60bee65`](https://github.com/ofri-peretz/burgee/commit/60bee6546b70c6f29fc7a616de30a07282cffc98) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset init --claude` installs Matt Pocock's tdd skill (red-green loop; tautological-test and mock-drift anti-patterns), vendored at 0cf239c8.

## 1.12.1

### Patch Changes

- [#2104](https://github.com/ofri-peretz/burgee/pull/2104) [`f21142d`](https://github.com/ofri-peretz/burgee/commit/f21142dce54c234f2922f1dfdd2e204d511a0b77) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - guard-bash lints a `git commit` message against the repo the commit runs in (`cd X &&` or `git -C X`), not the session's cwd.

- [#2107](https://github.com/ofri-peretz/burgee/pull/2107) [`b9d32ec`](https://github.com/ofri-peretz/burgee/commit/b9d32ec3e7472e41a4d6747a0cd472dd02cdc11d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Vendored Matt Pocock skills move to mattpocock/skills@0cf239c8. grilling now says a session is done only once every fact has been looked up.

## 1.12.0

### Minor Changes

- [#2094](https://github.com/ofri-peretz/burgee/pull/2094) [`8fea7f5`](https://github.com/ofri-peretz/burgee/commit/8fea7f5b8babbc2d32b892e8311613eec507903b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Pre-push now waits in one machine-wide queue first. `hookset-queue` runs the new `heavy` script,
  which lets at most two heavy jobs run at once and holds the slot until the push ends, so pushes from
  many sessions take turns and no step spends its own timeout waiting. A killed job frees its slot.
  Without `heavy` on `PATH` the step passes at once.

## 1.11.0

### Minor Changes

- [#2016](https://github.com/ofri-peretz/burgee/pull/2016) [`6d1ba6a`](https://github.com/ofri-peretz/burgee/commit/6d1ba6ae4ced6fd474a6ed216c490968845b947f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset init --claude` writes `.claude/skills/grill-with-docs/SKILL.md`, the `/grill-with-docs` entry point: the grilling interview with `domain-modeling` alongside, so GLOSSARY.md terms and ADRs are written as each decision settles. `hookset check` reports it when missing, like the rest of the planning kit.

## 1.10.0

### Minor Changes

- [#2008](https://github.com/ofri-peretz/burgee/pull/2008) [`c80000c`](https://github.com/ofri-peretz/burgee/commit/c80000cf2865e153ddd492fe854ac7d2b625608c) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset init --claude` now writes a planning kit, and `hookset check` reports any piece that is missing:
  `grill-me` and `grilling` (interview before planning), `domain-modeling` with its glossary and ADR formats
  (vendored from mattpocock/skills, MIT, pinned), `plan` (writes `intent.md` and `spec.md`, then stops at the
  human gate), and a shared `.github/PULL_REQUEST_TEMPLATE.md` checklist marked `hookset:pr-checklist v1`.

## 1.9.0

### Minor Changes

- [#1962](https://github.com/ofri-peretz/burgee/pull/1962) [`7e3f8ca`](https://github.com/ofri-peretz/burgee/commit/7e3f8caa80093c38cae2ea28a29f3f6a63b2bb84) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The pre-push preset no longer runs a `hookset-proofline` step (`npm run --if-present hook:proofline`), and `hookset check` no longer warns that the proofline station is not declared. The commit-msg `provedone` station (`hook:provedone`, a `Verified-by:` receipt) replaced it, no repo declares `hook:proofline`, and the warning showed in every consumer repo while the station it named was already live.

## 1.8.0

### Minor Changes

- [#1959](https://github.com/ofri-peretz/burgee/pull/1959) [`0c394f4`](https://github.com/ofri-peretz/burgee/commit/0c394f4fec828a1fc5709f440d4ef9dee833fcd7) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset check` fails `unreadable-action-ref` on a step action whose ref holds an `@` (`.../triggerlist-review@hookset@1.1.1`), the hookset remote included: GitHub fails such a workflow before any job starts. A reusable workflow at a `hookset@<version>` tag still passes.

## 1.7.1

### Patch Changes

- [#1949](https://github.com/ofri-peretz/burgee/pull/1949) [`2225078`](https://github.com/ofri-peretz/burgee/commit/2225078920e56175f9ef3a20fa42297cd8f1b888) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The Claude pack passes oxlint's correctness, suspicious and perf categories, so a consumer that lints its whole tree (serverless does) no longer fails on the vendored `guard-bash.mjs` and `verify-before-stop.mjs`. A pack test runs oxlint over every hook to keep it that way.

## 1.7.0

### Minor Changes

- [#1933](https://github.com/ofri-peretz/burgee/pull/1933) [`e856d8d`](https://github.com/ofri-peretz/burgee/commit/e856d8da2e288e5d9aab1eb8a7185f7c1f4c0ad1) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `init --claude` no longer installs the CodeGraph MCP server (+22.5% cost over plain grep in a measured bench, no Anthropic endorsement), and removes the CodeGraph wiring an earlier init left (hook, vendored file, enabled server, allowed tool, and the `.mcp.json` entry when it is the old pin). It enables Anthropic's `typescript-lsp@claude-plugins-official` plugin instead, never flipping an explicit `false`. `verify-before-stop` no longer judges `.claude/settings.local.json*` or `*.tmp.*` files, which sent turns back over Claude Code's own atomic-write temp files.

- [#1934](https://github.com/ofri-peretz/burgee/pull/1934) [`f206c5d`](https://github.com/ofri-peretz/burgee/commit/f206c5d02ab9dd0a77740be6f28a224fb652bec4) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `init --claude` vendors a fifth Claude Code hook, `format-on-edit.mjs`: on PostToolUse for Edit, Write and MultiEdit it runs the repo's own `node_modules/.bin/prettier --write` on the file just written, only in a repo that formats with prettier (a config, `.prettierignore`, a `prettier` key or a `prettier --check` script). It never blocks and prints nothing; `HOOKSET_FORMAT=0` turns it off.

## 1.6.0

### Minor Changes

- [#1920](https://github.com/ofri-peretz/burgee/pull/1920) [`629f259`](https://github.com/ofri-peretz/burgee/commit/629f259134604fbdeab0066cf9b108940a90e5fe) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset check` fails on a `uses:` under `.github` that names a tag or a branch instead of a commit SHA (`unpinned-action`), by file and line, with the `git ls-remote` that finds the commit. A tag can be moved to other code; a SHA cannot. Local actions, docker images and the hookset remote itself (pinned by its `hookset@<version>` tag) are exempt.

## 1.5.1

### Patch Changes

- [#1902](https://github.com/ofri-peretz/burgee/pull/1902) [`b00d085`](https://github.com/ofri-peretz/burgee/commit/b00d0855319c3c1bf4733871012a8caff7cc72a7) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset init` writes `.claude/settings.json`, `.mcp.json` and `.claude/hookset.json` the way Prettier prints them, so a repo whose format gate covers `.claude/` stays green after an upgrade (four repos failed it on the 1.5.0 rollout). `hookset check` now reports `parallel-with-piped` when a repo's own `pre-push` sets `parallel: true` beside the piped preset: lefthook refuses that pair, so the push could not start.

## 1.5.0

### Minor Changes

- [#1895](https://github.com/ofri-peretz/burgee/pull/1895) [`683f868`](https://github.com/ofri-peretz/burgee/commit/683f868a07a55f00ee0e9b6b35ae2621a189a8a7) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - verify-before-stop judges only code this session changed: paths its Edit/Write tools wrote, and paths whose content changed across one of its Bash calls. Another session or a generator rewriting files in the same checkout no longer sends this session's turn back. `hookset init --claude` adds the two new hook entries (PreToolUse Bash, PostToolUse Edit|Write|MultiEdit|NotebookEdit); `hookset check` reports a repo missing them.

  Every pack hook now carries a Claude Code `timeout` (10 s for guard-bash and stop-after-3, 30 s for the rest), so a stuck hook is killed instead of holding the session. `hookset init --claude` adds it to entries wired before, and keeps a timeout the repo set.

  The lefthook presets every repo pulls now stop a push at its first failing step (`piped: true`) and give every step a timeout (pre-commit 30 s, commit-msg 1 m, verify 4 m, mutation 5 m, the rest 2 m), so a git hook fails instead of hanging.

## 1.4.2

### Patch Changes

- [#1890](https://github.com/ofri-peretz/burgee/pull/1890) [`9ff2264`](https://github.com/ofri-peretz/burgee/commit/9ff2264d2a1c9d01578fa045ad2e6399c9f42f5b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The vendored `guard-bash.mjs` checks for a merge commit with `startsWith("Merge ")` instead of
  `/^Merge /.test(…)`. Consumers copy the pack byte for byte, so oxlint's
  `unicorn/prefer-string-starts-ends-with` failed their lint on a line they could not edit (agents
  had to keep the vendored hooks out of oxlint). A test now fails on any anchored-literal regex in
  the pack.

## 1.4.1

### Patch Changes

- [#1884](https://github.com/ofri-peretz/burgee/pull/1884) [`51710bf`](https://github.com/ofri-peretz/burgee/commit/51710bfa31ec5bbd2da8e89bc032526fc68cd98b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset worktrees --size` sizes each worktree after every worktree's git has finished. A linked
  worktree's index lives under the main one's `.git/worktrees/`, so sizing the main tree while
  another worktree's `git status` rewrote that index read a size that was gone a moment later.
- Updated dependencies [[`51710bf`](https://github.com/ofri-peretz/burgee/commit/51710bfa31ec5bbd2da8e89bc032526fc68cd98b)]:
  - burgee@2.2.4

## 1.4.0

### Minor Changes

- [#1877](https://github.com/ofri-peretz/burgee/pull/1877) [`5c57753`](https://github.com/ofri-peretz/burgee/commit/5c5775332fc5a4fdf27cf975661d9be14f243bfb) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Add `coverage()` and `coverageText()` (`src/changesets.ts`): every package a pull request ships a change to must be named in one of its changesets. Source that is not a test, fixture or snapshot counts, and so does a manifest change beyond `devDependencies`. The shared `changeset-gate` workflow runs it at the hookset tag `lefthook.yml` pins. Test-only changes no longer need a changeset or the `skip-changeset` label.

### Patch Changes

- [#1880](https://github.com/ofri-peretz/burgee/pull/1880) [`8c8563d`](https://github.com/ofri-peretz/burgee/commit/8c8563d593ec3bed9bfa98cbeec855de0b80cbb2) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset context` in the shared `hookset-check.yml` workflow runs again. Since 1.2.0 `context.ts` imported `./core.js`, which does not exist where the workflow type-strips the source from the tag, so the step failed with ERR_MODULE_NOT_FOUND in every repo pinned to 1.2.0 or 1.3.0. It now imports nothing relative and reads `stations.json` itself, and a test loads it the way the workflow does.

## 1.3.0

### Minor Changes

- [#1872](https://github.com/ofri-peretz/burgee/pull/1872) [`01a441f`](https://github.com/ofri-peretz/burgee/commit/01a441f266e5be55b798f09bf9e64436e1497896) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The Claude Code `guard-bash` hook now lints a `git commit -m …` / `-F …` message before the commit runs. It uses the repo's own commitlint config and, where the repo runs the provedone station, the `Verified-by:` receipt rule, and denies in about half a second with the fix (the valid scopes, "add `Verified-by: <command> -> exit 0`", the 100-character footer limit). Before, the same failures came from `commit-msg` only after the multi-minute `pre-commit` had run. A repo with no commitlint config or install, a commit that opens the editor, and any internal error get no opinion. Re-run `hookset init --claude` to vendor the new copy.

- [#1868](https://github.com/ofri-peretz/burgee/pull/1868) [`a10c24d`](https://github.com/ofri-peretz/burgee/commit/a10c24d79a7f4bfe08f7c240b7010cb0ab676d13) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The Claude pack gains `worktree-sweep.mjs`, a SessionStart hook that runs the repo's own `hookset worktrees --prune` in the background at most once a day per clone, so the worktrees agents leave behind are cleaned up without anyone asking. It removes only worktrees that hold no work. `HOOKSET_WORKTREES=0` turns it off, `HOOKSET_WORKTREES_OLDER_THAN=<days>` sets the age, and `git worktree lock` keeps a worktree out of every sweep. `hookset check` now wants it vendored and wired like the rest of the pack; `hookset init --claude` does both.

- [#1862](https://github.com/ofri-peretz/burgee/pull/1862) [`e966499`](https://github.com/ofri-peretz/burgee/commit/e966499fcf2368e4cb2a1c39a09df938380be8f8) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset worktrees` lists every linked git worktree of a clone (the ones Claude Code's `--worktree`, subagent isolation and other agents leave behind), with `--size` its size on disk, and why each stays. `--prune` removes only those that hold no work: not the main or current one, not locked, an empty `git status`, every commit on a remote, and unchanged for `--older-than` days (default 3), through `git worktree remove` without `--force`, then `git worktree prune`. Branches are kept. `--include-local-commits` lets a commit that is only on this machine go too, and `git worktree lock` keeps a worktree out of every sweep.

### Patch Changes

- [#1859](https://github.com/ofri-peretz/burgee/pull/1859) [`0123ec6`](https://github.com/ofri-peretz/burgee/commit/0123ec663d1984f03ba442700963571e6bfac6ef) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The codegraph hook indexes `.` from the repo folder instead of passing the folder path, so on Windows, where npx runs through a shell, a path with a space in it no longer splits.
- Updated dependencies [[`54403b9`](https://github.com/ofri-peretz/burgee/commit/54403b91c6a023db0c354c206e6d1c6c5bb40796), [`02f3ce0`](https://github.com/ofri-peretz/burgee/commit/02f3ce03b0075db5e0e99b991ad767dd2b396ccb)]:
  - burgee@2.2.3

## 1.2.0

### Minor Changes

- [#1849](https://github.com/ofri-peretz/burgee/pull/1849) [`cc5c7ad`](https://github.com/ofri-peretz/burgee/commit/cc5c7ad1581d0f224b01274f97a52e0131d7e6b8) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The Claude pack runs the CodeGraph MCP server, so Claude answers "where is it, what calls it, how does A reach B" from a prebuilt symbol graph instead of a grep-and-read loop. `hookset init --claude` adds it to `.mcp.json` at a pinned version, lists `.codegraph/` in `.gitignore`, enables it in settings.json, and vendors `codegraph.mjs`, a SessionStart hook that builds the index in the background. `hookset check` fails when any of those is missing or drifted. Measured on burgee (`packages/hookset/scripts/codegraph-bench`): on flow-tracing tasks greps fell from 29 to 18 and file reads from 24 to 3.

  `hookset context` now counts what an MCP server in `.mcp.json` loads into every session: a pack server at the size `stations.json` records (codegraph: 8,652 characters, about 2,163 tokens), and names any other server as not measured. A repo that adopts the server raises its ceiling once to include it.

## 1.1.1

### Patch Changes

- [#1845](https://github.com/ofri-peretz/burgee/pull/1845) [`2ce60be`](https://github.com/ofri-peretz/burgee/commit/2ce60be944df04598293801c08f4de78fea2d619) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `verify-before-stop`'s `recordPass` takes the test run as one `{ command, failed }` argument, so the vendored hook passes a consumer's `max-params` lint at four parameters (serverless's eslint flagged five).

- [#1845](https://github.com/ofri-peretz/burgee/pull/1845) [`2ce60be`](https://github.com/ofri-peretz/burgee/commit/2ce60be944df04598293801c08f4de78fea2d619) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `verify-before-stop` records a pass only from a run that proves one: a foreground test command that runs last, with no `|`, `||`, `;` or `&` that could hide its failure or edit code after it (`npm test || true`, `npx vitest run | tail` and `npm test && sed -i … a.ts` no longer count). It reads `git status` from the work-tree root, so a hook whose cwd is a package still fingerprints the right files, and a code file renamed to a doc still counts as a code change.

  The `triggerlist-review` action that ships with this tag keeps `coderabbitai[bot]`'s comments out of the reviewer's prompt by default (`exclude-comments-by-actor`), as eslint's own review step did.

## 1.1.0

### Minor Changes

- [#1835](https://github.com/ofri-peretz/burgee/pull/1835) [`ff3dbe4`](https://github.com/ofri-peretz/burgee/commit/ff3dbe4cada0c732871538de416ed31e3f4b73ef) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset context` measures the always-loaded Claude Code context (CLAUDE.md and its `@`-imports, plus every model-invocable skill, command and subagent description) and fails when it is over the ceiling in `.claude/hookset.json`. `--update` lowers the ceiling to the current size and refuses to raise it.

- [#1834](https://github.com/ofri-peretz/burgee/pull/1834) [`48e660c`](https://github.com/ofri-peretz/burgee/commit/48e660c4202b1ef0ac5158398eb7a7b8610bbcc6) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The reusable `hookset-check.yml` workflow gains a `provedone receipts` job on pull requests: it runs `provedone gate --mode enforce` on every non-merge commit, so a commit that skipped the `commit-msg` hook (the web editor, a bypassed hook) fails CI without its `Verified-by:` receipt. The Version PR and bot-opened PRs are exempt.

- [#1836](https://github.com/ofri-peretz/burgee/pull/1836) [`eaf51bc`](https://github.com/ofri-peretz/burgee/commit/eaf51bc219a93b1fa23a40960068b5dcf911ae2f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The Claude pack gains `verify-before-stop` and a `verify` skill. `verify-before-stop` (PostToolUse and Stop) sends a turn back once when it ends on uncommitted code that no passing test run has covered; docs and the `verifyIgnore` globs in `.claude/hookset.json` do not count, and the second stop of a turn always ends it. `init --claude` writes `.claude/skills/verify/SKILL.md` from a template once, and `check` fails while it is missing, keeps a `TODO(verify)` line, or loses `name: verify` or `## Feature map`. Upgrading: run `hookset init --claude`, then fill in the skill.

## 1.0.1

### Patch Changes

- [#1824](https://github.com/ofri-peretz/burgee/pull/1824) [`fba06fa`](https://github.com/ofri-peretz/burgee/commit/fba06fac4a959f1e5abd4072c4febd4379d4db95) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The commit-msg preset's commitlint failure no longer claims the scope is wrong. It points at commitlint's own ✖ lines, which name the rule that failed: a footer line over 100 characters used to read as a scope error.

- [#1814](https://github.com/ofri-peretz/burgee/pull/1814) [`06089bd`](https://github.com/ofri-peretz/burgee/commit/06089bd8a1cdee49927e49a508e36ae7fa57ae78) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - hookset's docs have a site of their own at https://hookset.interlace.tools: guides to the presets, the two commands, pinning, the Claude Code hooks and generated files, a husky migration page and recipes. The package's `homepage` and its README's Docs line point there.

- [#1816](https://github.com/ofri-peretz/burgee/pull/1816) [`e3d4ded`](https://github.com/ofri-peretz/burgee/commit/e3d4dedb66e5204327221bacac301aeb9fb1a180) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The vendored `guard-bash.mjs` now passes the strict lint of the repos that vendor it: `globToRegExp` is one table-driven replace (cognitive complexity 16 to under 15), a redirect check uses `startsWith`, and a comment no longer reads as commented-out code.

- [#1813](https://github.com/ofri-peretz/burgee/pull/1813) [`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `hookset init` re-pins only the hookset remote's `ref:`; a repo that lists another remote first keeps that remote's pin. `hookset check` heads a failing result with every problem it lists, by severity (`hookset: 1 error, 2 warnings`), where it counted only the errors as `N problem(s)`.
- Updated dependencies [[`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21)]:
  - burgee@2.2.2

## 1.0.0

### Major Changes

- [#1808](https://github.com/ofri-peretz/burgee/pull/1808) [`068c76b`](https://github.com/ofri-peretz/burgee/commit/068c76b1ecdc5b667b36c40bed25bb5daa54026d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - hookset is 1.0. Its `.` entry, the `hookset` bin with `init` and `check`, their `--json` shape and exit codes, the lefthook presets (`commit-msg`, `pre-commit`, `pre-push`) and the steps each one runs, the Claude pack (`guard-bash`, `stop-after-3`) and the `.claude/hookset.json` fields it reads are now a semver contract: a station is removed, or a preset step starts failing where it passed, only in a 2.0. This also moves hookset past the 0.3.0 that npm will not take again. The evidence is D-20261124-hookset-triggerlist-1-0: 100% coverage, every spec row built, and a first full mutation run with no surviving mutant.

### Minor Changes

- [#1801](https://github.com/ofri-peretz/burgee/pull/1801) [`d2ec721`](https://github.com/ofri-peretz/burgee/commit/d2ec721a56e52455f1fc46cddd86fec2abb09dba) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - guard-bash denies Edit/Write on a generated file listed under `generated` in `.claude/hookset.json` (glob to the command that writes it) and names that command, so a repo drops its "regenerate, don't hand-edit" prose.

- [#1805](https://github.com/ofri-peretz/burgee/pull/1805) [`0ad24f0`](https://github.com/ofri-peretz/burgee/commit/0ad24f0e554915958ce8e66243a67cf75cd67832) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A new enforced `commit-msg` station, `hookset-provedone`, runs `npm run hook:provedone -- {1}`: a commit with no `Verified-by:` receipt fails. `hookset check` reports a repo that does not declare `hook:provedone`. Declare it as `"hook:provedone": "provedone gate --mode enforce"` with `provedone` as a devDependency.

### Patch Changes

- [#1802](https://github.com/ofri-peretz/burgee/pull/1802) [`a2f44f4`](https://github.com/ofri-peretz/burgee/commit/a2f44f4113df9db4b0061852e36a3c36e0099035) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - guard-bash closes hook-skip and publish bypasses: `--no-veri` (git takes abbreviated options), `export LEFTHOOK=0` before the commit, `lefthook uninstall` and `rm`/`mv`/`chmod` on `.git/hooks`, `GIT_CONFIG_KEY_n=core.hooksPath`, `for`/`watch` CI polling, and yarn/bun publish, `unpublish`, `deprecate`, `dist-tag add|rm`, `lerna publish`, `/usr/bin/npm publish`. It now asks before a force push, `+ref`, `--delete`, `:ref`, `--mirror` or `--prune`.

- [#1800](https://github.com/ofri-peretz/burgee/pull/1800) [`2311f8b`](https://github.com/ofri-peretz/burgee/commit/2311f8be03bd64991847e4755963f55ecf9218f5) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Ships the 0.3.0 release as 0.3.1. npm refuses 0.3.0 for `hookset` because an earlier package under that name published and then removed it, and npm never lets a removed version number be used again.

## 0.3.0

### Minor Changes

- [#1796](https://github.com/ofri-peretz/burgee/pull/1796) [`be786b0`](https://github.com/ofri-peretz/burgee/commit/be786b0a4f8c3af04f52fc08b88cdd807c347a34) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - First npm releases. `hookset` ships the verification stations as lefthook presets and a Claude Code hook pack; `triggerlist` hands a reviewer only the checklist items a diff fires.

### Patch Changes

- [#1794](https://github.com/ofri-peretz/burgee/pull/1794) [`3e107e3`](https://github.com/ofri-peretz/burgee/commit/3e107e351f79f2a0a721811fb6a540b5dcfdbd6a) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - guard-bash asks before `pnpm -F pkg publish`: a single-dash option can take the next word as its value, the same as `--filter pkg`, so the publish after it is found.

## 0.2.2

### Patch Changes

- [#1790](https://github.com/ofri-peretz/burgee/pull/1790) [`40903e7`](https://github.com/ofri-peretz/burgee/commit/40903e74a35b0c111d5a672416249034f5cabd46) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - guard-bash: `git push --dry-run` still needs the long timeout (it runs pre-push; only `git commit --dry-run` skips hooks), `npm`/`pnpm` options before `publish` still ask a person, and dot segments in an edited path cannot step around a frozen glob. stop-after-3: an interrupted test run keeps the failure count instead of resetting it.

## 0.2.1

### Patch Changes

- [#1777](https://github.com/ofri-peretz/burgee/pull/1777) [`1c6440d`](https://github.com/ofri-peretz/burgee/commit/1c6440d69333af060a46826f71e74625ff17ca05) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - guard-bash gives a command a repo lists under `ask` in `.claude/hookset.json` its own reason (rule id `repo-ask`) instead of the publish message, so a listed `-- --force` sync is not described as a release.

## 0.2.0

### Minor Changes

- [#1774](https://github.com/ofri-peretz/burgee/pull/1774) [`70f4252`](https://github.com/ofri-peretz/burgee/commit/70f425240bf3ee3e1030f50e66acd12e39b35b87) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - guard-bash denies a foreground `git commit` or `git push` under a 5-minute timeout: their hooks are the repo's gate and outlive Claude Code's default 2 minutes. The denial names the fix (`timeout: 600000` or `run_in_background: true`), so a repo's CLAUDE.md no longer has to say "not a hang".
