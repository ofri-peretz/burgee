# Intent — holdout scenarios: end-to-end checks the builder agent never sees, scored per PR

> Opened 2026-11-29 from a comparison of StrongDM's software factory, Factory.ai, Anthropic's
> long-running-agent harness guidance and GitHub Agentic Workflows against interlace
> `docs/ai-sdlc/AI-SDLC.md`. Ranked first of five gaps. Umbrella: interlace
> `docs/intents/software-factory/intent.md`.

**Status:** review · **Opened:** `2026-11-29` · **Owner:** `@ofri-peretz`

---

## What is wanted

Each package carries a set of end-to-end **holdout scenarios**: a real user task (install, run a
CLI, read its output) with an expected outcome, stored where the agent that writes the change
cannot read them. CI runs them on every PR and reports a **satisfaction score**, the fraction of
scenarios that pass, as a PR check with the per-scenario verdicts in the run log.

The mechanism ships as a package (a runner plus a scenario format), so any repo in the family
adopts it with one devDependency and one workflow step.

## Why now

Every check this repo has today (lock tests, evals in `evals/cases/`, the compat oracle, mutation
scores) is visible to the agent that writes the change. An agent that can read the test can fit
the test, and rule 2 of the working agreement ("never edit the test to make it pass") is enforced
by review, not by construction. StrongDM's factory reports that scenarios held out from the
builder are what lets humans stop reading diffs. We have no measurement of how many defects our
visible checks miss; `replz` grades the checks against bugs that happened, but only after merge.

## Affected users and systems

- New package in this repo (runner + scenario format), consumed by burgee, eslint, interlace,
  serverless.
- `.github/workflows/`: one new job per adopting repo.
- The factory scorecard in interlace reads the score (see `factory-metrics` there).

## Constraints

- Zero external dependencies (PRINCIPLES rule 2); a package, not a service (rule 1).
- No new repository to hold the scenarios (rule 10).
- Runs in CI only; never in lefthook, whose budget `pre-push-under-three-minutes` owns.
- A scenario failure never edits or skips the scenario; it opens an intent (gap 2, intake).

## Success criteria

- `npx <runner> --check` exits non-zero when a scenario fails, proven on a seeded regression.
- At least one package (burgee) has ≥ 20 scenarios drawn from real failures: Anthropic's
  "start with 20–50 tasks drawn from real failures" (interlace `docs/ai-sdlc/EVIDENCE.md#e-14`).
- The builder agent's session cannot read the scenario files: a test runs the agent's
  read-deny configuration against the scenario path and expects a refusal.
- Per merged PR, the satisfaction score is recorded; the scorecard reports the share of merged
  PRs at or above threshold and defects found by holdouts per 100 PRs.

## Open questions

Both answered in [`spec.md`](./spec.md), piloted on hookset: holdouts are sealed in-tree to a
public key whose private half is a CI environment secret (R1), and the check reports only for a
three-week trial, then blocks on a regression against `main` rather than a fixed threshold (R7).

- Where do holdouts live so the builder cannot read them without a new repo: encrypted in-tree
  with the key as a CI secret, a deny-read rule on the path, or a git submodule of an existing
  private repo?
- What threshold blocks a merge, and does a below-threshold score block or only report for the
  first month?
