---
id: D-20261228-tsrs-runs-the-type-checks
subject: 'D-20261112 kept one compiler for the type-check and the build. The owner has since asked for tsrs wherever types are checked. Does tsrs run `typecheck` while TypeScript 6.0 keeps the build?'
taken: 'Taken by the owner in chat, 2026-12: "and also tsrs if it runs type checking for any reason", asked again on 2026-12-28 ("Did we replace all from typescript/tsc to tsrs in ALL places")'
date: '2026-12-28'
superseded_by: —
---

**Yes. Every `typecheck` script runs `tsrs --noEmit`. TypeScript 6.0 keeps the emit, the build
scripts and the declaration grading, and the root `tsc` stays on the 6.0 line.** This replaces
[D-20261112-typescript-7-does-not-typecheck-yet](./D-20261112-typescript-7-does-not-typecheck-yet.md).
The condition that decision set for reopening, a TypeScript 7 that can also build, is not met. The
owner reopened it for speed.

**What it buys.** Over 26 packages, one after another on the same Mac, `tsc --noEmit` took 58.0 s and
`tsrs --noEmit` 12.9 s, measured 2026-12-26. Both passed all 26, and tsrs reported the type error
planted in each of them.

**The risk that decision named.** Two compilers can disagree, and then a push fails for a reason that
is not in the code. That risk is accepted, not removed. The packages' builds still run `tsc` over
their sources, so an error only TypeScript sees there still fails the build. Docs apps and examples
have no such second reading.

**What keeps it in place.** `scripts/typecheck-tool-lock.test.ts` fails when a `typecheck` script
goes back to `tsc` or stops passing `--noEmit`.
