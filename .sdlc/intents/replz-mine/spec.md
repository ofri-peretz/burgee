# Design — `replz mine`

Intent: [`intent.md`](./intent.md). **Status:** review.

Written on 2026-12-14, after the build (2026-11-26, burgee#1873), so the intent can move to
`shipped` with a spec a person has accepted. It states what was built and where each requirement
is checked; it adds no requirement the code does not already meet.

---

## Requirements

- **R1** `replz mine` reads two comment sources through `gh api`, each since `--days` back
  (default 30): inline review comments (`pulls/comments`) and pull request conversation comments
  (`issues/comments` whose URL is a pull request), one JSON object a line. The repository is
  `--slug`, or the one `gh` resolves in `--repo`.
- **R2** A finding is what one reviewer said about one pull request: an inline comment whole, as
  its prose; from a summary comment, only the lines that open with a severity tag (`[Important]`,
  `[Nit]`, `[Pre-existing]`). A reply, and a comment from a bot whose comments are a rule already
  firing (`RULE_BOTS`), is no finding.
- **R3** Prose drops HTML comments, folded details, fenced code, tags and badge lines; a run from
  an opener to its close is cut in one pass, never by a polynomial regular expression, because
  review comments are anyone's (CodeQL js/polynomial-redos).
- **R4** A candidate is a pair of neighbouring content words (paths, numbers, links and filler
  dropped) seen in `--min-prs` or more pull requests (default 2), counted by pull request, not by
  finding, so one reviewer repeating a pattern in one pull request does not make it one.
- **R5** Candidates rank by pull requests, then by phrase, and stop at `--limit` (default 10). A
  pair whose pull requests all sit under a pair already drafted is the same cluster and is
  dropped.
- **R6** The draft lists each candidate with one finding from each pull request, newest first,
  cut to one line of 200 characters, under a head that says nothing in it is a rule until a person
  makes it one. `--write <path>` writes it under `--repo` only when it changed, and says which.
- **R7** When no pattern recurs, the command says how many findings it read and names the fix
  (`--days`, `--min-prs`).
- **R8** The command is declared `idempotent` to agents (burgee's `effects`): it writes the draft
  file, and the same history writes the same file.

## Design

- `packages/replz/src/mine.ts` holds the pure part: `ghQueries`, `parseComments`, `findingsOf`,
  `cut`, `prose`, `wordsOf`, `mine` and `candidatesMarkdown`.
- `packages/replz/src/cli.ts` holds `runMine` and the `mine` command; `gh` is a seam, as git is
  for `propose`, so tests run on canned lines and never reach GitHub.
- `.sdlc/replz/rule-candidates.md` is burgee's own draft (`replz mine --write`).

## Verification

`npx vitest run --root packages/replz src/mine.test.ts src/cli.test.ts` exits non-zero when any
requirement below breaks.

The intent's criterion was met on burgee's own history: the draft's one candidate, a missing
changeset written by hand in #1839, #1854, #1861 and #1870, became a CI step in burgee#1877
(merged 2026-11-26): hookset's `coverage()` names every package that ships a change no changeset
names, in `changesets-pr.yml` and the shared `changeset-gate.yml`
(`packages/hookset/src/changesets.test.ts` › `coverage`). burgee#1881 then retired the review
item, because the gate answers it.

## Status

| R   | Status    | Where                                          | Check                                                                                                                                         |
| :-- | :-------- | :--------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | **Built** | `mine.ts` (`ghQueries`), `cli.ts` (`runMine`)  | `mine.test.ts` › `reads inline review comments and pull request comments since the date…`; `cli.test.ts` › `reads both comment sources…`     |
| R2  | **Built** | `mine.ts` (`findingsOf`, `RULE_BOTS`)          | `mine.test.ts` › `findingsOf` (3 cases)                                                                                                       |
| R3  | **Built** | `mine.ts` (`cut`, `prose`)                     | `mine.test.ts` › `cut` (4 cases, one `stays linear on many opens with no close`), `prose` (4 cases)                                         |
| R4  | **Built** | `mine.ts` (`wordsOf`, `mine`)                  | `mine.test.ts` › `wordsOf` (4 cases), `needs minPrs pull requests, not minPrs findings`, `drafts a pattern however often one reviewer…`     |
| R5  | **Built** | `mine.ts` (`mine`)                             | `mine.test.ts` › `ranks by pull requests, then by phrase, and stops at the limit`, `drafts a cluster once…`                                  |
| R6  | **Built** | `mine.ts` (`candidatesMarkdown`), `cli.ts`     | `mine.test.ts` › `candidatesMarkdown` (3 cases); `cli.test.ts` › `takes --slug instead of asking gh, writes the draft…`                      |
| R7  | **Built** | `cli.ts` (`runMine`)                           | `cli.test.ts` › `says what to widen when no pattern recurs`                                                                                   |
| R8  | **Built** | `cli.ts` (`mine` command)                      | `cli.test.ts` › the `effects` map (`mine: 'idempotent'`)                                                                                     |

**Built: 8. Not built: 0.**

## Rejected alternatives

- **Mining reverts.** The intent asked for them; a revert's subject names what was undone, not
  what was wrong, so it adds no words a rule could match. A revert's bug is mined as a case by
  `replz propose` instead.
- **Clustering by embeddings or a model.** A pair of content words is deterministic, needs no
  dependency or spend, and is enough to point a person at a pattern; the person judges it.
- **Writing the rule.** A candidate is a draft for a person: a pattern a reviewer repeats can be
  a rule that is missing or a reviewer that is wrong, and only a person tells the two apart.
- **Counting findings.** One reviewer repeating a finding in one pull request says nothing about
  recurrence; the threshold counts pull requests.

## Out of scope

- Comments from other forges than GitHub, and reviews outside pull requests.
- Turning a candidate into a lint rule or lock test: that is a pull request of its own.
