# Intent — hookset's Claude hooks cost a tool call no more than they buy

> Stage 1 artifact. It comes from the cross-repo review of harness hobbling (the per-repo pass
> after [interlace#534](https://github.com/ofri-peretz/interlace/pull/534)). It measures what a
> session pays on every tool call in every repo that vendors `hookset init --claude`.

**Status:** draft · **Opened:** 2026-12-08 · **Owner:** @ofri-peretz

---

## What is wanted

A Bash or Edit call in a hookset repo pays at most about one node start, roughly 50 ms, in
Claude hooks, and only when there is nothing to protect. Today it pays a full content snapshot
of the dirty tree twice: once before the call and once after. The Stop-time guarantee stays as
it is: a turn that changed code and has no passing run after the change is sent back once.

## Why now

Every repo checked vendors the same hooks: eslint, burgee, workshops, agents, blog, serverless,
interlace, subagent-gateway, whylikedis, and a work repo. Each has 13 entries in
`.claude/settings.json` on `origin/main`. `verify-before-stop.mjs` is in all of them, on:

- **PreToolUse[Bash]**, which calls `snapshot()`;
- **PostToolUse[Bash]** and **PostToolUseFailure[Bash]**, which call `ownChanged()`;
- the same three events for **Edit|Write|MultiEdit|NotebookEdit**.

Both `snapshot()` and `ownChanged()` call `contents()`. That runs
`git status --porcelain=v1 -z --untracked-files=all` and sha256-hashes every dirty file. The
call is the same whether the command was `ls` or `npm test`.

Measured on 2026-12-08: five runs per event, `PreToolUse` then `PostToolUse` for a Bash `ls`,
load average about 25.

| Checkout | Dirty paths | One hook run (ms) | Per Bash call (Pre + Post) |
| --- | ---: | --- | ---: |
| eslint (main) | 28 | 235–298 | ≈ 500 ms |
| whylikedis | 33 | 143–314 | ≈ 330 ms |
| workshops | 1 | 82–147 | ≈ 220 ms |
| subagent-gateway | 0 | 76–150 | ≈ 200 ms |
| lanai | 0 | 80–136 | ≈ 210 ms |

For scale, `guard-bash.mjs` and `stop-after-3.mjs` take 42–67 ms in the same run, which is a
bare node start. `git status -uall` alone took 632 ms in eslint and 172 ms in interlace, which
has 399 untracked files.

Usage over the last 7 days of `~/.claude/projects/**/*.jsonl`, subagents included: 102,714
Bash calls and 5,288 Edit/Write calls. At 0.2–0.5 s of hook time per call above the node-start
floor, that is about **6–15 hours of agent wall time a week** spent before or after commands.
Most of those commands are read-only (`git status`, `ls`, `grep`, `gh`), so the time buys
nothing. Every snapshot also starts a git process, and the machine's endpoint scanner taxes
each one (`~/.claude/CLAUDE.md`, "Every process start is scanned").

Don't trust the source article's numbers. Its +55% and ">80% prompt removed" come from one toy
benchmark. This intent rests only on the table above.

## Affected users and systems

- `packages/hookset/claude/verify-before-stop.mjs`, and `hookset init --claude`, which vendors
  it into each repo's `.claude/hooks/`.
- The vendored copy in every hookset repo, picked up on its next `ref` bump.
- Every Claude Code session in those repos: each Bash or Edit call gets faster.

## Constraints

- Stop must still catch "changed code, no passing run since". The `--self-test` cases must
  still pass unchanged. Don't edit them to pass.
- Another session or a generator rewriting files in a shared checkout must still not stop this
  session (the reason `snapshot`/`ownChanged` exist).
- No new dependency. Node stdlib and git only.
- The hook must never block a call or fail closed on its own error.

## Success criteria

- A benchmark committed beside the hook reports p50 ms per Bash call (Pre + Post) on a fixture
  checkout with 0 and with 30 dirty files. Both numbers are within 30 ms of a bare `node -e ''`
  start on the same machine, for a command that cannot write (`ls`, `git status`, `grep`).
- The benchmark is seen failing on today's hook first, at about 200–500 ms, before the change
  lands (rule 4).
- `node verify-before-stop.mjs --self-test` passes, including a new case where a read-only
  command leaves Stop's decision unchanged.
- One week after the vendored bump, re-running this intent's measurement on the transcripts
  shows hook time per Bash call down by at least 70%.

## Open questions

- Which is cheaper and still correct? (a) Skip the snapshot for commands that `guard-bash`'s
  parser already classes as read-only. (b) Replace the content hash with `git status` plus
  mtime/size, hashing only paths whose stat changed. (c) Snapshot once per turn instead of once
  per call. The answer is measured, not argued.
- Do the Edit|Write matchers need `ownChanged()` at all? The tool input already names the path
  the session wrote.
- Should `PostToolUseFailure` run the comparison? A failed command can still write files, so
  probably yes, but measure how often.
