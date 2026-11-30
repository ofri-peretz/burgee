# Design — holdout scenarios, piloted on hookset

Intent: [`intent.md`](./intent.md). **Status:** review (awaiting the Design→Build gate).

> burgee#1944 landed this file on `main` through `auto-merge.yml` before the owner read it.
> Landing is not acceptance: Build starts only once the owner sets this status to `approved`.

Scope is one family for three weeks: `packages/hookset/`. The runner stays a script under
`scripts/holdout/` until the trial passes; the package the intent asks for is cut from it after
that, not before (see Out of scope).

---

## Threat model

The builder is an **overfitting agent, not a malicious one**: it reads whatever is in reach and
fits its change to it. It runs on the owner's machine with the owner's `gh` credentials, so any
control keyed on _who_ is reading (a private repo, a submodule, a GitHub permission) is open to
it. The only thing it cannot reach is a key that never touches the machine. An agent that writes
code to exfiltrate scenarios at CI time is out of model: that is a diff a human gate or
`claude-code-review` reads, and the canary (R9) catches it after the fact.

## Requirements

- **R1 Sealed in-tree.** Holdouts live at `.holdout/<package>/<id>.sealed`, encrypted with a
  hybrid scheme from `node:crypto` only: a fresh AES-256-GCM key per file, wrapped with
  RSA-OAEP-SHA256 (3072-bit) to the public key committed at `.holdout/public.pem`. The private
  key exists in two places: the `HOLDOUT_PRIVATE_KEY` secret of a GitHub environment `holdout`
  restricted to `main`, and the owner's 1Password. It is never written to a disk on any machine.
- **R2 Write-only for authors.** `node scripts/holdout/seal.mjs <package> < scenario.json` reads
  the plaintext from stdin, validates it against the format (R3), assigns the next id, writes the
  sealed file and prints only the id. Anyone, human or agent, can add a scenario; nobody without
  the private key can read one back, including its author.
- **R3 Format.** One scenario is one JSON object (below). Plain data, no code, no imports: an
  agent writes it in one turn from a bug report. Unknown keys are an error, so a typo fails at
  seal time rather than passing vacuously at run time.
- **R4 Graded against the base, not the head.** The runner reads `.holdout/` from the PR's
  **base** commit. A PR that adds, edits or deletes a sealed file cannot change the set it is
  scored against; a PR that touches `.holdout/` gets a `holdout-changed` label and a CODEOWNERS
  review by the owner.
- **R5 Runner.** `node scripts/holdout/run.mjs --package hookset --candidate <dir> [--check]
[--json]` decrypts each scenario in memory, makes a fresh temp directory per scenario, writes
  its `given` files there, runs each `when` step with the candidate's installed bins on `PATH`
  and checks `then`. Expected values never touch the temp directory. Each scenario has a
  30-second budget; a timeout is a failure. `--check` exits 1 when the score falls below the
  gate (R7); exit 2 means the runner could not run (no key, bad seal), never a verdict.
- **R6 Isolated from the PR's workflow.** `.github/workflows/holdout.yml` runs on
  `workflow_run` of the Quality Gate for pull requests that change `packages/hookset/**` (or
  its in-family dependencies), so its definition always comes from `main`. Job `pack` (no
  environment, `permissions: contents: read`) checks out the PR head and runs `npm pack` for
  hookset and every workspace package it depends on, uploading the tarballs. Job `score`
  (environment `holdout`, `permissions: checks: write, pull-requests: read`) checks out the base commit, installs the
  tarballs with `--ignore-scripts` into an empty project and runs R5.
- **R7 Score and gate.** Score = passed / total. During the trial the check is
  **report-only** (conclusion `neutral` whatever the score). After it, the gate is relative, not
  absolute: the check fails when any scenario that passes on `main` fails on the PR. A scenario
  that fails on `main` is a known open defect, listed, not counted against the PR.
- **R8 Reported on the PR as a check run**, `holdout / hookset`, on the PR head SHA, with
  title `11/12 holdout scenarios pass (92%)` and a summary listing failing scenario ids only
  (`h-hookset-007`). No titles, inputs or outputs reach the PR or the log: what the builder
  sees is a count and opaque ids, so it cannot iterate its way to the hidden test. The full
  verdict (actual output per failed step) is in the run's `output.text` sealed to the same
  public key; the owner opens it with `op read … | node scripts/holdout/open.mjs`.
- **R9 Canary.** Every sealed scenario carries a random `canary` string. The `score` job fetches the PR diff with
  `gh pr diff <n>` (the number from the `workflow_run` event's `pull_requests[0]`, so `score`
  also needs `pull-requests: read`) and greps it; a failed fetch is exit 2, never a pass. A
  weekly check greps every merged PR diff and the owner's local session logs (`~/.claude/projects/**`,
  local only, nothing uploaded) for any canary. A hit means a scenario leaked to a builder: the
  scenario is retired, and the trial stops (see Trial).
- **R10 Spent scenarios graduate.** When a holdout catches a defect, the fix PR's author (a
  human, or a session that is not the builder) opens it, the scenario becomes a visible
  regression test in `packages/hookset/src/`, its sealed file is deleted, and a new holdout is
  written to keep the count. A failure never edits or skips a scenario (intent constraint).
- **R11 Metrics from day one** (below), one row per merged hookset PR in
  `.sdlc/intents/holdout-scenarios/trial.jsonl`, appended weekly by
  `node scripts/holdout/metrics.mjs --since <date>` run on the owner's machine (it reads local
  session logs, which never leave the machine). The holdout fields come from the check runs
  through `gh api`, so the ledger is reproducible from GitHub plus the local logs.

### Scenario format (R3)

```json
{
  "title": "check refuses a remote pinned to a branch",
  "canary": "filled in by seal.mjs",
  "given": {
    "git": true,
    "files": {
      "lefthook.yml": "remotes:\n  - git_url: https://github.com/ofri-peretz/burgee\n    ref: main\n    configs: [packages/hookset/presets/lefthook/pre-push.yml]\n"
    }
  },
  "when": [{ "run": "hookset check --json" }],
  "then": [
    { "exit": 1 },
    { "json": "$.ok", "equals": false },
    { "stdout": { "matches": "fix:.*hookset@\\d" } }
  ]
}
```

- `given.git` runs `git init` with a fixed author; `given.files` maps relative paths to contents.
- `when[]` is a list of `{ run, stdin?, env? }`, run in order through `/bin/sh -c` in the temp
  directory; `then[]` applies to the last step unless an entry names `step: <n>`.
- `then[]` entries: `exit`, `stdout` / `stderr` with `includes` / `matches` / `notIncludes`,
  `json` (a `$.a.b[0]` path into stdout) with `equals`, `file` with `exists` / `includes`. Six
  assertion kinds; a seventh is added when a scenario needs it, not before.

## Design

```text
author session ──seal.mjs──▶ .holdout/hookset/h-*.sealed (+ public.pem)   no private key here
PR opened ─▶ Quality Gate ─▶ holdout.yml (from main, workflow_run)
   pack  : PR head → npm pack → tarballs                                    no secrets
   score : base .holdout/ + HOLDOUT_PRIVATE_KEY → run.mjs → check run on head SHA
weekly  : metrics.mjs (owner's machine) → trial.jsonl
```

Files, in build order:

1. `scripts/holdout/crypto.mjs` — `seal(plaintext, publicPem)` / `open(sealed, privatePem)`.
2. `scripts/holdout/format.mjs` — validate a scenario (R3).
3. `scripts/holdout/seal.mjs`, `run.mjs`, `open.mjs` — the three CLIs.
4. `scripts/holdout/holdout.test.mjs` — the feedback loop (Verification).
5. `.github/workflows/holdout.yml` — R6, R8; environment `holdout` set up by the owner.
6. `scripts/holdout/metrics.mjs` — R11.
7. 20 sealed hookset scenarios, written by a session that has never built in
   `packages/hookset/` this trial, drawn from the 16 fix commits touching `packages/hookset/` since 2026-11-09 (13 of them
   `fix(hookset)`, three scoped elsewhere) and
   from hookset issues (intent success criterion: ≥ 20 from real failures).

Key setup, once, by the owner, the private key held only in pipes:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 | tee >(openssl pkey -pubout > .holdout/public.pem) | gh secret set HOLDOUT_PRIVATE_KEY --env holdout
```

then save the same key to 1Password from a second pipe in the same command (the build step
writes the exact line; it is the one human step in Build).

## The four factory metrics (R11)

| Metric                                          | Per merged hookset PR, computed as                                                                                                                                                                                                                                                                       |
| :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Share of intents merged with no human code edit | `humanEdit: false` when every non-merge commit that changes a non-Markdown file carries a `Co-Authored-By: Claude` trailer. Grouped by intent through an `Intent: <slug>` commit trailer or a `.sdlc/intents/<slug>` link in the PR body; a PR naming neither is `unattributed`, counted, never dropped. |
| Holdout pass rate                               | The check run's passed / total on the PR's last head SHA, and whether any scenario that passes on `main` failed at any head SHA of the PR (a caught defect).                                                                                                                                             |
| Escaped defects                                 | A `fix(hookset)` commit, a hookset `bug` issue, a post-publish smoke failure or a holdout failing on `main`, opened within 14 days of this PR's merge and touching a file it changed. Attributed back to the PR row.                                                                                     |
| Human minutes per merged PR                     | Distinct wall-clock minutes in which the owner sent a user turn in a Claude session whose `gitBranch` is the PR's branch, plus distinct minutes with an owner review, comment or commit on the PR. A lower bound, labelled as one.                                                                       |

A metric with no data is `null`, never `0` (interlace `factory-metrics` constraint). Row shape:

```json
{
  "pr": 1950,
  "merged": "2026-12-08",
  "intent": "hookset",
  "humanEdit": false,
  "holdout": { "passed": 19, "total": 20, "caught": ["h-hookset-007"] },
  "escapes": [],
  "humanMinutes": 6
}
```

## Trial — three weeks against the current loop

**Baseline (before the trial starts).** `metrics.mjs --since 2026-11-09 --until <start>` fills
the same four metrics for the 54 hookset commits of the three weeks before, minus the holdout
field. Then the sealed set is replayed against the merge commit of each of those PRs
(`run.mjs --candidate` on a pack of that commit): every scenario that fails there and passes at
`<start>` is a defect the visible checks let through, the retro holdout yield.

**Trial.** Starts the day `holdout.yml` first posts a check on a real PR; runs 21 days,
report-only (R7). The builder loop is otherwise unchanged: same `ai-sdlc-loop`, same two gates.

**Pass, all of:**

1. Mechanism holds: the seeded regression test (Verification) is red on the unfixed runner,
   zero canary hits, and fewer than 2% of check runs are runner errors (exit 2) or flakes (a
   scenario that both passes and fails on one SHA).
2. Holdouts earn their keep: at least one defect caught during the trial, or a retro yield of
   at least one, that every visible check passed.
3. The loop is not slower: median human minutes per merged hookset PR is at most 120% of the
   baseline median, and escaped defects per merged PR do not rise.

**Stop, any of:** a canary hit (the storage model is wrong; redesign before rerunning); flakes
or runner errors at 5% or more after week 1; zero defects caught in trial and retro together
with no rise in the no-human-edit share (holdouts cost and do not pay). Either way the result is
written to `.sdlc/decisions/` with the trial ledger cited, and the intent moves to `approved`
for the package (pass) or `dropped` (stop).

On a pass, R7 switches from report-only to the relative gate, and the next step is the package
and a second family.

## Example scenarios (spent: published here, never sealed)

These ten fix the format and show the kind of task a holdout is. **Being in this file, they are
visible to every builder, so none of them is sealed**; they become visible tests in
`packages/hookset/src/` if not already covered. The sealed set is written separately (Design
step 7) and must not paraphrase these.

1. **init pins the installed version.** Given an empty git repo, `hookset init` exits 0 and
   writes a `lefthook.yml` whose every remote `ref` is `hookset@<version>` with `<version>`
   equal to `hookset --version`.
2. **init will not overwrite a hand-written file.** Given a `lefthook.yml` without the hookset
   header, `hookset init` exits 1, the file is byte-identical afterwards, and stderr names
   `--force`.
3. **check refuses a branch pin.** The format example above: a remote with `ref: main`, `check
--json` exits 1, `ok` is false, and the problem's fix line names a `hookset@` tag.
4. **check finds a missing station.** A `lefthook.yml` pulling only `pre-commit.yml`: `check`
   exits 1 and names `pre-push` among the missing stations.
5. **guard-bash denies a skipped hook.** stdin `{"tool_name":"Bash","tool_input":{"command":"git
commit --no-verify -m x"}}` to `node <pkg>/claude/guard-bash.mjs`: stdout JSON has
   `permissionDecision: "deny"`.
6. **guard-bash lets the near miss through.** Same hook, command `git log -n 5`: no deny
   (R4's `-n` rule, the incumbent false positive).
7. **guard-bash catches the environment bypass.** Commands `LEFTHOOK=0 git push` and
   `git config core.hooksPath /dev/null`: both denied.
8. **stop-after-3 counts per session.** Three `PostToolUse` payloads with a failed `npm test`
   and one session id: the third returns the stop message; a fourth payload with a different
   session id does not.
9. **context lowers and never raises.** A `CLAUDE.md` with an `@`-import over the ceiling in
   `.claude/hookset.json`: `hookset context` exits 1; after trimming, `context --update` lowers
   `context.tokens`, and a second `--update` after growing the file leaves it unchanged.
10. **worktrees never prune a dirty or locked tree.** A repo with two extra worktrees idle for 4
    days (mtime set), one with an uncommitted file and one `git worktree lock`ed: `worktrees
--prune` exits 0 and both directories still exist.

## Verification

`node --test scripts/holdout/holdout.test.mjs`, run in Quality Gate, exits non-zero when:

- a sealed file opens with the wrong key, or a tampered byte opens at all (GCM tag);
- `seal.mjs` accepts an unknown key or prints anything but the id;
- the runner passes a seeded regression: a fixture candidate whose `check` exits 0 on a branch
  pin must score 0/1 on scenario 3 (proven red against a runner whose `exit` assertion is a
  no-op, rule 4 of the working agreement);
- without `HOLDOUT_PRIVATE_KEY`, `run.mjs` exits 2, not 0 or 1;
- the builder's view holds: reading `.holdout/hookset/*.sealed` with every tool available to a
  session (plain `cat`, `git show`) yields no scenario field name. This is the intent's
  "read-deny" criterion met by construction rather than by a deny rule.

## Rejected alternatives

- **A private repo, or a submodule of an existing private one.** The builder runs with the
  owner's `gh` token and can clone either. Also a new repo is ruled out by the intent (rule 10).
- **A deny-read rule on the path** (hookset `guard-bash` or Claude `permissions.deny`). It
  covers one tool in one client; `git show`, a subprocess or another agent reads through it.
  Kept as nothing: ciphertext makes it unnecessary.
- **Symmetric encryption with one shared key.** Every author would hold the key that reads every
  scenario, and authors include agents. Asymmetric keeps authoring open and reading closed.
- **`pull_request` trigger with the key.** The PR can edit the workflow and print the
  scenarios. `workflow_run` takes the definition from `main`.
- **Scenarios as JS test files.** Code needs a sandbox and invites helpers; data is drop-in and
  checkable at seal time.
- **An absolute threshold (e.g. 90%) from day one.** Hides which scenarios were already failing
  and blocks unrelated PRs on a known defect. The relative gate blocks regressions only.
- **A comment on the PR instead of a check run.** Comments pile up per push and are not
  queryable as a status; check runs are, and the metrics read them.

## Out of scope

- The runner itself: this PR is the spec only. Build starts after the human accepts it.
- The published package (intent: "ships as a package"): cut after a trial pass.
- Families other than hookset, and adoption in eslint, interlace or serverless.
- Blocking merges during the trial; auto-merge settings; `chore(release)` PRs.
- The interlace scorecard (`factory-metrics`) reading `trial.jsonl`; this spec fixes the row
  shape so it can.
- Removing either human gate. Holdouts change what a human reads at Deploy, not whether one
  accepts.
