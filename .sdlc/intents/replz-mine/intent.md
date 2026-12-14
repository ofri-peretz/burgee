# Intent — `replz mine`: propose rule candidates from review comments and reverts

> Split out of [`replz`](../replz/intent.md) R5 on 2026-11-24, when replz was cut at 1.0
> ([`D-20261124-replz-1-0`](../../decisions/D-20261124-replz-1-0.md)). The case-drafting half of
> R5 shipped as `replz propose`; this is the other half. A new command, so a minor of replz 1.x.

**Status:** shipped · **Opened:** `2026-11-24` · **Owner:** `@ofri-peretz` · **Shipped:** 2026-12-14 on [`b44256a`](https://github.com/ofri-peretz/burgee/commit/b44256a), the criterion checked against `main` at that commit · spec accepted by the owner's merge of #2097

---

## What is wanted

- **`replz mine`** reads merged pull requests' review comments and reverts through `gh`,
  clusters them, and writes each pattern seen in at least two pull requests, and detectable from
  a diff, to a draft file of rule candidates.
- A person accepts each candidate in a pull request; nothing becomes a rule by itself.

## Why now

replz measures the reviewer and the checks against past bugs. Mining says which check is missing:
a finding a reviewer keeps writing by hand is a lint rule or lock test nobody has written yet.

## Constraints

- No dependency outside the burgee family; `gh` is called as a process, as `propose` calls git.
- Review comments are public repository data; the draft file holds no other personal data.

## Success criteria

- `replz mine` on burgee's merged history writes at least one candidate seen in two or more pull
  requests, and a person turns one into a lint rule or lock test in a pull request.

## Status

Built on 2026-11-26 as `replz mine` (`packages/replz/src/mine.ts`). On burgee's last 30 days it drafts
one candidate, a missing changeset named by hand in four pull requests, in
[`.sdlc/replz/rule-candidates.md`](../../replz/rule-candidates.md). That candidate became a CI step
in burgee#1877 (merged 2026-11-26): hookset's `coverage()` names every package that ships a change
no changeset names, and burgee#1881 retired the review item it replaced. Reverts are not mined: a
revert's subject names what was undone, not what was wrong, so it adds no words a rule could match.
Since 2026-12-14 [`spec.md`](./spec.md) states what was built (R1–R8, all built); the owner
merged it on 2026-12-14, so the intent moved to `shipped`.

## Shipped — 2026-12-14

**Status raised to `shipped`.** R1–R8 are built and [`spec.md`](./spec.md) names the test for each.
This table is what the weekly `intent-evidence.yml` re-runs.

| Criterion | Command | Output |
| :-- | :-- | :-- |
| a pattern counts by pull request, not by finding | `npx vitest run --root packages/replz src/mine.test.ts -t "needs minPrs pull requests, not minPrs findings"` | exit 0, `src/mine.test.ts`, `1 passed` |
| a pattern seen in two pull requests is drafted | `npx vitest run --root packages/replz src/mine.test.ts -t "drafts a pair of content words seen in two pull requests"` | exit 0, `src/mine.test.ts`, `1 passed` |
| each cluster is drafted once | `npx vitest run --root packages/replz src/mine.test.ts -t "drafts a cluster once"` | exit 0, `src/mine.test.ts`, `1 passed` |
| reads both comment sources through gh and drafts | `npx vitest run --root packages/replz src/cli.test.ts -t "reads both comment sources through gh"` | exit 0, `src/cli.test.ts`, `1 passed` |
| the drafted candidate became a CI check | `npx vitest run --root packages/hookset src/changesets.test.ts -t "names the package a changeset for another package leaves out"` | exit 0, `src/changesets.test.ts`, `1 passed` |
| on burgee itself | [`.sdlc/replz/rule-candidates.md`](../../replz/rule-candidates.md), 19 findings since 2026-10-27 (not a local command: it reads GitHub through `gh`) | one candidate, "skip-changeset label", in #1839, #1854, #1861, #1870; made a CI step by #1877 |
