<!-- hookset:pr-checklist v1. Canonical copy: burgee packages/hookset/claude/github/. Repo-specific items go at the bottom. -->

## Why

<!-- One or two sentences from the user's side: what is wrong or missing today. Link the issue. -->

Intent / spec: <!-- .sdlc/intents/<slug>/ link, or "none: trivial change" -->

## What changed

<!-- The change in a few bullets. Name new domain terms and where GLOSSARY.md defines them. -->

## How this was checked

<!-- Paste commands and their real output. "Tests pass" with no output does not count. -->

| Check | Command | Result |
| ----- | ------- | ------ |
|       |         |        |

## Checklist

Tick each box, or strike it through (`~~item~~`) and give the reason it doesn't apply.

- [ ] Title is a Conventional Commit (`type(scope): subject`), and every commit has a `Verified-by:` line
- [ ] Planned first: a linked intent/spec, or the change is one obvious edit
- [ ] Red first: a test or check that fails on the old code, with its output pasted above
- [ ] Green: the same command passes now, with output pasted; the test was not edited to pass
- [ ] Regression guard: a check that would catch this again, proven red on the unfixed state
- [ ] Ran it as a user would (the `verify` skill), not only the unit tests
- [ ] No new dependency outside the family, and no secret, token or personal data in the diff
- [ ] Docs, README and changeset updated for anything a user can notice
- [ ] `npx hookset check` passes (hooks, skills, context budget)
- [ ] CI green, every review thread fixed or answered with evidence, then resolved
- [ ] Auto-merge on (`gh pr merge --auto --squash`), except for `chore(release)` PRs and drafts

<!-- Repo-specific checks below this line. -->

### burgee

Floor requirements touched: <!-- F1–F4, O1–O5, E1–E5, V1–V5, S1–S4, P1–P2, D1–D2, T1; see .sdlc/intents/burgee/spec.md. "None" is a valid answer. -->

<!-- For "How this was checked", paste the block `npx provedone stamp --run "<command>" --not-checked "<gap>" --pr`
     prints. `provedone done <slug>` prints the line for an intent's success criteria. -->

- [ ] `npm run lint`: 11 Interlace plugins, zero warnings
- [ ] `npm test`: every lock and unit test
- [ ] If this touches `packages/*/src`: a changeset is included, or `skip-changeset` is applied
- [ ] Every decision or gap is a new file under `.sdlc/decisions/` or `.sdlc/gaps/`
      (`npm run ledger -- new …`), never a row in `DECISIONS.md` / `GAPS.md` or the next number

## After merge

<!-- What ships, what to watch, follow-ups. -->
