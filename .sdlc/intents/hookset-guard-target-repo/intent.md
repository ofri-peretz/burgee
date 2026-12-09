# Intent — guard-bash judges a commit against the repo it lands in

> Stage 1 artifact. Comes from the cross-repo review of harness hobbling (the per-repo pass after
> [interlace#534](https://github.com/ofri-peretz/interlace/pull/534)): a valid commit was refused
> because the guard checked the wrong repo's rules.

**Status:** draft · **Opened:** 2026-12-08 · **Owner:** @ofri-peretz

---

## What is wanted

When a session commits in a repo other than the one it was opened in, `guard-bash.mjs` checks the
message against that repo's commitlint config and `Verified-by:` policy. For example, a session
opened in eslint runs `cd ../burgee-x && git commit -m …`. A message the target repo's own
commit-msg hook would accept is never refused before the commit runs.

## Why now

`guard-bash.mjs` picks the repo once, from the session, never from the command
(`packages/hookset/claude/guard-bash.mjs:722`):

```js
const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
```

What happened on 2026-12-08: a session opened in eslint ran
`cd ~/repos/ofriperetz.dev/burgee-unhobble && git commit … docs(hookset): …`. The guard refused
it with eslint's scope list, which does not include `hookset`. burgee's own commit-msg hook then
accepted the same scope. It ran from `-F $S/msg.txt`, a path the guard cannot expand, so the guard had no message to judge.

So the guard fails closed against the wrong rules:

- The agent either rewrites a correct message to fit a repo it isn't committing to, or works
  around the guard. Both teach it to distrust the gate.
- Multi-repo sessions are routine here. The cross-repo reviews, the burgee → eslint/interlace
  baseline syncs and the hookset `ref` bumps all commit outside the session's own repo.

Cost of the false refusal: one wasted tool round trip, plus a rewritten commit message.

## Affected users and systems

- `packages/hookset/claude/guard-bash.mjs`, vendored into every hookset repo by
  `hookset init --claude`: eslint, burgee, workshops, agents, blog, serverless, interlace,
  subagent-gateway, whylikedis and a work repo.
- The same session-wide directory is used by the guard's other repo-specific checks. The design
  reviews each of them with this one.

## Constraints

- Uncertain means no opinion. If the target repo cannot be resolved, or it has no commitlint
  install, return no opinion; never guess at a repo.
- No new dependency. Node stdlib only.
- The guard's existing `--self-test` cases must pass unchanged.
- `git -C <dir> commit` and `cd <dir> && git commit` must both resolve.

## Success criteria

- A new self-test case: from project dir A, `cd B && git commit -m "<msg valid in B, invalid in
  A>"` returns no refusal. It is seen failing on today's guard first.
- A second new case: the mirror message (valid in A, invalid in B) is refused with B's reasons.
- The cross-repo review commit from 2026-12-08, replayed, passes the guard from an eslint session.

## Open questions

- A `-F` path that holds a shell variable (`-F $S/msg.txt`) is not expanded, so the check is
  skipped. Is that acceptable as "no opinion", or should the guard expand plain `$VAR` from the
  environment?
- Do the guard's other repo-scoped checks need the same treatment? Any check that reads
  `dir` (release gates, the receipt policy) would have the same problem.
