# Intent — the drop-ins add no surface the program did not ask for

**Status:** draft · **Opened:** 2026-12-06 · **Owner:** `@ofri-peretz` · **Issue:**
[#2007](https://github.com/ofri-peretz/burgee/issues/2007)

---

## What is wanted

A program that swaps `yargs` or `commander` for `burgee/yargs` or `burgee/commander`, and passes no burgee
option, behaves exactly as it did before the swap: the same `--help` text, the same accepted flags, the same
commands. `--schema`, `--json`, `--mcp` and `completion <shell>` are each turned on by the program, by name, and
any surface added later follows the same rule.

## Why now

burgee's first outside adopter asked for it. On
[open-cli-tools/concurrently#639](https://github.com/open-cli-tools/concurrently/pull/639) the maintainer
requested changes on 2026-12-03: the four extra surfaces "should be opt-in", and so should any future feature.
The PR has waited on this since. Today both façades register them whenever the program does not declare a name
itself (`#burgeeSurface` and `#takeJson` in `src/yargs/factory.ts`, the matching code in
`src/commander/command.ts`).

## Affected users and systems

- `packages/burgee`: `src/yargs/factory.ts`, `src/commander/command.ts`, `src/argv.ts` if the native engine shares
  the switch, the README's surface section.
- Every test that assumes the surfaces are on by default (`facade-surface.test.ts`, `commander/surfaces.test.ts`,
  `json-failure.test.ts`, `completion-flags.test.ts`, `fig-spec.test.ts` and others).
- The yargs and commander compatibility grades: a drop-in that adds nothing should keep or raise them.
- concurrently#639, which moves to the release that ships this.

## Constraints

- The incumbent's own test suites keep their current grade.
- A program that turns a surface on gets today's behaviour byte for byte, including J4 shadowing.
- Nothing new loads on the start-up path when every surface is off.
- This changes a published default, so it ships as a minor with a changeset that says how to turn each surface
  back on.

## Success criteria

- A test builds a program through each drop-in with no burgee option and asserts `--schema`, `--json`, `--mcp`
  and `completion bash` are all unknown to it; the test fails on today's `main`.
- A test turns each surface on and gets today's output.
- The README shows the switch for each surface.
- concurrently#639 is updated to that release, and the reply to the reviewer shows the diff that turns a surface
  on, if concurrently wants any.

## Open questions

- ~~One option per surface, or one list?~~ One list:
  [`D-20261206-opt-in-surfaces-one-list`](../../decisions/D-20261206-opt-in-surfaces-one-list.md).
- ~~Does the native engine keep them on by default?~~ Yes, only the drop-ins change:
  [`D-20261206-opt-in-surfaces-native-keeps`](../../decisions/D-20261206-opt-in-surfaces-native-keeps.md).
