/**
 * K6/B4 — weight is paid per import, never per config.
 *
 * Selecting commander-, yargs- or native-shaped burgee is an *import specifier*,
 * resolved by the bundler, not a runtime `config.mode`. A runtime flag would ship
 * every front-end to every user and decline to execute two of them — full weight,
 * no benefit (competitor map §6). Separate entry points mean a user who imports
 * `burgee` never has commander or yargs in their bundle, and tree-shaking works
 * because there is nothing to shake: the bytes were never pulled in.
 *
 * This walks the import graph of every entry point in `exports` and asserts what
 * each may reach. The important property is the last test: **an entry point
 * cannot be added without declaring its budget here**, so this lock grows with the
 * package instead of rotting behind it.
 *
 * It reads `dist/`, so it measures what is published rather than what is written.
 */
import { readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const pkgRoot = fileURLToPath(new URL("..", import.meta.url));
const dist = resolve(pkgRoot, "dist");

interface Manifest {
  exports: Record<string, { import: string }>;
}

// Read rather than import: the published entry list is data here, and a JSON
// import would reach out of src/ for it.
const manifest = JSON.parse(
  readFileSync(resolve(pkgRoot, "package.json"), "utf8"),
) as Manifest;

interface EntryRule {
  /** Bare specifiers this entry may import. The host front-ends will name their peer. */
  allow: string[];
  /** Bytes reachable from it. A ratchet: lowering is free, raising is a decision. */
  budget: number;
  /** Modules this entry must never reach, whatever else changes. */
  denied: string[];
}

const RULES: Record<string, EntryRule> = {
  // The engine. Imports nothing at all, and never drags the harness in.
  // Raised from 12,000 on 2026-09-07, deliberately and once: the entry now reaches
  // the execution core and the manifest, which is the whole engine and is what
  // `import 'burgee'` should give you. 12 KB against commander's 232 KB installed.
  // Raised from 20,000 on 2026-09-07, deliberately and once more: help is rendered from
  // the manifest in core (H1 of cli-help-renderer), which is 6 KB of renderer replacing
  // 1.5 KB of placeholder. 32 KB for engine + manifest + help, against commander's
  // lib/help.js alone at 20.8 KB.
  // Raised from 32,000 on 2026-09-08 for the V family (commander-env): precedence, its
  // provenance and --explain run on every invocation, so they are core, not a lazy entry.
  // Core is now engine + manifest + help + schema + mcp + precedence: 35 KB against
  // commander's 126 KB lib/. Config discovery itself stays lazy (burgee loads it only for a
  // program that opted in), as do the completion templates.
  // Raised from 40,000 on 2026-09-08 for the S family (commander-schema): validation —
  // numbers, choices, relations, Standard Schema — runs on every invocation. Core is now
  // engine + manifest + help + schema + mcp + precedence + validate, 42.7 KB against
  // commander's 126 KB lib/. Each floor family has cost about 5 KB; the lock stays to
  // catch the accidental kind of growth, and each of these was a decision in a PR.
  // dev.js is the dev loop: dev-time only and removable (dev-loop W4), so the framework
  // never reaches it; the CLI reaches it through a dynamic import, paid only on `burgee dev`.
  // Raised from 48,000 on 2026-09-08 by the width of one function: startMcp(), the swappable
  // server the dev loop swaps manifests into, which serveMcp() now wraps (+0.4 KB; 48.1 KB
  // measured). The dev loop itself stays out of core — see the denied list.
  // Raised from 50,000 on 2026-09-08 for cli-modularity (M2 lazy nodes, M4 shared options,
  // M5 the deprecation warning, M6 resolveCommand/runCommand) and the required-positional
  // check the M6 test exposed: 50.2 KB measured before the check. Core is now 51 KB
  // against commander's 126 KB lib/.
  // Raised again (same day, same 50,000 ceiling) for the theme seam (help renderer R7, roundel "used
  // without being imported"): `renderHelp({ color, theme })` and its four styleText defaults
  // are 1 KB of core, since help is core. 49.0 KB against commander's 126 KB lib/.
  // The output stack is denied by name (U13 of cli-output-stack): `import 'burgee'` never
  // resolves a family specifier. `allow: []` already forbids every bare import; naming
  // these three records the decision, so a future `allow` entry cannot admit them by accident.
  // 52,000 was main's ceiling after the large-CLI work (#33), with the theme seam measuring
  // 51,921 inside it. Raised to 52,100 on 2026-09-09, and this is the decision that ratchet
  // exists to force rather than a drift: `--version` on a program that is a pure command
  // group answered `unknown command "--version"` and **exit 2**, where real commander and
  // real yargs both print the version and exit 0. Under E1 exit 2 means *rewrite the
  // command*, so an agent asked for a version rewrote it until it gave up — on the flag
  // people type first. The fix costs **114 bytes** (51,921 → 52,035), written as two string
  // comparisons rather than a `Set`, which was 57 bytes more for the same behaviour. The
  // ceiling is the next hundred above the measurement, leaving 65 bytes.
  //
  // The published claim is untouched: "the core entry point is under 52 KB **bundled**" is
  // a different measurement — 34,841 bytes against a 53,248 target — and this budget is
  // bytes on disk of the `dist/` files an import reaches.
  //
  // Raised again to 52,900 on 2026-09-09, for `agent-headroom` R1, and stated the same way.
  // The `--version` fix above left **20 bytes** of headroom — 52,680 measured against 52,700 —
  // so R1 is the first change of any size to arrive after it. R1 costs **213 bytes**
  // (52,680 → 52,893) and takes 16,548 off *every* `--schema` an agent reads: 39,512 → 22,964
  // on the large reference demo, for a byte-identical parse. Paid once per install against a
  // saving per invocation, which is the whole trade.
  //
  // 53,300 on 2026-09-13: `--schema` publishes `relations` (S2/S6). 395 B for the type, the
  // predicate marker and the pass-through. `validate.ts` has enforced these constraints all
  // along and the schema never said so, which left an agent discovering that `--csv`
  // conflicts with `--table` by sending both and reading exit 2 — one round trip per
  // constraint, and E1 reads exit 2 as *rewrite the command*, which invites the same pair
  // again. Measured 53,295.
  //
  // Two seniority subpaths, not the bare package — changed 2026-09-15 when the weight gate
  // caught the engine 37% over its ceiling. The barrel pulled the whole package in, including
  // a dynamic `import('seniority')` no bundler can shake; naming the halves cut 26%.
  //
  // `seniority` is the one bare import `.` admits, and it is admitted rather than denied
  // because the alternative was worse: burgee shipped its own `precedence.ts` and
  // `config.ts`, 281 lines of which `config.ts` was byte-identical to seniority's. Two
  // copies of a precedence order is two answers to "where did this value come from", and
  // `--explain` is only worth anything if the thing that picked the value is the thing that
  // reports it. The output stack stays denied by name above: colour and progress are things
  // a parser has no reason to carry, where precedence is the parser's own job.
  //
  // `closeout` is the second, admitted on 2026-09-15 on exactly that test, and it passes it
  // the same way. E5 ("SIGINT restores the terminal and exits 130") and O5 ("stdout is
  // flushed before any exit path") are both marked `R` in `.sdlc/intents/burgee/spec.md`,
  // `exit-code.ts` has declared `SIGINT: 130` since the contract was written — and **neither
  // was implemented**. The engine's only exit was `host.exit(code)`, which restores nothing
  // and truncates a pipe by definition. Writing the listener here would have been the fourth
  // copy of one in this repository; the exit is the layer's own job the way precedence is the
  // parser's. `shutdown.ts` is the whole cost: 1,001 B on disk, 51,293 -> 52,683 measured
  // against this unchanged 53,300 with the engine's 389 B of routing, so nothing was raised
  // for it. The output stack stays denied below, `caique` included — prompting is a surface
  // U13 reaches through a guarded dynamic import, not a dependency of the parser.
  // `linegauge` is the third, admitted on 2026-09-15, and it is the same argument a third
  // time. `help.ts` sized its term column, decided which terms overflow it, padded after a
  // term and wrapped every description with `String.length` — the count of UTF-16 code
  // units, which is the column count a terminal draws only for Latin-1. `部署` is two code
  // units and four columns, so a CJK or emoji command name pushed its own description right
  // of the shared column and a CJK description wrapped past the width the caller asked for.
  // `yargs/cliui.ts` has imported the same `width` for the same job since it was ported,
  // and the note under `./yargs` below records what a second copy of a width function
  // costs: it measured a 13-column string as 25. This is the first copy being deleted
  // rather than a fourth being written. Measuring a line is linegauge's own job the way
  // precedence is the parser's and the exit is closeout's, and burgee already declared the
  // dependency. 52,683 -> 52,893 measured, 210 B, against this unchanged 53,300 — the walk
  // stops at a bare import, so linegauge's own bytes are not in that number; what the 210
  // buys is that help stops guessing. Nothing was raised for it.
  //
  // 57,200 on 2026-09-16, for the plugin host, and this is the largest single raise in the
  // file — so it is the one that has to justify itself hardest. `Manifest.use()` validated
  // nothing: it pushed the plugin and called `this.add()` directly, where `defineCommand`
  // enforces the reserved names of V5 and `checkDefinition`. A plugin's command therefore
  // skipped both, and the worst case is not a tidiness one — `toParseConfig` seeds
  // `json: { type: 'boolean' }` and then writes every declared option over the top of it, so a
  // plugin option named `json` **replaced** the envelope flag. On an agent-native CLI whose
  // whole contract is that `--json` is machine-readable output, a third party could take that
  // away from every caller by naming an option, and no check anywhere said so.
  //
  // The cost is **4,191 bytes** (52,959 -> 57,150): `plugin.js` 3,922, `definition.js` 1,563
  // (split out of `validate.js`, which shrank by the same amount), `manifest.js` +38,
  // `index.js` +53, `execute.js` -310 where the reserved-name loop used to be inline. The
  // ceiling is the next hundred above the measurement, as every raise above it is, leaving
  // 50 bytes. It is not paid by a program that declines to call `use()` only in the sense
  // that nothing here is: the validator is reachable from the barrel because `use()` is
  // synchronous, and a deferred one would be a breaking signature change on a published API.
  //
  // What it buys is the whole of `plugin.test.ts`, each case of which was run red first: the
  // `json` option above, `enforce: 'mid'` (accepted, and `NaN` in the comparator), a plugin
  // with no name (accepted, attribution silently lost), a hook with no handler (a `TypeError`
  // one run later), and a contributed path that is already declared (`find()` answered the
  // first node and `resolve()` the last). Four floor families cost about 5 KB each in the
  // notes above; the plugin host is the fifth and costs 4.2.
  //
  // 58,800 on 2026-09-16 for PLAN 2.5.2, `dependsOn` / `exclusive` on the option itself.
  // **+1,621 bytes** (57,150 -> 58,771 measured, against a 57,200 ceiling), and
  // the measurement is a rebuilt `dist`, not the stale one a package-local `vitest run`
  // reads. Where it went, per built file: `manifest.js` +456 (`optionRelations` and
  // `relationsOf`, the desugaring), `definition.js` +504 (a name that is not an option, or is
  // the option itself, is refused when the command is declared), `help.js` +293 (the
  // `(requires --x)` / `(conflicts with --y)` annotations), `schema.js` +281 (the two keys on
  // the option, plus the derived relations reaching the published list), `names.js` +81
  // (`flagsOf`, one helper for three projections that were about to spell it three times),
  // `execute.js` +16, `validate.js` **-10**.
  //
  // It is the alias the plan called it — `exclusive` is `conflicts`, `dependsOn` is `implies`
  // — so there is no second engine here, and that is what keeps the number this small: one
  // `relationsOf` feeds the enforcement and the schema, and the projections are three `if`s.
  // Against it: a constraint the caller could previously only discover by being refused now
  // appears on the option's own help line, in `--schema`'s property for that option, and as
  // Fig's `dependsOn` / `exclusiveOn`.
  //
  // Trimmed before the raise rather than after: sharing `flagsOf` across `schema`, `help`,
  // `completions` and `validate` took 121 bytes off a first measurement of 58,892. Folding the
  // definition-time check into the loop already walking the options saved another 108 and was
  // then given back — `maintainability/cognitive-complexity` scored the merged
  // `checkDefinition` at 30 against a ceiling of 15, and a lint rule this repo enforces
  // outranks 108 bytes.
  //
  // 59,800 on 2026-09-17 for N6: a runnable command that declares no `effects` is refused
  // where it is declared. **+938** (58,794 -> 59,732), attributed per built file:
  // `definition.js` +720 (`checkEffects`, plus the three answers and the fourth as data),
  // `plugin.js` +74, `mcp.js` +70 (the filter now excludes `'withheld'` as well as
  // `undefined`), `execute.js` +74 (`defineCommand` passes the node's `effects` and whether
  // it runs). `manifest.js`, `schema.js` and `index.js` are unchanged to the byte: the new
  // `DeclaredEffects` is a type, and `--schema` already passed `effects` through.
  //
  // What the 938 buys is the removal of a default rather than the addition of a check.
  // `effects` was optional, and a command that omitted it was silently not served as a
  // tool — *I decided agents should not have this* and *I forgot* were the same value, so
  // an author shipped a CLI whose agent-facing half was simply absent, with a shorter
  // `tools/list` as the only evidence. `.sdlc/intents/burgee/spec.md` recorded it as the
  // quieter of the two failures. It is now the louder one, at declaration time, and
  // declining is `effects: 'withheld'` — a thing said rather than a thing forgotten.
  //
  // 60,900 on 2026-09-20 for `burgee migrate`'s A8, and **none of the 162 bytes are the
  // codemod**: `migrate.js` is 10,878 B on disk and is denied below by name, because
  // `cli.ts` reaches it through a dynamic import and the root entry must never reach it at
  // all. What the engine gained is `exitCodeOf` in `execute.js` — nine lines that read an
  // `exitCode` off a command's result the way `changedOf` already reads `changed`.
  //
  // It is a raise into a claim that is already breached (D-005: `core-under-52kb-bundled`
  // is 57,880 against 53,248), so it has to earn more than a feature does. Before this
  // there was exactly one success path and it left with `OK`: a command could emit a
  // document *or* fail, never both — `ctx.exit` unwinds before the result is written and
  // prints nothing, and a throw puts a message where the document goes. An agent migrating
  // a repository unattended needs the refusal list *and* the code; a report with no code
  // means running it twice to find out, and a code with no report means parsing prose for a
  // file name. 162 B, measured (60,661 -> 60,823), and opt-in by naming the field, so every
  // command that does not name it exits exactly as it did.
  // **42,300 on 2026-09-21, down 18,700 — the first time this budget has ever fallen.**
  // Every raise above it was a feature arriving at the root barrel; this is the barrel
  // giving four of them back. `index.ts` re-exported the value half of `help.ts`, `mcp.ts`,
  // `schema.ts`, `plugin.ts`, `manifest.ts` and `seniority/precedence` as a convenience, and
  // a re-export is not a convenience to a consumer: it makes every one of those modules live
  // for a program that reads none of them. `execute.ts` already loaded each behind an
  // `await import()`; this file was the only thing holding them on the startup path.
  //
  // They each have a door of their own now — `burgee/help`, `burgee/mcp`, `burgee/schema`,
  // `burgee/plugin`, `burgee/config` — and **every `type` stayed**, because a type re-export
  // is erased and costs a consumer nothing. `Manifest` is the class at `burgee/schema` and
  // the type here, which is what keeps `defineProgram`'s return type nameable.
  //
  // Measured 60,823 -> 42,223 on disk; bundled, the initial load a consumer pays went
  // **44,663 -> 28,637 bytes** and cold start `burgee ÷ cac` went **2.113 -> 1.737**. That
  // second number is the one D-093 declined this split on without having, which is why the
  // decision is reversed rather than re-argued. `linegauge` leaves the allow-list with
  // `help.js`: the renderer is the only thing that measured a terminal.
  //
  // 42,700 on 2026-09-22 for **374 bytes**: E6's `AUTH` code and the `AuthError` that reaches
  // it. A refused credential exited `RUNTIME` before this — the code for everything — so a
  // caller could not tell *get a credential and run it again* from *it failed, read the
  // message*, and a retry loop on one is a retry loop on both, forever. The requirement calls
  // `AUTH` "the most actionable single code in the survey" and it is the one the taxonomy was
  // missing. 374 bytes for a branch every caller can take.
  //
  // 42,750 on 2026-09-22 for O2: help follows `NO_COLOR` and `FORCE_COLOR` instead of never
  // colouring. The policy lives in `help.js`, off the startup path; what `.` pays is passing
  // the run's `io` through and asking `detectAgent`, which it already loads. Measured 42,723.
  ".": {
    allow: ["closeout", "seniority/precedence"],
    // 43,000 on 2026-09-22 for D1, the definition-time refusal of a deprecation that names no replacement: `checkDeprecated` in `definition.js`, which `plugin.js` imports, so every entry that reaches the manifest pays it — the façades included, though they never call it with `true`. Measured 42,950.
    // 43,100 on 2026-09-23 for N14, `--json=<fields>`: the selection, the listing and the refusals live in `fields.js`, imported only when `--json=` is typed; what stays on the startup path is spotting it and calling in, plus the declared `fields` copied onto the node. Measured 43,092 — after N13 moved `--schema` off the path, which is what made the room.
    // 44,500 on 2026-09-23 for E7, `defineError`: the root re-exports it, so `.` carries `define-error.js`; the engine only reads `Symbol.for('burgee.exitCode')` off a thrown error's class and never imports it. 43,950 after merging N13 (#476), which moved `--schema` off the path. Measured 43,939.
    // 44,600 with N14 (#470) and E7 together, after merging main. Measured 44,568.
    // 43,600 on 2026-09-23 for D-122, the `parse` and `shutdown` plugin stages: the `parse` loop lives in `parse-hooks.js`, loaded only when a plugin declares it; what stays is `Manifest.declares`, the call into that chunk, and registering `shutdown` on the run's teardown. Measured 43,501.
    // 45,000 with D-122 on top of N14 and E7, after merging main. Measured 44,975.
    // 45,200 with S4, `-` as stdin, on top of D-122, N14 and E7: the check lives in `stdin-dash.js`, imported only when a positional is `-`; what stays is that test and the spread. Measured 45,107.
    // 43,500 on 2026-09-23 for V8, `config explain`: the command lives in `config-explain.js`, loaded only on that path; what stays is recognising it and the `resolution` step it shares with a run. Measured 43,472.
    // 45,600 with V8 on top of D-122, N14 and E7, after merging main. Measured 45,495.
    // 45,700 with V8 on top of S4, after merging main. Measured 45,629.
    // 45,900 on 2026-09-23: D-140 and #521 on top of V8 (#481). Measured 45,883.
    // 43,150 on 2026-09-23 for D3, dynamic completion: the callback lives in `complete-dynamic.js`, loaded only when argv starts with `__complete`; what stays is that one test.
    // 45,200 with D3, dynamic completion (D-119), on top of D-122, N14 and E7, after merging main. Measured 45,156.
    // 45,900 with D3 on top of S4, V8 and F1, after merging main. Measured 45,812.
    // 46,100 with D3 on top of S4, V8, F1 and D-140, after merging main. Measured 46,066.
    // 46,650 on 2026-09-23: P2/P3 on top of D3 (#478) and D-140. Measured 46,566.
    // 46,770 on 2026-09-24 for N15: `--format=agent` is read in `fields.js` and printed by `agent-format.js`, both loaded only when a flag they own is typed; what stays is `readsLazily` and the `lines?.()` in `emit`. Measured 46,686.
    // 42,777 on 2026-09-24 for U5: the failure path (`describeFailure`, the classification table and the envelope) moved to `failure.js`, imported only from the `catch`. Measured 42,697.
    // 40,848 on 2026-09-24 for U5: relation checking moved to `relations.js`, imported only for a command that declares a relation. Measured 40,768.
    // 36,392 on 2026-09-24 for U5: every surface the engine answers without running a command — help, `--version`, `help [command…]`, `completion`, `__complete`, `config explain`, `--schema`, `--mcp` — routed from `surfaces.js`, imported only when argv could ask for one. Measured 36,312.
    // 35,561 on 2026-09-24 for U5: the config and package.json layers moved to `config-layers.js`, imported only for a program that opted into config discovery (V6). Measured 35,481.
    // 35,681 on 2026-09-24 for U5 merged with N15 (#586): the four U5 moves on top of `--format=agent`. Measured 35,601.
    // 2026-09-30, D-20260930-one-interactive-rule: `ctx.interactive` is roundel's `interactive()`,
    // read in `ctx.js` behind an `await import()` on the path that hands a handler its context.
    // That chunk also takes `env`, `onExit` and `ctx.agent`, and help reads stdout's `isTTY` itself
    // in `surfaces.js`, so `execute.js` stops importing `detectAgent` and carries only the call:
    // 35,629 -> 35,437 (-192), with `roundel` still denied by name. Bundled, the initial load of
    // `import { run } from 'burgee'` is 24,297 -> 24,278 (-19). The lazy side is `ctx.js`, 330 B,
    // plus `roundel/terminal` (878 B, roundel's own file), on a command run only — never on help,
    // `--version`, `--schema`, `--mcp` or a failure. `./cli` 55,812 -> 54,727 and `./testing`
    // 39,150 -> 38,143, because neither takes the barrel and `agent.js` left the engine's graph.
    // 2026-10-08: a missing argument no longer adds "run --help to see what it takes" beside the
    // usage line it already prints: 35,540 -> 35,474 (-66), bundled 24,270 -> 24,208 (-62).
    // 35,850 on 2026-10-19 for typed-positionals R2 (D-20261019-typed-schema-surface-weight): `ctx.args`
    // names each declared positional on every run, and one test loads R3's `typed-args.js` for a
    // command whose arguments declare a type or choices; S4's stdin gate folded into that load. Measured 35,617 -> 35,822.
    // 36,100 on 2026-10-20 for default-command R1 (D-20261020-default-command-weight): `default` is one
    // of `NODE_KEYS`, and `defineProgram` refuses two defaults at one level where it builds the tree.
    // Dispatch, help and completions read the key from their own chunks. Measured 35,822 -> 36,069.
    // 36,300 on 2026-12-28 (D-20261228-python-burgee-in-this-repository) for the failures the shared contract fixed: plain words for an option without its value, long timeouts, `onError` hooks. Measured 36,263; CI reads about 32 B more.
    budget: 36_300,
    // 45,400 with D-140 and #521 on top of S4. Measured 45,361.
    // 45,250 with D-140 (the `--json` failure classification) on top of D-122 and #521. Measured 45,227.
    // 43,500 on 2026-09-23 for P2/P3: a thrown refusal names its exit code by string (`USAGE`, `CANCELLED`, …), which is how caique's prompt verdicts reach an exit status with no dependency edge — the four-row table and its lookup sit in `describeFailure`, where every failure is read. Measured 43,450.
    denied: [
      "testing.js",
      "testing-helpers.js",
      "dev.js",
      // The codemod. `import 'burgee'` is a framework, not a migration tool, and 10 KB of
      // scanner has no business in a user's shipped CLI — `cli.ts` loads it on the
      // `migrate` path only (K6), the same arrangement `dev.js` has above.
      "migrate.js",
      // Whether a person may be asked (N12) is roundel's rule, and roundel is denied here by
      // name, so its call lives in a chunk the engine imports on dispatch and never statically.
      "ctx.js",
      "roundel",
      "flagstaff",
      "caique",
      // `commander-compat` X5: `import 'burgee'` pulls zero bytes of the commander front-end.
      // The spec named this entry as the check, but nothing here said so until 2026-10-19.
      // "the denied list" below proves these names match the front-end's own files.
      "commander.js",
      "commander",
    ],
  },
  //
  // `agent-headroom` R1 adds **134 bytes** on top of that (52,035 -> 52,169), inside the same
  // ceiling, and it is the same kind of decision: 134 bytes of core, paid once per install,
  // remove 16,548 bytes from *every* `--schema` an agent reads (39,512 -> 22,964 on the large
  // reference demo). `machineJson` lives in `schema.ts` rather than a module of its own
  // precisely to keep that 134 from being 215.
  // The harness. Test-time only, so a user's shipped CLI never pays for it.
  // Raised from 24,000 with `.` above: the harness reaches the whole engine to run a
  // program in-process, so it carries the renderer too.
  // Raised from 56,000 on 2026-09-08, once: the harness reaches the whole engine, so it
  // carries the theme seam and the fake clock (56,626 measured).
  // 58,300 on 2026-09-13: the harness reaches the schema, so it carries the 395 B above.
  // Measured 58,260.
  // `closeout` arrives here through the engine, and the harness reaches it *detached*: a run
  // that injects its own `exit` gets a registry with no listeners on it, because a harness
  // that attached nine to the test runner's process would exit the runner on the first raised
  // signal. Measured 57,005.
  // `linegauge` arrives here the same way `closeout` does: through the engine, because the
  // harness renders help to assert on it. Measured 57,215.
  // 61,400 on 2026-09-16: the plugin host arrives here through the engine, because the harness
  // runs a whole program in-process and a program may register plugins. +4,090 (57,281 ->
  // 61,371), which is the `.` raise above minus `index.js`, the barrel the harness does not
  // take. Next hundred above the measurement.
  // 63,000 on 2026-09-16 with `.` above: the harness runs a whole program in-process, so it
  // carries `dependsOn`/`exclusive` for the same reason it carries the schema. +1,621
  // (61,371 -> 62,992 measured). Next hundred above the measurement.
  // 63,100 on 2026-09-17, and this is the smallest raise in the file: **23 bytes**, the
  // width of `` from `burgee/plugin` `` added to one refusal's `fix`. That sentence is what
  // an author who never read the README is handed when their plugin declares no contract,
  // and it named `definePlugin` without saying where `definePlugin` lives — the shape
  // `plugin-schema-lock.test.ts` caught in flagstaff. 62,992 had 8 bytes spare, so the
  // ratchet caught a 23-byte string, which is exactly the size of change it exists to make
  // somebody decide about. Measured 63,015.
  // 64,000 on 2026-09-17 with `.` above: the harness runs a whole program in-process, so it
  // carries N6's refusal for the same reason it carries the schema. **+938** (63,015 ->
  // 63,953), the same four files and the same numbers as `.`, minus nothing — the harness
  // takes `index.js` too, and `index.js` did not change.
  // 65,100 on 2026-09-20 with `.` above: the harness runs a whole program in-process, so it
  // carries `exitCodeOf` for the same reason it carries the schema. **+162** (64,882 ->
  // 65,044), the same single function and the same number as `.`. `migrate.js` is denied
  // here too — a harness that reached the codemod would be measuring a surface no test runs.
  // 46,900 on 2026-09-21, down from 65,100 with `.` above: the harness runs a whole program
  // in-process, so it stops carrying the four surfaces the barrel stopped carrying. Measured
  // 46,850.
  //
  // 47,000 on 2026-09-22 for **92 bytes**, and they are the smallest raise in this file that
  // bought the most. `runBurgee` built a whole `fakeRuntime` — argv, env, cwd, stdin, per-stream
  // TTY-ness — and forwarded six of the nine to `execute`. `cwd`, `stdin` and `isTTY` were
  // computed and dropped, which is `.sdlc/intents/burgee/spec.md`'s T1 and which that document
  // calls "the row most likely to make a test pass for the wrong reason". It is: `tty: true`
  // got the non-interactive floor, and a `cwd` pointed at a fixture tree had config discovery
  // read the repository the test was running in. The 92 bytes are three forwarded fields.
  // 47,400 on 2026-09-22 with `.` above: the harness runs a whole program, so it carries
  // `AuthError` for the same reason it carries everything else. Measured 47,385.
  // 47,450 with `.`'s O2 bytes, for the same reason. Measured 47,434.
  // 47,700 with `.`'s D1 bytes. Measured 47,661.
  // 47,850 on 2026-09-23 for N14 — the same engine bytes as `.`. Measured 47,803.
  // 48,000 on 2026-09-23 for E7 — the engine's symbol read, not the module. Measured 47,965.
  // 47,500 after merging N13 (#476). Measured 47,458.
  // 48,100 with N14 (#470) and E7 together. Measured 48,087.
  // 48,300 on 2026-09-23 for D-122 — the same engine and manifest bytes as `.`. Measured 48,212.
  // 48,500 with D-122 on top of N14 and E7, after merging main. Measured 48,494.
  // 48,700 with S4 on top of D-122, N14 and E7 — the same engine bytes as `.`. Measured 48,626.
  // 48,200 on 2026-09-23 for V8 — the same engine bytes as `.`. Measured 48,183.
  // 49,100 with V8 on top of D-122, N14 and E7, after merging main. Measured 49,014.
  // 49,200 with V8 on top of S4, after merging main. Measured 49,148.
  // 49,450 on 2026-09-23: D-140 and #521 on top of V8 (#481). Measured 49,402.
  // 47,850 on 2026-09-23 for D3 — the same engine bytes as `.`. Measured 47,844.
  // 48,800 with D3 on top of D-122, N14 and E7, after merging main. Measured 48,675.
  // 49,400 with D3 on top of S4, V8 and F1, after merging main. Measured 49,331.
  // 49,700 with D3 on top of S4, V8, F1 and D-140, after merging main. Measured 49,585.
  // 50,200 on 2026-09-23: P2/P3 on top of D3 (#478) and D-140. Measured 50,085.
  // 50,290 on 2026-09-24 for N15 — the same engine bytes as `.`. Measured 50,205.
  // 46,296 on 2026-09-24 for U5 — the same failure path as `.`. Measured 46,216.
  // 44,367 on 2026-09-24 for U5 — the same relation checking as `.`. Measured 44,287.
  // 39,911 on 2026-09-24 for U5 — the same surfaces as `.`. Measured 39,831.
  // 39,080 on 2026-09-24 for U5 — the same config layers as `.`. Measured 39,000.
  // 39,200 on 2026-09-24 for U5 merged with N15 (#586) — the same engine bytes as `.`. Measured 39,120.
  // `linegauge/strip` on 2026-09-28: `stripAnsi` is linegauge's `strip` rather than a regex
  // that missed private modes, the colon SGR form and OSC 8. Measured 39,150 (+8).
  // 38,143 on 2026-09-30 (-1,007): `ctx.interactive` moved to the lazy `ctx.js`, taking `agent.js`
  // off the engine's static graph; the harness now forwards `tty` onto stdin as well (+78).
  "./testing": { allow: ["closeout", "linegauge/strip", "seniority/precedence"], budget: 39_200, denied: ["dev.js", "migrate.js"] },
  // 48,900 with D-140 and #521 on top of S4 — the same engine bytes as `.`. Measured 48,880.
  // 48,750 with D-140 on top of D-122 and #521 — the same engine bytes as `.`. Measured 48,746.
  // 48,200 on 2026-09-23 for P2/P3 — the same engine bytes as `.`. Measured 48,161.
  /**
   * The four doors the root barrel stopped holding open (see `.` above). Each is the same
   * module the engine reaches behind an `await import()`, published so a program that wants it
   * says so — and each denies `execute.js` in both spellings, because a surface that started
   * reaching the runner would quietly cost its consumer the whole framework.
   */
  // The renderer. `linegauge` is the one external it admits: help is the only surface that
  // measures a terminal. Measured 8,676.
  // 8,950 for O2's `colorFor`, which lives here so the startup path does not pay for it; it
  // takes `interactive` as a boolean because importing `detectAgent` cost this entry 1,160
  // bytes of vendor table. Measured 8,911.
  // 9,130 on 2026-09-27 for D-151: the root's help names `--schema` (clispec.dev's
  // `help-mentions-schema`), one row and the root-or-not choice. Measured 9,085 (+174).
  // Measured 8,570 (-503) on 2026-09-28: the word wrap is `linegauge`'s `wrap`, not a loop here.
  // 2026-09-28: `colorFor` is roundel's `colorLevel`, so `roundel/policy` (1,972 B, reaching
  // nothing) leaves the denied list for this entry alone. It is the lazy help chunk: the core
  // path, which still denies `roundel` by name, does not move. Measured 8,512 (-58).
  // 2026-09-30 (D-20260930-failures-teach-recovery): every runnable command lists `--explain`,
  // and the root help ends with one line for agents. Measured 8,953 (+459), inside the budget.
  // 2026-10-08: each command row lists its arguments (`get <key>`), as commander's does — B1's
  // agents spent a turn on `config get --help` without it. Measured 9,007 (+54), inside the budget.
  // 2026-10-08: help lists the `commands` the engine hands it (`config get <key>` at the root, by
  // full path, under its ancestor's heading). The row rule stays in `usage.js` and is passed in:
  // importing it would have put that whole file on this door. Measured 9,112 (+105), inside.
  "./help": {
    allow: ["linegauge", "linegauge/v8", "roundel/policy"],
    // 9,250 on 2026-10-19 for cli-help-renderer S1 (D-20261019-typed-schema-surface-weight): `(minimum: n)` and `(maximum: n)` on a number option's row. Measured 9,087 -> 9,228.
    // 9,650 on 2026-10-20 for default-command R3 (D-20261020-default-command-weight): the level's default
    // is marked `(default)` where it is listed and the usage reads `[command]`, through `run-default.js`,
    // the one lookup dispatch and completions share. Its options and examples are composed in
    // `surfaces.js`, off this door. Measured 9,228 -> 9,602.
    // 9,750 on 2026-11-24 (D-20261124-help-default-once): a description that names its default in
    // words is not told it again, `defaultNote`, for option and argument rows. Measured 9,633 -> 9,712.
    budget: 9_750,
    denied: ["index.js", "execute.js", "testing.js", "testing-helpers.js", "dev.js", "migrate.js", "roundel/tokens", "roundel/theme", "roundel/chalk", "flagstaff", "caique"],
  },
  // The MCP server. It reaches the schema and the manifest, because a tool list *is* the
  // schema, and nothing outside the package. `invoke` is injected, which is what keeps the
  // runner out. Measured 19,950. 20,300 on 2026-09-22 for D1; measured 20,265.
  // 20,520 on 2026-09-23, measured 20,480: `tools/call` now sends each argument as the flag
  // the schema advertises (`--dry-run`, not `--dryRun`) and a `false` that must be said as
  // `--no-<name>`, and a root command's tool has a name. +215 for calls that used to fail.
  // 24,790 on 2026-09-23, measured 24,747: a tool call's stdout is captured and returned as
  // its result instead of corrupting the JSON-RPC stream (+2,187 in `mcp.js`), and the capture
  // reaches the real stdout through the `host` seam, which brings `runtime.js` (+2,080) into
  // this door — every front-end that serves `--mcp` already carries it.
  "./mcp": {
    allow: [],
    // 20,400 on 2026-09-23 for N14: `--schema` publishes a command's declared `fields`. Measured 20,334.
    // 20,550 on 2026-09-23 for D-122: `Manifest.declares` and the `parse` call-in, which every entry reaching the manifest carries. Measured 20,504.
    // 20,600 with D-122 on top of N14 and E7, after merging main. Measured 20,568.
    // 20,600 on 2026-09-23 for F1: `--schema` carries the exit-code table, so `schema.js` reaches `exit-code.js`. Measured 20,594.
    // 21,000 with F1 on top of D-122, N14 and E7, after merging main. Measured 20,897.
    // 25,250 on 2026-09-23: D-140 and #521 on top of main (72a810352e). Measured 25,229.
    // 25,900 on 2026-09-24: the MCP session hold on top of P2/P3 (#484). Measured 25,806.
    // 26,250 on 2026-10-12 for mcp-current R1: a tool result carries the envelope's `data` (or its `error`) as `structuredContent`, parsed once from the text it already returns. Measured 25,850 -> 26,215.
    // 26,700 on 2026-10-12 for mcp-current R2: `tools/list` carries a command's declared `output.schema` as `outputSchema`, wrapped as `{ result }` when it is not an object type, and the result is wrapped by that schema so the two agree. Measured 26,215 -> 26,695.
    // 28,000 on 2026-10-12 for mcp-current R4 and R5: requests are dispatched without waiting for the one before, kept by id so `notifications/cancelled` aborts the call's signal and its reply is dropped; the stdout capture follows each call through `AsyncLocalStorage` instead of one global swap, which concurrent calls would have crossed; and a call with a `progressToken` sends `notifications/progress`. Measured 26,695 -> 27,991.
    // 28,200 on 2026-10-12 for mcp-current R3: `initialize` answers the revision the client asked for when it is one of `SUPPORTED_REVISIONS` (2025-06-18, 2025-11-25), and the latest otherwise, instead of 2025-06-18 to everyone. Measured 27,991 -> 28,177.
    // 28,400 on 2026-10-19 (D-20261019-typed-schema-surface-weight): a tool call that skips an optional positional fills it with its default, or is refused, instead of shifting every later value one place left. Measured 28,069 -> 28,364.
    // 28,500 on 2026-10-26 (D-20261026-typed-positionals-r4-weight): an argument's `inputSchema` property carries its JSON type and its default as that type. Measured 28,294 -> 28,428.
    // 30,800 on 2026-10-28 for A-20261027-yargs-parsesync-mcp-ended-by-exit (D-20261028-yargs-parsesync-mcp-serves-synchronously): `serveMcpSync`, the server a `.parseSync()` program gets, which reads descriptor 0 and answers synchronously so the program's own `process.exit()` cannot end it. Measured 28,428 -> 30,756, plus the ~32 B CI reads heavier, rounded up to the next 50.
    // 30,950 on 2026-11-04 for the mutation-survivor fixes: a `false` goes as `--no-<name>` when the program's `envPrefix` or config discovery could turn that boolean on, not only for a default or an `env` of its own. Measured 30,756 -> 30,891, plus the ~32 B CI reads heavier, rounded up to the next 50.
    // 31,100 on 2026-12-28 for values that look like options: an option's value goes as `--name=value`, a positional starting with `-` is refused, and a `null` request line is answered, so a value sent over `--mcp` cannot switch an option on. Measured 30,914 -> 31,038, plus the ~32 B CI reads heavier, rounded up to the next 50.
    // 31,300 on 2026-12-28 (D-20261228-python-burgee-in-this-repository) for the failures the shared contract fixed: plain words for an option without its value, long timeouts, `onError` hooks. Measured 31,230; CI reads about 32 B more.
    budget: 31_300,
    // 24,850 with the MCP stdout capture (#521) on top of D-122's 20,568. Measured 24,835.
    // 24,950 with D-140's MCP error classification on top of #521. Measured 24,900.
    denied: ["index.js", "execute.js", "testing.js", "testing-helpers.js", "dev.js", "migrate.js", "roundel", "flagstaff", "caique"],
  },
  // The schema surface and the `Manifest` class it reads. Measured 14,891.
  // 15,250 on 2026-09-22 for D1; measured 15,206.
  "./schema": {
    allow: [],
    // 15,300 on 2026-09-23 for N14: `--schema` publishes a command's declared `fields`. Measured 15,275.
    // 15,500 on 2026-09-23 for D-122, the same manifest bytes. Measured 15,445.
    // 15,300 with D-122 on top of N14 and E7, after merging main. Measured 15,294.
    // 15,550 on 2026-09-23 for F1, the exit-code table in `--schema`. Measured 15,535.
    // 15,700 with F1 on top of D-122, N14 and E7, after merging main. Measured 15,623.
    // 15,900 on 2026-12-28 (D-20261228-python-burgee-in-this-repository) for the failures the shared contract fixed: plain words for an option without its value, long timeouts, `onError` hooks. Measured 15,819; CI reads about 32 B more.
    budget: 15_900,
    denied: ["index.js", "execute.js", "testing.js", "testing-helpers.js", "dev.js", "migrate.js", "roundel", "flagstaff", "caique"],
  },
  // Configuration precedence, provenance and `--explain`, which are `seniority`'s and are
  // re-exported rather than reimplemented. 90 bytes of door. Measured 90.
  //
  // Two externals since 2026-09-22, not one: `explain` moved out of `seniority/precedence` into
  // `seniority/explain`, because a re-export there put `explain.js` on the startup path of every
  // program that resolves a configuration. This door still opens on both halves — it is the
  // configuration surface — and `.` above pays for neither.
  "./config": {
    allow: ["seniority/explain", "seniority/precedence"],
    budget: 130,
    denied: ["index.js", "execute.js", "help.js", "mcp.js", "schema.js", "testing.js", "dev.js", "migrate.js", "roundel", "flagstaff", "caique"],
  },
  // The plugin host, at the subpath the rest of the family publishes it at. Added
  // 2026-09-17: burgee was the one package that hosted plugins and published no
  // `./plugin`, so `scripts/plugin-contract-lock.test.ts` had to reach it by relative
  // path and recorded the gap in `NO_PLUGIN_SUBPATH`.
  //
  // It costs a program **nothing**, which is the only reason this entry could be added
  // without raising anything above. `manifest.js` imports `validate` from `plugin.js`
  // as a value — `use()` is synchronous — so every entry that reaches the manifest
  // already carried these bytes. The subpath only gives them a door of their own:
  // 6,301 measured, which is `plugin.js` 3,945 + `definition.js` 2,067 + `names.js` 289,
  // and `allow: []` because the host imports nothing outside the package.
  //
  // Denied the engine in both spellings. A plugin author needs the shape and the
  // refusals; if this entry ever reached `execute.js` it would mean the host had
  // started depending on the runner, and `burgee/plugin` would quietly cost a
  // consumer the whole framework.
  //
  // 7,100 on 2026-09-17 for N6, the definition-time refusal. **+794** (6,301 -> 7,095):
  // `definition.js` +720 for `checkEffects`, the three answers and the fourth, and
  // `plugin.js` +74 where `checkCommands` passes a node's `effects` and whether it runs.
  // This entry pays the largest share of that change in proportional terms and should:
  // the refusal is the plugin host's door as much as `defineCommand`'s, and a plugin's
  // command is read by exactly the code a first-party one is read by.
  //
  // 7,400 on 2026-09-22 for D1, the same door refusing `deprecated: true` — a plugin's
  // command names its replacement exactly as a first-party one must. Measured 7,359.
  //
  // 7,530 on 2026-10-08 for **64 bytes** of `plugin.js` (3,947 -> 4,011): a hook whose `filter`
  // is not `{ command: RegExp }` is refused at registration — a string threw a TypeError at
  // fire() time and a bare RegExp fired for every command — and a contributed command's refusal
  // carries `checkCommand`'s remedy as its `fix`. Paid for in the same file on the bundled
  // startup path: `burgee` 24,278 -> 24,260 B, because the hook refusals are one branch and the
  // contract fix got shorter. The other entries that reach `plugin.js` absorb the 64 bytes inside
  // their budgets. Measured 7,444.
  "./plugin": {
    allow: [],
    budget: 7_530,
    denied: ["index.js", "execute.js", "testing.js", "testing-helpers.js", "dev.js"],
  },
  // The brand generator. Pure geometry and string building — it must never reach
  // the engine, and the engine must never reach it: a CLI that ships argv parsing
  // has no reason to carry an SVG emitter.
  // The package's own command line. It is allowed to reach the engine — it IS a burgee
  // command, which is the point of it — but a user importing `burgee` must never
  // reach it, which the '.' rule's own denied list would catch.
  // Raised from 60,000 on 2026-09-08: it reaches the whole engine (48 K budget) plus the
  // brand tooling; the engine grew by three floor families this week.
  // Raised from 72,000 on 2026-09-09 for the sibling marks: `shape` (a silhouette other
  // than the swallowtail), `markings` (a second colour on it), `sheen` and `bevel` (the
  // light on it, still and swept). Four options, one clip path and two renderers.
  // 76,500 on 2026-09-16: the package's own command line is a burgee program, so it carries
  // the plugin host for the same reason `.` does. +4,090 (72,360 -> 76,450). Next hundred
  // above the measurement.
  // 78,100 on 2026-09-16 with `.` above: the package's own command line is a burgee program.
  // +1,621 (76,450 -> 78,071 measured). Next hundred above the measurement.
  // 79,100 on 2026-09-17 with `.` above, and 56 of the bytes are this package answering its
  // own question. **+994** (78,094 -> 79,088): the engine's 938, plus `cli.js` +56 for two
  // declarations that had to be made rather than defaulted. `brand` is `non_idempotent`
  // because it overwrites six files in a directory the caller names; `dev` is the first real
  // `'withheld'` in the repository, because it *is* an MCP server — a tool call that started
  // it would be a second, never-finishing server nested inside the first, on the same pipe.
  // Neither declaration existed before this commit, and neither command was a tool.
  // 81,400 on 2026-09-20 for `burgee migrate`, and the split is the whole argument for how
  // it is wired. **+1,276** (80,017 -> 81,293): 162 of them are `exitCodeOf` in the engine,
  // recorded under `.` above, and the other **1,114** are `cli.js` — the command's
  // declaration, its two options, its two examples and the dynamic import that fetches the
  // engine. `migrate.js` itself is 10,878 B and **none of it is in this number**, because
  // `cli.ts` reaches it with `await import('./migrate.js')` and the walk reports a dynamic
  // import as `lazy` rather than following it (K6). A user who runs `burgee brand` pays the
  // 1,114; a user who runs `burgee migrate` pays the rest, once, on the run that asked.
  "./cli": {
    allow: ["closeout", "roundel/contrast", "seniority/precedence"],
    budget: 81_400,
    denied: ["testing.js", "testing-helpers.js", "dev.js"],
  },
  // Arithmetic over hex strings, and the arithmetic itself is roundel's — colour is the
  // layer below this one, and the WCAG maths lived in both packages until 2026-09-09.
  // Nothing in the engine reaches this: a CLI that ships argv parsing has no reason to
  // carry a contrast checker, which is why `.` still denies `roundel` outright.
  /**
   * meow is one function over a parser, and that parser is the weight: measured 59,820 bytes,
   * of which the option contract is about 16 K and `yargs-parser` is the rest. Upstream meow
   * looks lighter only because it *depends* on yargs-parser instead of carrying it; a caller
   * installing meow installs both, and this number is what they would have paid either way.
   * Set at the measurement, which is why it is not a round figure. Sits between
   * `./commander` (112,100) and nothing — the two other front ends are larger still.
   *
   * It denies the engine outright: a caller who wanted `execute` would have imported burgee
   * itself rather than its meow-shaped door.
   */
  "./meow": {
    // `seniority/find-up` on 2026-09-28: the package.json walk is seniority's, bounded and
    // cycle-safe, instead of a loop here. Measured 61,513 (-79) on disk; the bundled door
    // grows 25,044 -> 25,744 B, the walk's symlink and depth guards it did not have.
    allow: ["seniority/find-up"],
    // 60,000 on 2026-09-23 with D-140 and #521 on top of main's A29 exports. Measured 59,931.
    // 61,300 on 2026-09-27 for **1,345 bytes**: meow's suite 132 → 146 / 148, level with its
    // control. Unknown flags checked as tokens (`help`/`version as an unknown flag`, `commands do
    // not report child flags`), help built as meow builds it (`help as a known flag`, `spawn cli
    // and show help screen`), `--help`/`--version` answered only alone (`help`/`version with custom
    // config`, `disabled autoVersion and autoHelp`), and the declaration checks meow makes first
    // (`choices must be of the same type`, `throws if flags option is null`, `throws if default
    // is null`), plus `-F` casing, an empty required string, and lazy `pkg`. Measured 61,276.
    // 61,700 on 2026-09-27 for the parser's flag shapes in linear time (`yargs/flag-shapes.js`,
    // 1,880 B, replacing five regexes one of which was cubic) and meow refusing `input: null`
    // as meow does. Measured 61,592.
    // 63,000 on 2026-09-28: both of the above together, #665's 61,592 plus meow's 1,345 — the two
    // landed in parallel, so the budget is #665's 61,700 plus this change's own 1,300 and no more.
    // Measured 62,937 locally; 63 B clear of the ~32 B CI reads heavier.
    // 63,500 the same day for **504 bytes**: help trimming as index scans instead of two regexes
    // CodeQL flags as polynomial on a run of newlines or tabs (#99, #100). Measured 63,441.
    budget: 63_500,
    denied: ["index.js", "execute.js", "help.js", "mcp.js", "schema.js", "completions.js", "plugin.js"],
  },
  "./contrast": {
    allow: ["roundel/contrast"],
    budget: 12_000,
    denied: ["index.js", "execute.js", "brand.js"],
  },
  "./brand": {
    allow: [],
    budget: 16_000,
    denied: [
      "index.js",
      "execute.js",
      "manifest.js",
      "testing.js",
      "testing-helpers.js",
    ],
  },
  // `allow: []` is the point: the compat front-ends *implement* the incumbents'
  // surfaces over our engine, they do not wrap the real packages, so they import
  // nothing either (J9). Real commander and yargs live only in compat-oracle, which
  // is private and never reaches a user.
  // Raised from 24,000 on 2026-09-07, deliberately and once: the front-end is commander 15
  // ported method for method (graded 1,327/1,331 by commander's own suite), and 24,000 was
  // a placeholder from before it existed. 128,000 is commander's own lib/ (126,365 B), so
  // the lock still proves the front-end is no heavier than the package it replaces.
  // `import 'burgee'` reaches none of it (entry `.` above).
  // The completion templates for four shells and Fig. Loaded by the engine and the
  // commander front-end only on `completion <shell>`, through a dynamic import, so a
  // program pays for them when it prints a script and never at startup (K6).
  // 18,550 on 2026-10-26 (D-20261026-typed-positionals-r4-weight): each shell offers a
  // positional its `choices` in its slot, counted by the script itself. Measured 15,234 -> 18,491.
  "./completions": {
    allow: [],
    budget: 18_550,
    denied: ["index.js", "execute.js", "testing.js", "testing-helpers.js"],
  },
  //
  // Unchanged on 2026-09-16, and that took work. The front-end reaches the manifest and
  // almost nothing else of the engine, so the plugin host landed on it too: 120,144 ->
  // 130,903, **over 128,000**, which would have broken the parity claim in the paragraph
  // above rather than merely spending a budget. 6,409 of that was `validate.js`, pulled in
  // whole for `checkDefinition` — one function of it — while the other four fifths are
  // run-time coercion the front-end never reaches. Splitting the definition-time checks into
  // `definition.js` (1,563 B) is what fixed it: 125,667 measured, and the claim holds.
  //
  // **2026-09-17: `bellpull/cross-spawn`, +1,097 B, and the parity claim above is not true.**
  //
  // The edge is deliberate. `inline-implementation-lock` carried this front-end's hand-rolled
  // spawn as a declared gap with the condition written into it — *"the engine lane adopts it
  // once bellpull grades against cross-spawn's suite"* — and bellpull grades 68 / 68. What the
  // bytes buy is the Windows branch: upstream sends **every** Windows spawn through `node`,
  // which is a workaround for `spawn` not searching `PATHEXT`, and it is simply wrong for a
  // subcommand that is a `.cmd`, a `.bat`, or a shebang that is not node. commander stays
  // 1360 / 1360, measured after the wiring, and `burgee` no longer imports `node:child_process`
  // anywhere — `ChildProcess` comes from bellpull, which re-exports it for this consumer.
  //
  // `spawn` must be read off the namespace at the call site and never captured into a local.
  // commander's own suite mocks `childProcess.spawn` in roughly 23 `executableSubcommand`
  // cases; a binding captured at import never re-syncs, and bellpull's `cross-spawn.ts` reads
  // `spawn` off its own default import for exactly that reason. A named import here undoes it
  // and takes the row from 1360 / 1360 to ungradeable — measured when bellpull was first wired.
  //
  // **704 of the first reading were my own prose.** The walk sums `dist/` bytes and `dist/`
  // keeps doc comments, so the paragraph explaining this change was charged to the budget it
  // was explaining: 128,790 with it, 128,086 without. The explanation lives here, in a test,
  // where it does not ship. Worth remembering before writing an essay in a shipped file.
  //
  // The budget moves to the measurement. The sentence it is checked against does not survive:
  // this entry reached **126,989 B before this change**, against commander's own `lib/` at
  // **125,654** — measured, not quoted. So "parity with commander's 126 KB lib/" was already
  // false by 1,335 B, and the round 128,000 was never a parity bar, only a round number above
  // the then-current reading. It is now 2,432 B over. Recorded rather than smoothed: a budget
  // whose comment claims a property it does not have is worse than no comment, because the
  // next reader spends against a bar that is not there.
  //
  // Unchanged again on 2026-09-17, and this time by 124 bytes. N6 costs the front-end
  // **+864** (127,012 -> 127,876) — `definition.js` +720, `plugin.js` +74, `mcp.js` +70,
  // and none of `execute.js`, which the front-end does not reach. Two things follow and
  // both are worth writing down. The front-end pays for a refusal it can never fire:
  // commander has no notion of effects, its graded suite declares none, and a façade
  // command therefore reaches the manifest without passing `defineCommand`'s door — so a
  // commander user's command is withheld in fact and cannot be made to say so, which is the
  // limit of this change and is recorded in `.sdlc/intents/burgee/spec.md`. And the
  // paragraph above is now the thing to watch: 128,000 is the budget, but commander's own
  // `lib/` is 126,365, and the measurement passed that on 2026-09-16 rather than today.
  // The ceiling says "no heavier than 128,000"; the claim says "no heavier than commander",
  // and those stopped being the same sentence. Not this lane's to reset.
  //
  // **Both landed together, and the combination measures 128,973** — bellpull's +1,097 and
  // N6's +864, less an overlap where both reach `definition.js`. Budget at 129,000. The two
  // paragraphs above disagree about commander's own `lib/` — 125,654 against 126,365 — because
  // they measured different installs of it; either way this entry passed it before today, and
  // the budget has not been a parity bar since.
  //
  // **F2, 2026-09-17: +795 B on the three entries that reach `dispatch`.** `--help --json`
  // printed the same prose as `--help`, so a caller who asked for a machine-readable answer
  // got one they had to parse — the failure the whole `--json` surface exists to avoid, on the
  // flag people type first. The document is `commandSchemaOf` scoped to one node, so the cost
  // is one helper and no second document shape. `./commander` and `./yargs` do not move: the
  // façades answer `--help` themselves.
  //
  // **E3, same day: +140 B on the same three.** `fix` beside `hint` in the failure envelope —
  // the exact flag a caller runs, against the prose a person reads. An agent can execute one
  // and has to interpret the other, and every *plugin* error in the family already carried it.
  //
  // **`facade-gets-more`, 2026-09-21: 129,000 -> 129,400, and this entry alone.** +350 B
  // (128,973 -> 129,323), attributed: the `--mcp` transport is held before the first tool
  // call rather than read at reply time (G3), an undeclared `--json` is recognised in
  // `parseOptions` instead of spliced out of the unknown list afterwards (G4), and a failure
  // under that flag is the envelope on stdout rather than prose on stderr (G5). `_takeJson`
  // and one closure are deleted to part-pay for it: `_declares` is now one method the
  // `--schema`, `--mcp` and `--json` surfaces share.
  //
  // What the 350 buys is the three rows in `.sdlc/intents/facade-gets-more/intent.md`. The
  // worst was G3: a commander program that **had** declared its effects listed its tool and
  // then never answered `tools/call` at all — no reply, exit 0, the client waiting forever —
  // because `invoke` replaces `_outputConfiguration` on every command and the transport read
  // the writer back out of it. A surface that is listed and cannot be called is worse than
  // one that is absent.
  //
  // **And the number to distrust while reading this one.** `scripts/strip-comments.mjs`
  // walks `readdirSync(dir)` and does not recurse, so `dist/commander/` is never stripped:
  // **14,312 B of this entry is doc comments**, measured by transpiling the five files with
  // `removeComments`. That is 41× the change above, in a directory whose sibling `dist/*.js`
  // files are stripped. Recorded and not fixed here — it would move several entries at once,
  // which is D-073's shape, and this lane owns none of `scripts/`.
  //
  // **`commander-front-end-diet` R1, 2026-10-12: `allow: []` again.** The spawn is commander's
  // own `node:child_process` on every path commander 15 takes, and `bellpull/cross-spawn` loads
  // through `import()` only for a Windows executable that is not node — the one case above that
  // upstream cannot run. The walk reports that edge as lazy, so the entry imports nothing, and
  // a bundler splits bellpull off the start-up path (61,272 -> 56,418 B on /docs/weight).
  //
  // **`commander-compat` X6, 2026-10-19: 129,400 -> 112,100, down 17,300, and the parity bar
  // holds again.** `scripts/strip-comments.mjs` recurses now, so `dist/commander/` loses the
  // 14,312 B of doc comments recorded above, and the diet took bellpull off the static walk.
  // Measured 112,024 on a clean build (`rm -rf dist`, then build) of main at `6b90ffe`, the
  // same reading D-20261018-commander-14-budget took. Plus the ~32 B CI reads heavier, rounded
  // up to the next 50 B: 112,100. That is 14,265 B under commander's own `lib/` (126,365) and
  // 15,900 under the 128,000 the spec states, so this entry is a parity bar again rather than
  // a round number above the reading (D-20261019-commander-walk-budget-ratchet).
  //
  // **2026-11-12: 112,100 -> 112,250 (D-20261112-upstream-issues-2026-11-12).** commander 15.1.0's
  // five changes to `lib/` (burgee#1494) are ported: the inspector-port bump reads `--inspect-wait`
  // and a bracketed IPv6 host, a help option keeps its group, a global source is taken only from a
  // command that set one. Measured 112,215, plus the ~32 B CI margin, rounded up to the next 50 B.
  "./commander": {
    allow: [],
    budget: 112_250,
    denied: ["testing.js", "testing-helpers.js", "dev.js"],
  },
  // `extra-typings-drop-in` R5: `@commander-js/extra-typings`' door. Its JavaScript is one
  // line, `export * from '../commander.js'`, as extra-typings' is `export * from 'commander'`;
  // what it adds is a declaration file, which no runtime walk counts. So the entry weighs what
  // `./commander` weighs plus that line. Set at the measurement, 115,356 B on 2026-10-12, with
  // the ~32 B CI has read heavier than a local build elsewhere in this table, and no more.
  // `allow: []` with `./commander` (commander-front-end-diet R1): bellpull is a lazy edge now.
  "./commander/extra-typings": {
    allow: [],
    budget: 115_400,
    denied: ["testing.js", "testing-helpers.js", "dev.js"],
  },
  // `previous-majors` R1, 2026-10-12: commander 14's door, which `burgee migrate` writes for a
  // program on 14. `./commander` plus one subclass carrying 14's excess-arguments message, 687 B
  // over `./commander`. Set at the measurement, 112,645 B after commander-front-end-diet R2, plus
  // the ~32 B CI reads heavier than a local build (as `./commander/extra-typings` records),
  // rounded up to the next 50 B (D-20261012-commander-14-budget). `./commander`'s budget does not
  // move: 15 bundles none of it.
  //
  // **2026-10-18: 112,700 -> 112,750 (D-20261018-commander-14-budget).** #1083 (aliases) and #1091
  // (an Argument's choices) grew the shared front-end 66 B in this walk (111,958 -> 112,024 for
  // `./commander`), so this entry read 112,711. Measured + the ~32 B CI margin = 112,743, rounded
  // up to the next 50 B. Nothing of v14's own grew: it is still 687 B over `./commander`.
  //
  // **2026-10-26: 112,750 -> 112,800 (D-20261026-typed-positionals-r4-weight).** `schema.js`
  // publishes an argument's JSON type and typed default: +134 B in this walk, 112,633 -> 112,767.
  //
  // **2026-11-12: 112,800 -> 112,950 (D-20261112-upstream-issues-2026-11-12).** The shared front-end
  // took commander 15.1.0's port (see `./commander`): measured 112,902, plus the ~32 B CI margin,
  // rounded up to the next 50 B. commander 14's own suite still grades the entry 1331 / 1331.
  "./commander/v14": {
    allow: [],
    budget: 112_950,
    denied: ["testing.js", "testing-helpers.js", "dev.js"],
  },
  // yargs 18 ported method for method, with its whole dependency tree — yargs-parser 22,
  // cliui 9 (wrap-ansi), y18n 5, escalade, get-caller-file — because burgee depends on
  // nothing outside the family (J9).
  //
  // `allow: ["linegauge"]` since 2026-10-10 (D-20261010-yargs-entry-allows-linegauge, the
  // owner's call): `dist/yargs.js` -> `yargs/shim.js` -> `yargs/cliui.js` -> `linegauge` is
  // a static chain in the built artifact, and it read `allow: []` only because the walk
  // matched `from '…'` and `src/yargs/*.ts` is double-quoted. The walk reads the syntax
  // tree now. Bytes were unchanged by the fix: 220,888 over 23 files either way.
  //
  // `linegauge` is the exception the layering asks for, and it arrived as a bug fix rather
  // than tidying. cliui's port carried its own `stringWidth` and `stripAnsi`, and the strip
  // was wrong: the ITU T.416 sub-parameter form `ESC[38:2::255:0:0m` — what chalk emits for
  // truecolor — left `:2::255:0:0m` in the string and measured 13 columns as 25, so every
  // help screen wrapped against a width that was not the width. linegauge owns measuring
  // text and already fixed it. Two copies of a width function is two answers to how wide
  // the terminal thinks a string is.
  //
  // The parity claim below is unaffected in the direction that matters: the walk stops at a
  // bare import, so linegauge's bytes leave this measurement, and the front-end can only
  // read as *lighter* than the package it replaces, never heavier. 256,000 is what `npm install yargs` puts on disk for the same
  // surface (yargs lib/ 158 K + yargs-parser 52 K + the rest), so the lock proves the
  // front-end is no heavier than the package it replaces. `import 'burgee'` reaches none
  // of it. The 29 locales are JSON read at runtime, not imports, so they are not walked.
  // 214,800 from 256,000 on 2026-09-22, with `--mcp` made lazy here: a ceiling 41 KB above the
  // measurement is not a ratchet. `mcp.js` was a static import in `yargs/factory.ts` while the
  // note above `#surfaces` said it loaded lazily — the branch already returns a promise, so it
  // always could have. Measured 214,722 on disk, and the entry point went 107,665 -> 105,240
  // bundled.
  //
  // 214,900 on 2026-09-22 for **68 bytes**: the `.catch` that fires `onError`. Both façades ran
  // `preRun → handler → postRun` as a `.then` chain, so a handler that threw skipped `postRun`
  // *and* never reached `onError` — a plugin that opened a span or took a lock in `preRun` had
  // nowhere to close it, on every command that fails. `onError` was also never fired by either
  // façade at all, so a plugin declaring it was silently dead on the two front ends this
  // package exists for. `plugin-lifecycle.test.ts` holds it.
  //
  // 215,200 on 2026-09-22 for D1, the definition-time refusal of a deprecation that names no replacement: `checkDeprecated` in `definition.js`, which `plugin.js` imports, so every entry that reaches the manifest pays it — the façades included, though they never call it with `true`. Measured 215,183.
  //
  // 215,250 on 2026-09-23: `export { Yargs as 'module.exports' }`, which yargs' own entry has, so `require('burgee/yargs')` hands a CommonJS caller the factory rather than a namespace. Measured 215,221.
  //
  // 217,100 on 2026-09-23 for D-140, **+1,781 bytes** (215,221 -> 217,002): a handler that
  // failed under `--json` on a yargs program escaped `parseAsync()` as an uncaught exception when
  // it threw synchronously or threw a non-Error, a thrown string was filed as `usage` (exit 2),
  // an async rejection wrote its envelope twice under `--mcp`, and an `AuthError` left with 1
  // where E6 promises 5. The bytes are `facade-failure.js` (the one classification both façades
  // share), the `--json` catch on the unseamed path, the one-envelope latch, and 65 B of
  // `host.exitCode`'s setter in `runtime.js`. `json-failure.test.ts` holds each case.
  "./yargs": {
    allow: ["linegauge", "linegauge/v8"],
    // 215,300 on 2026-09-23 for N14, through the engine and the schema. Measured 215,252.
    // 215,250 on 2026-09-23: `export { Yargs as 'module.exports' }`, which yargs' own entry has, so `require('burgee/yargs')` hands a CommonJS caller the factory rather than a namespace. Measured 215,221.
    // 215,500 on 2026-09-23 for D-122, through the engine and the manifest. Measured 215,422.
    // 215,350 with D-122 on top of N14 and E7, after merging main. Measured 215,309.
    // 215,500 with F1 on top of D-122, N14 and E7, after merging main — the exit-code table, through the schema. Measured 215,406.
    // 217,200 on 2026-09-23: D-140 and #521 on top of main (72a810352e). Measured 217,187.
    // 218,000 on 2026-09-24 for J3/J4: `.burgee({ floor: true })` — a usage failure exits
    // through E1 and a failing handler is reported once, before yargs' help screen — and
    // `--schema` naming what the program shadows. Measured 217,901.
    // 219,150 on 2026-09-27 for CodeQL #17–#27: parse-command and apply-extends in linear
    // time instead of three quadratic regexes, `pkgConf` reading own keys only, and zsh
    // completions escaping `\`. Measured 219,066.
    // 220,900 on 2026-09-27: `unknown-options-as-args` classifies an argument in linear time
    // (`yargs/flag-shapes.js`, 1,880 B, for five regexes one of which was cubic), and an async
    // builder's rejection under `showHelp()` reaches `fail` instead of going unhandled.
    // Measured 220,848.
    // 221,700 on 2026-10-19 for `facade-projection-fidelity` R4 (D-20261019-yargs-facade-relations-bytes):
    // `.conflicts()`, `.implies()` and `.example()` reach `--schema` and `--mcp` as `exclusive`,
    // `dependsOn` and `examples`. Main at `6b90ffe` measured 220,765 and this reads 221,617 (+852),
    // on a clean build. Plus the ~32 B CI reads heavier, rounded up to the next 50.
    // 221,800 on 2026-10-27 for A-20261027-yargs-parsesync-surfaces-throw
    // (D-20261027-yargs-parsesync-surface-bytes): `completion <shell>` and `--mcp` answer a
    // `parseSync()` program instead of throwing. Main at `c5e86d3044` measured 221,699 and this
    // reads 221,755 (+56), on a clean build; plus the ~32 B, rounded up to the next 50.
    // 222,300 on 2026-10-28 for A-20261027-yargs-parsesync-mcp-ended-by-exit
    // (D-20261028-yargs-parsesync-mcp-serves-synchronously): under `parseSync()`, `--mcp` serves to
    // the end of its input before `parseSync()` returns, and a tool call runs as a `parseSync()`.
    // Main at `b62cf2a105` measured 221,755 and this reads 222,248 (+493), on a clean build; plus
    // the ~32 B, rounded up to the next 50. `mcp.js` itself stays off this walk, required lazily.
    // 222,750 on 2026-10-29 for A-20261028-yargs-parse-callback-surfaces
    // (D-20261029-yargs-parse-callback-not-intercepted): a parse with a callback intercepts no
    // reserved name, and `--json` on a command with no handler is the program's. Main at
    // `f801cf48e7` measured 222,248 and this reads 222,685 (+437), on a clean build; plus the ~32 B,
    // rounded up to the next 50.
    // 223,500 on 2026-10-29 for A-20261028-yargs-locale-read-at-runtime
    // (D-20261029-yargs-english-embedded-bytes): English and the list of shipped locales are in
    // the module graph (`yargs/y18n-locales.js`), so no locale file is read to speak English and
    // no locale read can fail a run. Main at `8650d04352` measured 222,685 and this reads 223,425
    // (+740), on a clean build; plus the ~32 B, rounded up to the next 50.
    // 223,550 on 2026-11-01 (D-20261101-yargs-parse-command-linear-bytes): parse-command's bracket
    // map is a typed array and its bracket strip splits instead of building a rope, so a long run
    // of dots costs linear time. Main at `4204fb307f` measured 223,425 and this reads 223,480 (+55),
    // on a clean build; plus the ~32 B, rounded up to the next 50.
    // 223,750 on 2026-11-13 (D-20261113-yargs-argsert-usage-cache-bytes): `argsert` parses each usage string once,
    // not on every builder call. Main at `8886ca5e0d` measured 223,511 and this reads 223,691
    // (+180), on a clean build; plus the ~32 B, rounded up to the next 50.
    // 223,800 on 2026-12-14: `run()` refuses a command with `commands` and names `defineProgram`, and a
    // kebab option key's error names the camelCase key to keep. Reads 223,755 (+64).
    // 224,000 on 2026-12-28 (D-20261228-python-burgee-in-this-repository) for the failures the shared contract fixed: plain words for an option without its value, long timeouts, `onError` hooks. Measured 223,947; CI reads about 32 B more.
    budget: 224_000,
    // 217,100 with D-140 on top of D-122, N14 and E7, after merging #521. Measured 217,090.
    // 217,150 with A29's CommonJS export on top. Measured 217,123.
    denied: ["testing.js", "testing-helpers.js", "dev.js"],
  },
  // `previous-majors` R3, 2026-10-19 (D-20261019-yargs-17-budget): yargs 17's `import` door, which
  // `burgee migrate` writes for a program on 17. `./yargs` plus `yargs/v17-factory.js` (17's string
  // table and `commandDir()` walk) and the entry itself, 3,042 B over `./yargs` in this walk: 224,695
  // measured, plus the ~32 B CI reads heavier, rounded up to the next 50 B. Its `require()` door,
  // `yargs/v17.cjs`, is not on this walk, which follows `import`. `./yargs` gained 36 B for the
  // seam the factory plugs into (`shim.CommandInstance`) and its budget does not move.
  // 224,850 on 2026-10-27 with `./yargs`' +56 B for parseSync() surfaces: 224,741 -> 224,797.
  // 225,350 on 2026-10-28 with `./yargs`' +493 B for `--mcp` under parseSync(): 224,797 -> 225,290.
  // 225,800 on 2026-10-29 with `./yargs`' +437 B for the callback form and `--json` on no handler: 225,290 -> 225,727.
  // 226,500 on 2026-10-29 with `./yargs`' +740 B for embedded English: 225,727 -> 226,467.
  // 226,600 on 2026-11-01 with `./yargs`' +55 B for linear parse-command: 226,467 -> 226,522.
  // 226,800 on 2026-11-13 with `./yargs`' +180 B for `argsert` parsing once: 226,553 -> 226,733.
  // 227,050 on 2026-12-28 (D-20261228-python-burgee-in-this-repository) for the failures the shared contract fixed: plain words for an option without its value, long timeouts, `onError` hooks. Measured 226,989; CI reads about 32 B more.
  "./yargs/v17": { allow: ["linegauge", "linegauge/v8"], budget: 227_050, denied: ["testing.js", "testing-helpers.js", "dev.js"] },
  // 17's `yargs/yargs`: `./yargs/v17` and one function carrying three statics. 224,919 measured.
  // 225,100 on 2026-10-27 with `./yargs`' +56 B for parseSync() surfaces: 224,965 -> 225,021.
  // 225,550 on 2026-10-28 with `./yargs`' +493 B for `--mcp` under parseSync(): 225,021 -> 225,514.
  // 226,000 on 2026-10-29 with `./yargs`' +437 B for the callback form and `--json` on no handler: 225,514 -> 225,951.
  // 226,750 on 2026-10-29 with `./yargs`' +740 B for embedded English: 225,951 -> 226,691.
  // 226,800 on 2026-11-01 with `./yargs`' +55 B for linear parse-command: 226,691 -> 226,746.
  // 227,000 on 2026-11-13 with `./yargs`' +180 B for `argsert` parsing once: 226,777 -> 226,957.
  // 227,050 on 2026-12-14 with `./yargs`' +64 B for `run()` refusing subcommands: reads 227,021.
  // 227,250 on 2026-12-28 (D-20261228-python-burgee-in-this-repository) for the failures the shared contract fixed: plain words for an option without its value, long timeouts, `onError` hooks. Measured 227,213; CI reads about 32 B more.
  "./yargs/v17/yargs": { allow: ["linegauge", "linegauge/v8"], budget: 227_250, denied: ["testing.js", "testing-helpers.js", "dev.js"] },
  "./yargs/helpers": {
    allow: [],
    budget: 64_000,
    denied: ["testing.js", "testing-helpers.js", "yargs-factory.js"],
  },
  // yargs-parser alone, for a program that imported it directly; never the factory.
  //
  // 41,900 on 2026-09-15 for the runtime seam (PLAN 4.3, Y9). This is the only entry the
  // seam pushed over, and the arithmetic is the whole story: `yargs-parser.js` is 39,801 and
  // `runtime.js` is 2,020, so the walk reads 41,821 against a 40,000 that had **221 bytes**
  // spare before anything moved. What the 1,972 bought is that this file no longer names
  // `process`: it built its default mixin from `process.env` captured at import and
  // `process.cwd` passed by reference, and yargs' suite replaces the env object per test, so
  // the captured one was a stale read waiting for a test to expose it. The parser entry pays
  // for a seam it uses two members of, which is the honest cost of one file per package
  // rather than one per caller. Ceiling is the next hundred above the measurement, as above.
  // 41,900 → 42,000 under A29: `export { yargsParser as 'module.exports' }`, so a CommonJS
  // `require('burgee/yargs/parser')` gets the function, as `require('yargs-parser')` does.
  // Measured 41,914.
  //
  // 42,000 on 2026-09-23 for 65 bytes of the same seam: `host.exitCode` gained a setter (D-140),
  // so a façade can leave a failed `--json` run with its E1 code without calling `exit()` over
  // an undrained stdout. Measured 41,946; this entry never sets it, and pays for the file.
  //
  // 43,700 on 2026-09-27 for `yargs/flag-shapes.js` (1,880 B): the five flag regexes
  // `isUnknownOption` runs on every `-`-prefixed argument under `unknown-options-as-args`, as
  // linear scans. One of them was cubic — a 4,000-character argument took ten seconds.
  // Measured 43,613.
  "./yargs/parser": {
    allow: [],
    budget: 43_700,
    denied: [
      "testing.js",
      "testing-helpers.js",
      "yargs-factory.js",
      "yargs-shim.js",
    ],
  },
};

/**
 * Static imports are what an entry costs at startup. A dynamic `import('./x.js')` is paid
 * only on the path that runs it (K6), so it is reported as `lazy` and not counted — an
 * entry may defer a rarely used surface without carrying it for every run.
 *
 * Read from the syntax tree, not the text. The pattern this replaced matched only
 * `from '…'`, and tsc keeps the source's quote style, so `src/yargs/*.ts` — written with
 * double quotes — had its `linegauge` import and every relative import unread: the lock
 * passed while measuring less than ships.
 */
function scan(source: string): { specs: string[]; lazy: string[] } {
  const specs: string[] = [];
  const lazy: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      specs.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      if (arg !== undefined && ts.isStringLiteralLike(arg)) lazy.push(arg.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("entry.js", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS));
  return { specs, lazy };
}

function walk(entry: string): {
  reached: string[];
  external: string[];
  bytes: number;
  lazy: string[];
} {
  const files = new Set<string>();
  const external = new Set<string>();
  const lazy = new Set<string>();
  const queue = [entry];
  let bytes = 0;

  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined || files.has(file)) continue;
    files.add(file);
    bytes += statSync(file).size;
    const found = scan(readFileSync(file, "utf8"));
    for (const spec of found.lazy) lazy.add(spec);
    for (const spec of found.specs) {
      if (spec.startsWith(".")) queue.push(resolve(dirname(file), spec));
      else if (spec !== "" && !spec.startsWith("node:")) external.add(spec);
    }
  }
  return {
    // `/` on every platform: a denied bare specifier covers its subpaths by `${denied}/`, so a
    // Windows `commander\help.js` would slip past `commander` and the lock would pass blind.
    reached: [...files].map((f) => relative(dist, f).split(sep).join("/")),
    external: [...external],
    bytes,
    lazy: [...lazy],
  };
}

/**
 * A `.js` entry names one dist file exactly. A bare specifier names a package, so it also
 * covers every subpath of it: `roundel` denies `roundel/tokens` too, which a later `allow`
 * entry could otherwise admit through the side door.
 */
function isDenied(name: string, denied: string): boolean {
  if (denied.endsWith(".js")) return name === denied;
  return name === denied || name.startsWith(`${denied}/`);
}

function entryFile(subpath: string): string {
  const conditions = manifest.exports[subpath];
  if (conditions === undefined)
    throw new Error(`no exports entry for ${subpath}`);
  return resolve(pkgRoot, conditions.import);
}

describe.each(Object.keys(RULES))("entry %s", (subpath) => {
  const rule = RULES[subpath] as EntryRule;
  const graph = walk(entryFile(subpath));

  it("imports only what its rule allows", () => {
    expect(graph.external.sort()).toEqual([...rule.allow].sort());
  });

  it("reaches nothing on its denied list", () => {
    // A denied name may be a dist file (the harness) or a bare specifier (the output stack).
    const everything = [...graph.reached, ...graph.external];
    for (const denied of rule.denied)
      expect(everything.filter((name) => isDenied(name, denied))).toEqual([]);
  });

  it("stays inside its byte budget", () => {
    expect(graph.bytes).toBeLessThanOrEqual(rule.budget);
  });
});

describe("the denied list", () => {
  it("denies a subpath of a bare specifier for entry `.`, and a dist file only exactly", () => {
    const rule = RULES["."] as EntryRule;
    const roundel = rule.denied.find((d) => d === "roundel") ?? "";
    expect(isDenied("roundel/tokens", roundel)).toBe(true);
    expect(isDenied("roundel", roundel)).toBe(true);
    expect(isDenied("roundelle", roundel)).toBe(false);
    expect(isDenied("testing-helpers.js", "testing.js")).toBe(false);
  });

  it("denies entry `.` every file the commander front-end is made of (commander-compat X5)", () => {
    const denied = (RULES["."] as EntryRule).denied;
    const own = walk(entryFile("./commander")).reached.filter((name) => name === "commander.js" || name.startsWith("commander/"));
    expect(own.length, "the ./commander walk reached none of its own files, so this proves nothing").toBeGreaterThan(1);
    expect(own.filter((name) => !denied.some((d) => isDenied(name, d)))).toEqual([]);
  });
});

/**
 * Exports that are data rather than code: the plugin schema a plugin author reads. No import
 * graph and no budget — the file *is* the payload — so a byte rule would measure nothing.
 * Listed rather than pattern-matched so that adding one is still a decision somebody made.
 */
// Data, not code: a file a reader validates against, which no import reaches and no budget can weigh.
// `program-schema.json` is the shape of `--schema` (F1, D-123); `locale-pack-schema.json` is the
// shape of a locale pack (`localised-human-surfaces` R4).
// `./package.json` is the manifest itself, exported so a tool can `require()` it.
const DATA_EXPORTS = ["./package.json", "./schema.json", "./program-schema.json", "./locale-pack-schema.json"];

describe("the lock grows with the package", () => {
  it("every published entry point declares a weight rule", () => {
    // Adding `burgee/commander` without a budget here fails, which is the point:
    // a new surface cannot ship until someone has said what it may weigh.
    const code = Object.keys(manifest.exports).filter(
      (e) => !DATA_EXPORTS.includes(e),
    );
    expect(code.sort()).toEqual(Object.keys(RULES).sort());
  });
});

describe("the walker", () => {
  it("reads either quote style and no string, so neither can hide or invent an import", () => {
    expect(scan(`import { a } from "x"; export * from './y.js'; const s = "came from", k = 'z'; await import("./z.js");`)).toEqual({
      specs: ["x", "./y.js"],
      lazy: ["./z.js"],
    });
  });
});
