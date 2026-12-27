---
id: D-20261227-push-hook-without-suites
subject: 'The pre-push hook builds, typechecks and lints; the test suites run once, in CI; and the changed lines are mutated by hand, on the owner''s machine, in a container'
taken: 'Taken — the owner''s approval of 2026-12-27, of the plan for a shorter CI'
date: '2026-12-27'
superseded_by: —
---

**The owner, 2026-12-27:** "find how we can make our CI shorter and better, reducing unnecessary
wait times". The plan that answers it, approved the same day, moves the full suites from the push
hook to CI. On mutation, 2026-12-26: "mutation testing is not a check for CI, CI exists to enforce
things", and "oxmutate should run on the local machine".

**What left `lefthook.yml`'s `pre-push`.**

| step | what it ran | where that runs now |
| --- | --- | --- |
| `battery`, its test half | `turbo run test` for the affected packages | `quality-full.yml`, on every pull request |
| `root-suite` | the root locks the change can affect | `quality-full.yml`, the whole root suite, on every pull request |
| `case-budget` | the 5 s budget over the battery's candidates | `quality-full.yml`, on every pull request |
| `mutation-changed` | `npm run mutation:changed` | by hand, before opening the pull request |

`battery` keeps the build and the affected typecheck. `lint-changed`, `lint-changed-md`,
`lint-guidance`, `truepass-diff`, `triggerlist-protect` and `weight-page` stay as they were.
`npm run test:changed` is the old `root-suite` step under a name, for running it by hand.

## Measured before deciding

- A push on the owner's machine waits for one of two test slots. Over the 48 hours to
  2026-12-27 10:55 the median wait was 89.6 minutes (34 pushes), and the slots were 99% busy.
- The last push before this change spent 11.5 s in `battery`, from cache, and 413.7 s in
  `root-suite`. Its three failures were one real one and two 60 s set-up timeouts under load.
- CI repeated the same suites on the pull request, with a median of 2.2 minutes to all green over
  the last 12.

**The cost:** a failing test shows about three minutes after the push instead of before it, and a
pull request no longer proves that its changed lines were mutated. The weekly full run
(`npm run mutation:weekly`) still fails on a breached floor.

## Consequences

- D-20261101-no-mutation-in-gha is amended: "The per-PR mutation gate is pre-push only" no longer
  holds. Its rule that no workflow mutates stands.
- `prepush-concurrency-lock.test.ts` fails when a suite or a mutation run returns to the hook, and
  when `quality-full.yml` stops running one of the suites the hook gave up.
