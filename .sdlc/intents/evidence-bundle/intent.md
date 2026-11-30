# Intent — a per-change evidence bundle that one command replays

> Opened 2026-11-29 from the software-factory gap comparison (interlace
> `docs/intents/software-factory/intent.md`). Ranked third of five gaps.

**Status:** draft · **Opened:** `2026-11-29` · **Owner:** `@ofri-peretz`

---

## What is wanted

Every merged PR leaves an **evidence bundle**: the intent and spec it implements, the base SHA,
each verification command with its exit code and a digest of its output, and the reviewer's
verdict. One command, given a PR number, checks out the base, re-runs the recorded commands and
reports whether each result matches.

Ships as a package (a recorder plus a replayer), so every repo in the family uses the same format.

## Why now

Rule 1 of the working agreement says decisions hand off through files, and intents and specs do.
The evidence that a change was verified does not: it lives in CI logs that expire and in session
transcripts on one machine. A reviewer reading scores instead of diffs needs to trust the score,
and a score nobody can re-derive is a claim, not a measurement (PRINCIPLES rule 4).

## Affected users and systems

- New package in this repo; adopted by burgee, eslint, interlace, serverless.
- PR workflow: one step that writes the bundle; storage is in-repo or a CI artifact (open).
- The factory scorecard reads the replay rate.

## Constraints

- Zero external dependencies; no hosted store (rules 1, 2).
- The bundle holds no secrets and no session transcripts; command output is digested, not stored.
- Adds no time to lefthook.

## Success criteria

- `npx <replayer> <pr>` exits 0 on a merged PR whose recorded results reproduce, and non-zero
  with the first mismatch named when one does not (proven on a PR with a deliberately altered
  record).
- The scorecard reports the percent of merged PRs in the last 28 days that replay.

## Open questions

- Where is the bundle kept so it outlives CI's artifact retention without bloating the repo:
  a `refs/notes/evidence` git note, a committed file, or a release asset?
- Which commands count as non-deterministic (benchmarks, live-API checks) and are recorded but
  excluded from the replay verdict?
