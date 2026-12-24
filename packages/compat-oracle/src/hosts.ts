/**
 * The hosts we claim compatibility with, as data.
 *
 * Adding a competitor is an entry here plus a vendored suite — not new code. The
 * ordering is by *chosen* usage, not by download count: cac and citty are large
 * numbers because vite, vitest and nitro bundle them, so a façade for either
 * converts almost nobody. See `.sdlc/research/competitor-landscape.md` §8.
 */
/**
 * A public specifier the tests use to reach the library. Imports of the host's *internal*
 * modules (`../lib/command.js`, `../build/lib/yerror.js`) are not listed here: the vendor
 * step discovers them and the runner shims them — from the installed host's own file for
 * the control, from the target's main entry for a target — so no file is ever excluded.
 */
export interface HostImport {
  /** As the tests write it: relative to the test dir (`../index.mjs`) or bare (`yargs-parser`). */
  upstream: string;
  subpath: string;
  reexportDefault: boolean;
  /**
   * What the control run re-exports, when it is not `<host><subpath>`: yargs' parser is a
   * separate package, `yargs-parser`, and a program migrating from it imports the same
   * object from `burgee/yargs/parser`.
   */
  control?: string;
  /**
   * Rewrite a **bare** specifier only where a module is named — `from 'x'`, `import('x')`,
   * `require('x')` — as a dots-only one always is, rather than every quoted occurrence.
   *
   * A bare name that is also an ordinary string in the suite needs it. execa's
   * `graceful-*.js` fixtures `import … from 'execa'` (a self-reference upstream, the installed
   * incumbent here), and `test/verbose/info.js` sets `env: {NODE_DEBUG: 'execa'}` and asserts
   * what that value does. The literal replace reached both, set `NODE_DEBUG` to a shim path,
   * and failed three of its fifteen cases against execa itself (measured 2026-09-27).
   */
  namedOnly?: boolean;
  /**
   * The **named** export that stands as the module's default, on both runs.
   *
   * `@inquirer/prompts` is ten prompts in ten packages, and each package's suite imports its
   * prompt as a default: `import select from '../src/index.ts'`. The package a program
   * installs is `@inquirer/prompts`, which re-exports the same function as `select`, and the
   * drop-in is that package's: `caique/inquirer` exports `select`, never a default. So the
   * shim for the select suite is `export * from '<module>'` plus
   * `export { select as default } from '<module>'`, where `<module>` is `@inquirer/prompts`
   * on the control and `caique/inquirer` on a target run. What is graded is exactly the pair
   * a program migrates: the same named import, from one module or the other.
   */
  defaultExport?: string;
  /**
   * What a **target** run re-exports for this import, when it is not `<target><subpath>`.
   *
   * A previous major's row grades the major's own entry — `burgee/yargs/v17` — and that entry
   * has no `/parser` beside it: a program on yargs 17 that imports `yargs-parser` is migrated to
   * `burgee/yargs/parser`, the same module a program on 18 gets, so that is what is graded.
   */
  target?: string;
  /**
   * The named exports, for a suite that **re-imports** the module with a query string to
   * evaluate it again, on both runs.
   *
   * supports-color 11's `test.js` sets `process.env`, `process.argv` and `process.platform`,
   * then `import(\`./index.js?${randomInt(…)}\`)`, because the module decides its answer at
   * import. Rewritten, that busts the *shim*, and a shim of `export * from 'supports-color'`
   * hands back the incumbent it already evaluated: the control would grade the first case's
   * environment fifty-five times. With this set the shim imports the module by URL with its
   * own query appended, so each fresh shim is a fresh module beneath it, as the suite meant.
   * A dynamic import cannot be `export *`'d, so the names are written out; `default` is the
   * `reexportDefault` flag's, as everywhere else.
   */
  fresh?: string[];
}

/** One file a suite reaches by path; see {@link Host.entries}. */
export interface HostEntry {
  /** Where the suite looks for it, relative to the vendored root: `dist/index.cjs`. */
  at: string;
  /** The incumbent's own file it stands for on a control run, relative to the installed package. */
  control: string;
  /** What it loads on a target run, as a subpath of the target: `/dotenv`. */
  target: string;
  /**
   * Names written out as `module.exports.<name> = …` assignments. Node finds a CommonJS
   * module's named exports by reading its source, so `import { config } from 'dotenv'` fails
   * to link against a file whose only line is `module.exports = loaded`. Upstream's
   * `index.js` keeps the same explicit assignments for the same reason.
   */
  names?: string[];
  /**
   * A target subpath whose `run(argv)` is called when this file is the main module: the
   * `if (require.main === module) run(process.argv.slice(2))` at the foot of upstream's
   * `index.js`, pointed at the target's CLI.
   */
  runs?: string;
}

/**
 * A directory under `testDir` whose files match the host's `testGlob` and are nonetheless
 * **not** graded. Declaring one is the only way a copied directory stays out of the walk,
 * and it costs a written reason: `test/issues/` sat vendored, committed and ungraded for a
 * release because nothing had to say so out loud.
 */
export interface UngradedDir {
  /** Path under `testDir`, posix, as the walk sees it. */
  dir: string;
  /** Why it is copied and not graded. A lock refuses an empty one. */
  why: string;
}

/**
 * A case the gate must not count, named. `match` is a substring of the runner's own case
 * name — file, suite and title, as the flat TAP prints it — so an exclusion says exactly
 * which cases it removes and a reader can grep for them in the raw TAP.
 *
 * The oracle refuses an exclusion that matches nothing, and refuses one on a runner whose
 * TAP has no per-case names: an exclusion that quietly stops applying, or quietly never
 * applied, is how a compat claim becomes a lie (`compat-oracle/intent.md`).
 */
export interface Exclusion {
  match: string;
  why: string;
  /**
   * Match the case *title* exactly rather than any line containing `match`. `terminal-link`
   * has a case titled `stderr` and three more whose titles contain the word (A27).
   */
  exact?: boolean;
  /**
   * Where the suite registers the excluded case, when it guards it with the platform or the
   * CPU. Elsewhere the case is never handed to the runner, so the exclusion legitimately
   * matches nothing there and is not applied ({@link exclusionsHere}); where the guard holds,
   * the control must still find it. Omitted means everywhere.
   */
  registers?: PlatformGuard;
}

/**
 * Failures the control run is allowed against the host's own package, with the reason. The
 * control exists to prove the gate (criterion 3), so anything above this number is red —
 * a known-good implementation scoring 93.8% must not pass silently.
 */
export interface ControlAllowance {
  count: number;
  why: string;
}

/**
 * Cases the suite registers on some platforms and **does not register at all** on others,
 * because the suite itself guards them with the platform.
 *
 * This is not a skip. A skipped case registers, prints `# SKIP`, and `controlShortfall`
 * already accounts for it — that accommodation exists because commander and yargs each skip
 * one OS-specific test on Linux. A case inside `if (process.platform === 'linux') { … }` is
 * never handed to the runner, so it prints nothing, and the only visible effect is that the
 * suite is smaller. There is nothing for an inference to read.
 *
 * Which is exactly how it reached a published page. `cosmiconfig`'s suite is **241 cases on
 * darwin and 243 on ubuntu**, and until this field the reference was whichever machine last
 * recorded it: `compat:page --check` on PR #338 read a row committed from darwin as
 * `186 / 241, 77.2%` and measured the same row on ubuntu at `76.5%`, because `rate()`
 * divides by `max(reference, registered)` and ubuntu registered 243. Same target, same
 * commit, two published rates.
 *
 * The fix is to record the **full** set as the reference and declare what the other
 * platforms lack, rather than to subtract the cases or to let the smaller machine set the
 * number. Both halves matter: the denominator is then 243 everywhere, and the cases a
 * platform does have are still all counted, so nothing is quietly excused. The declaration
 * narrows and never widens — it is spent only on the platforms outside `only`, and only up
 * to `count`.
 */
export type ConditionalCases = ConditionalCount & PlatformGuard;

/**
 * Where a suite registers a case it guards with the platform or the CPU — the condition
 * written the way the suite writes it. Shared by {@link ConditionalCases}, which counts what
 * the other platforms lack, and by {@link Exclusion.registers}, which says where an excluded
 * case exists to be found.
 */
export type PlatformGuard = (
  | {
      /**
       * The platforms that register them, for a suite written `if (process.platform === 'x')`.
       * Exactly one of `only` and `notOn` is given — the type holds that, not a reader — and
       * which one is not a style choice: each mirrors how the guard is actually spelled, so
       * the declaration can be checked against the line it describes instead of being a list
       * somebody derived.
       */
      only: NodeJS.Platform[];
      notOn?: never;
    }
  | {
      /** The platforms that do not, for a suite written `if (process.platform !== 'x')`. */
      notOn: NodeJS.Platform[];
      only?: never;
    }
) & {
  /**
   * The CPU architectures that register them, for a guard spelled `arch() === 'x'` inside the
   * platform one — execa 10.1.0's `write to fast-exit subprocess` is under `!isWindows` and then
   * `arch() === 'x64'`, so the ratchet's ubuntu runner has it and an arm64 Mac does not. It only
   * narrows: a platform the clause above leaves out stays out. Omitted means every architecture.
   */
  arch?: NodeJS.Architecture[];
};

/** Does this platform and CPU register what `guard` guards? */
export function registersOn(guard: PlatformGuard, platform: NodeJS.Platform, cpu: NodeJS.Architecture): boolean {
  const onPlatform = guard.only === undefined ? !guard.notOn.includes(platform) : guard.only.includes(platform);
  return onPlatform && (guard.arch === undefined || guard.arch.includes(cpu));
}

/**
 * The exclusions that apply on this machine: every one, less those whose case the suite never
 * registers here ({@link Exclusion.registers}). Dropping one where its case cannot exist
 * changes no count — there is nothing for it to subtract — and is what keeps the control's
 * "an exclusion must match something" from going red on a machine doing what the suite says.
 */
export const exclusionsHere = (excludes: Exclusion[], platform: NodeJS.Platform = process.platform, cpu: NodeJS.Architecture = process.arch): Exclusion[] =>
  excludes.filter((e) => e.registers === undefined || registersOn(e.registers, platform, cpu));

interface ConditionalCount {
  /** How many cases the platforms that lack them do not register. Exact, not a ceiling. */
  count: number;
  /**
   * How many of them the target passes on the platforms that run them. The ratchet credits
   * exactly this many on a platform that lacks them, so a machine cannot regress cases it
   * never registered — and, because it is declared rather than assumed, cannot hide a real
   * loss behind them either. Omitted means none: cosmiconfig's two XDG cases fail where
   * they run, and crediting them on darwin would let darwin lose two others unseen.
   */
  passing?: number;
  /** Which cases, and the line of the suite that guards them. A lock refuses an empty one. */
  why: string;
}

export interface Host {
  /**
   * The host's key here: its vendor directory, its baseline fragment, and the word a
   * reader types on the command line. Usually the npm package's own name — but a scoped
   * package cannot be either of the first two, because `@clack/prompts` names a directory
   * two deep and a baseline file with a slash in it. Those hosts carry a flat key and
   * declare `npmName`.
   */
  name: string;
  /**
   * The package on npm, when it is not `name`: `@clack/prompts`, `@inquirer/core`. It is
   * what the release lookup asks about and what the control resolves, so a host whose key
   * is flattened still grades against the real thing rather than against whatever
   * unrelated package happens to own the flat name.
   */
  npmName?: string;
  /** Where its suite comes from, recorded so the vendor step is reproducible. */
  repo: string;
  /** Directory inside the repo holding the tests. */
  testDir: string;
  /**
   * The sub-package's own directory inside a monorepo, relative to the repo root — the
   * directory the suite's relative paths are written against. Empty for a host whose repo
   * *is* the package, which is every host here until clack and inquirer.
   *
   * It exists because a monorepo breaks one specific thing: the generated internal shims.
   * They are written at the exact path the test reaches for, and a test in
   * `packages/prompts/test/` writing `../src/common.js` means
   * `packages/prompts/src/common.js`, not `src/common.js` at the vendored root. Anchoring
   * them at the root writes a file nothing imports and leaves the real specifier
   * unresolved, which reads as a compatibility failure and is a path bug.
   */
  packageDir?: string;
  /**
   * Glob of test files within it, matched against the file name with `path.matchesGlob`.
   * Both the vendor step and the runner apply it: ora's suite lives at the repo root
   * beside `index.js`, so "every `.js` in the test dir" would vendor the host's own
   * implementation and then run it as a test.
   */
  testGlob: string;
  /**
   * The graded files, by path under `testDir`, for a host whose suite is spread over several
   * packages of one monorepo — and then they are the **only** files the vendor step copies.
   *
   * Every other host's suite is one directory, copied whole with its fixtures. `@inquirer/prompts`'
   * is ten: `packages/input/input.test.ts` sits beside `packages/input/src/`, and
   * `packages/select/test/` holds two files. A `testDir` of `packages` copied whole would vendor
   * every prompt's implementation and every other package's tests (`i18n`, `demo`, `core`)
   * into this repository, and a glob cannot say "these ten and nothing else" across sibling
   * directories. So the list is written out, and discovery, the vendor step and the
   * fingerprint all read it, which keeps the three in agreement the way `discover.ts` exists
   * to. A file listed here that the release does not ship fails the vendor run.
   */
  suiteFiles?: string[];
  /**
   * The directory holding the host's own modules — the ones a test may reach into but we
   * never promise. `lib` unless a host files them elsewhere; cli-table3 uses `src`.
   */
  internalDir?: string;
  /**
   * Where the **published** package carries the modules the suite imports from
   * `internalDir`, when the tarball ships them compiled under another directory.
   *
   * ink's tests import `../src/write-synchronized.js` and `../src/parse-keypress.js`, and
   * ink publishes `build/` and nothing else (`files: ["build"]`), so the file the suite names
   * is not in the installed package and the control fell back to the package by name — whose
   * main entry exports neither `bsu` nor `parseKeypress`. `render.tsx` and
   * `kitty-keyboard.tsx` then died at link time against ink itself (measured 2026-10-05). With
   * this set, the control's internal path is the compiled file of the same name, and it is
   * **linked** rather than re-exported, because an ESM `export *` drops `default` and
   * `parseKeypress` is one. A target run never consults it.
   */
  publishedInternalDir?: string;
  /**
   * The extension the published package gives those compiled modules, when it is not the
   * `.js` the suite writes. Read only beside {@link publishedInternalDir}.
   *
   * openapi-typescript's tests import `../../src/transform/components-object.js` for its
   * **default** export, and the tarball carries that module as
   * `dist/transform/components-object.mjs` (unbuild writes `.mjs` and `.cjs`, and the package's
   * exports map sends `./*.js` to `./*.mjs`). Without this the control found no file of that
   * name, fell back to the package's main entry, and an `export *` of it has no default: 152
   * of the 203 informational cases failed against openapi-typescript itself at link time
   * (measured 2026-11-13). With it the path is linked to the compiled file, as ink's is.
   */
  publishedInternalExtension?: string;
  /**
   * For a **target** run only, the export the target publishes under each internal path.
   *
   * The default shim re-exports the target's whole main entry at every internal path, which
   * is right when a test wants a namespace — `require('../src/utils')` and its sixty-odd
   * free functions — and wrong when a test wants one class. cli-table3's
   * `table-layout-test.js` does `require('../src/cell')` and then `new Cell(opts)` and
   * `expect(cell).toBeInstanceOf(Cell)`; handed the namespace it constructed a `Table` and
   * compared against one, and thirteen cases died on an artifact of the shim rather than on
   * anything either implementation does.
   *
   * Keys are the same relative paths the walk collects (`src/cell`, extension-less, as the
   * suite writes them). A path with no entry keeps the namespace. A **control** run never
   * consults this: its shim points at the host's own file, which already exports whatever
   * the suite expects — picking a name off it would break the reference.
   */
  internalExports?: Record<string, string>;
  /**
   * Files the suite reaches by **path**, not by import, written per run at that path.
   *
   * dotenv 18 builds its package with esbuild and its suite tests the build: it spawns
   * `node dist/index.cjs run …`, preloads `dist/config.cjs`, and its root `config.js` (the
   * `-r ./config.js` mode) requires `./lib/main`. No specifier names these files, so neither
   * the rewrite nor the internal-import walk can find them, and without them 38 cases fail
   * against dotenv itself. A control run links each path to the installed incumbent's own
   * file, so `require.main === module` holds in the incumbent exactly as it does upstream. A
   * target run writes a CommonJS module that loads `<target><entry.target>`.
   */
  entries?: HostEntry[];
  /**
   * An `exports` map for the vendored root, which then also takes the incumbent's own name.
   *
   * `rootPackage` gives every other host a name of its own so that Node's self-reference rule
   * cannot resolve the incumbent's name to a file that is not here. dotenv 18's suite needs
   * the opposite: its spawned programs write `require('dotenv')`, `import 'dotenv/config'`
   * and `-r dotenv/config` from the repo root, where upstream answers them by self-reference.
   * Under the vendored name they reached `node_modules/dotenv` — the incumbent — on the target
   * run too, which grades dotenv against itself. Every path in this map is an
   * {@link entries} file, which the run writes for whichever package it is grading.
   */
  selfExports?: Record<string, string>;
  /**
   * Every public specifier the tests use to reach the library, each rewritten to a
   * generated shim that re-exports `<target><subpath>`. One entry for most hosts;
   * yargs also imports `yargs/helpers`.
   */
  imports: HostImport[];
  /**
   * Directories under `testDir` that the copy step brings along and the runner must not
   * grade. Everything else under `testDir` is discovered recursively.
   */
  ungradedDirs?: UngradedDir[];
  /** Cases excluded from the gate, each named and justified. */
  excludes?: Exclusion[];
  /** What the control may fail against the host's own package, and why. */
  controlFailures?: ControlAllowance;
  /** Cases only some platforms register at all, so the reference is the same everywhere. */
  conditionalCases?: ConditionalCases;
  /** Files the runner must load first, relative to the vendored tests dir. */
  preamble?: string;
  /**
   * Upstream directories the suite reads at run time relative to the repo root, vendored
   * beside the tests. Suites are run from `vendor/<host>/` so those paths resolve.
   */
  extraDirs?: string[];
  /**
   * Symlinks the suite reads that are made per run instead of committed, keyed by where they
   * sit relative to the vendored root, each with its target as upstream records it.
   *
   * A link that points at its own directory (find-up's `fixture/directory-link -> .`) is a loop,
   * and GitHub refuses to download a repository that holds one as an action: every consumer of
   * `.github/actions/triggerlist-review` failed at job setup with "Too many levels of symbolic
   * links". Made here, beside the run and gitignored, it is upstream's link byte for byte and
   * never reaches the tree an action download reads.
   */
  links?: Record<string, string>;
  /**
   * Upstream directories outside the test dir that the suite runs **and** that import the
   * library themselves: copied like {@link extraDirs}, then rewritten like a fixture tree, so
   * a program under them reaches whichever implementation the run grades.
   *
   * ink 8's `render.tsx` spawns fourteen of its own `examples/*` under a pseudo-terminal and
   * `alternate-screen-example.tsx` imports one, and each example imports
   * `../../src/index.js`. Copied verbatim they would load ink's *source* path, which no
   * published package ships, and fail for the control and the target alike. A separate field
   * rather than a change to `extraDirs`, because `extraDirs` holds files that must arrive byte
   * for byte — dotenv 17's root `config.js` requires `./lib/main`, which is the public
   * specifier seen from the root, and rewriting it would change what that row grades.
   */
  rewrittenDirs?: string[];
  /**
   * Per-test timeout the suite was written against, ms: mocha's `--timeout`, node:test's
   * `--test-timeout` (which has none unless asked).
   */
  timeoutMs?: number;
  /**
   * `--test-concurrency` for a `node:test` host, when upstream's own `npm test` sets it. ink 8
   * runs `node --import=tsx --test --test-concurrency=1`: its files open pseudo-terminals,
   * patch `process.stdout` and fake timers, and run one after another upstream. Unset, node
   * runs files in parallel, which is what every other `node:test` row has always had.
   */
  testConcurrency?: number;
  /** `testConcurrency` for the run against the real package (`--control`) only. */
  controlConcurrency?: number;
  /**
   * The whole-suite cap for one run, in ms, when a suite needs more than the oracle's 300 s
   * default. Declared per host so the default stays the bound every other row is held to.
   */
  suiteTimeoutMs?: number;
  /**
   * Platforms the oracle does not grade this host on at all, and why: a suite upstream never
   * runs there, and that cannot finish there for its own reason. Not a skip under another name,
   * because every run on such a platform prints the host and `why` under the report, and the
   * platforms that grade it are untouched. Only for a reason measured on that platform.
   */
  notGradedOn?: { platforms: NodeJS.Platform[]; why: string };
  /**
   * Environment the host's own `npm test` sets, and the suite depends on: ora's tests read
   * private state through the `_`-prefixed properties its constructor only defines under
   * `NODE_ENV=test`. Merged over the runner's environment for control and target alike.
   */
  env?: Record<string, string>;
  /**
   * Files that define the host's public API surface, relative to the repo root. Their
   * names are fingerprinted in the compatibility record, so a new release's diff says
   * which methods appeared or vanished, not just that a test count moved.
   */
  surfaceFiles?: string[];
  /** Git tag prefix for releases; `v` unless the host does otherwise. */
  tagPrefix?: string;
  /**
   * The version this host is vendored at, when "latest" is the wrong answer.
   *
   * A pin used to live only in prose. `slice-ansi`'s note said "vendored at 7.1.2, not at
   * the 9.0.0 on npm, and that is a deliberate pin" and explained exactly why — the control
   * grades against the *installed* package, so vendoring a newer major measures the gap
   * between two of the incumbent's own majors and publishes it as ours. On 2026-09-21 a
   * re-vendor run moved it to 9.0.1 anyway, because nothing in the code could read a
   * paragraph. A pin a script cannot see is not a pin.
   */
  pinnedVersion?: string;
  /**
   * Packages this host's *suite* reaches for by name, written into the vendored root's
   * `package.json` rather than into the workspace.
   *
   * The workspace manifests are where a suite's dependencies have lived until now (yargs'
   * `cpr` and `hashish` are root devDependencies for exactly this reason), and that is
   * still the better home — but it is one lane's to change, because a Mac-regenerated
   * `package-lock.json` fails Lockfile Sync. Declaring them here instead says out loud what
   * the suite needs, and `vendored-suite.test.ts` holds it to something stronger than the
   * root list gets: every name declared here must actually **resolve** from the vendored
   * directory, so the day the hoist stops supplying one the oracle goes red instead of
   * quietly losing a file. That hole is not hypothetical — `@colors/colors` reached four of
   * cli-table3's test files as a hoisted optional dependency of cli-table3 itself.
   */
  vendorDeps?: Record<string, string>;
  /**
   * What the vendored suite needs installed to run, pinned — and installed **into
   * `vendor/<name>/node_modules`**, never into this workspace's manifest or lockfile.
   *
   * The incumbents graded before this one were single-package repos whose suites needed
   * nothing the workspace did not already have, so their test dependencies went to the
   * root manifest. A monorepo's suite reaches for its own siblings by name
   * (`@clack/core`, `@inquirer/testing`) and for the incumbent itself in the control run,
   * and putting those at the root would mean a workspace dependency per incumbent — the
   * thing PRINCIPLES.md forbids — plus a lockfile edit on every lane that adds a suite.
   * A manifest beside the tests keeps the suite's needs where the suite is.
   *
   * Written as `name@version` specs, exactly pinned. Exactly, because the suite is graded
   * against one release and a caret silently regrades it: `vitest-ansi-serializer` at
   * `^0.1.2` resolves to 0.3.1, whose rendering differs from the committed snapshots, and
   * clack's control read 40 / 606 on 0.3.1 against 576 / 606 on 0.1.2 — same suite, same
   * afternoon, one caret.
   */
  suiteDeps?: string[];
  /**
   * Paths under `vendor/<name>/` that are committed by hand and that no upstream release
   * provides, carried across a re-vendor from the directory being replaced.
   *
   * `vendor()` builds the new suite in a staging directory and swaps it in whole, so anything
   * the clone does not produce is gone after the swap. On the re-vendor in PR #794 that was
   * `exit-hook`'s unpacked incumbent under `node_modules/exit-hook/` and `wrap-ansi`'s
   * `.gitignore`, both of which the suites need. A list here is data a reviewer can read;
   * "keep whatever was committed" would be a guess the vendor step cannot check.
   *
   * Each entry is a file or directory, relative to the vendored root, posix, and may not
   * climb out of it. One the live directory does not have is skipped (a first vendor has
   * nothing to keep); one the clone also produced is replaced by the committed copy, because
   * declaring it here says the committed copy is the one the suite is graded with.
   * `vendored-suite.test.ts` holds every committed `node_modules/` path and root dotfile to
   * this list.
   */
  keep?: string[];
  /**
   * Settings from the host's own vitest config that its suite depends on, merged into the
   * generated one. Upstream's config is not vendored — it sits beside the package, not
   * beside the tests, and the runner writes its own so the file list is the graded one —
   * so anything in it the assertions rely on has to be named here.
   */
  vitestConfig?: Record<string, unknown>;
  /**
   * The same thing for ava, and it is the same argument: a setting from the host's own
   * manifest that its assertions depend on, carried into the vendored root's `package.json`
   * under its `ava` key so the suite runs the way upstream runs it.
   *
   * It is a *separate* field from `vitestConfig` rather than one generic `runnerConfig`
   * because the two land in different files — vitest's in a generated `vitest.config.mjs`,
   * ava's in the manifest ava reads from cwd — and a single field would hide which.
   *
   * `terminal-link` is why it exists. Upstream declares `ava: { serial: true }`, all ten of
   * its cases mutate one shared module object (`supportsHyperlinks.stdout`), and
   * `rootPackage()` wrote a fresh manifest without the block — so the vendored copy would
   * have run ten state-mutating cases concurrently and the row would have read whatever the
   * interleaving gave it. This is harness, not leniency: it is upstream's own setting, named
   * here, and it touches no assertion.
   */
  avaConfig?: Record<string, unknown>;
  /**
   * The TypeScript loader a `tap` or `node:test` host's suite is run under, when its files
   * are `.ts`. For `node:test` it is upstream's own: ink 8's `npm test` is
   * `node --import=tsx --test`, and the arm passes the same `--import` ahead of `--test`.
   *
   * **A `uvu` host's `-r esm` is the same substitution** (`colour-facades` R1). kleur's `npm test`
   * is `uvu -r esm`, and `esm` does not start on Node 24: measured, uvu then dies on the first file
   * with `Cannot use import statement outside a module`. What `esm` gave the suite — ES module
   * syntax in `.js` files under a root with no `type`, `./utils` resolved to `./utils.js`, and `uvu`
   * resolved to the CommonJS build uvu's own CLI queues on — tsx gives it too, through the same
   * `--import`, ahead of uvu's CLI where upstream's `-r` put `esm`; no file is edited.
   *
   * The `tap` history follows.
   *
   * The `tap` arm is `node <file>` per file, and Node 24 strips types natively — which is
   * enough for some suites and not for `signal-exit`'s. Measured 2026-09-16 on Node 24.18,
   * plain `node`: `fallback.ts` runs, and the other three do not, for two reasons neither of
   * which is about the implementation being graded. `signal-capture.ts` imports a *type* as a
   * value (`import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process'`) and
   * type-stripping is erasure without a type-checker, so the binding survives and the module
   * fails to link. `all-integration-test.ts` and `signal-exit-test.ts` import
   * `'./fixtures/exec-err'` without an extension, which is TypeScript's resolution and not
   * ESM's.
   *
   * Upstream handles both with `--loader ts-node/esm`, declared in its own
   * `package.json` `tap.node-arg`. **That does not run on Node 24**: measured, every `.ts`
   * file dies with `ERR_REQUIRE_CYCLE_MODULE` out of `importSyncForRequire`, because
   * `require(esm)` landed after signal-exit was last published in 2023.
   *
   * `tsx` transpiles both constructs and is already a devDependency of this workspace, so
   * it is named here and resolved through the module system rather than by path. This is the
   * same substitution the `runner` field already makes when a jest suite runs under vitest:
   * upstream's transpiler swapped for the equivalent that works here, with no assertion
   * touched and no file edited. A closed set of one, so adding a second is a line somebody
   * wrote on purpose.
   */
  tsLoader?: 'tsx';
  /**
   * How its suite is executed. `vitest` is what a jest suite runs under, since jest's
   * globals are vitest's and vitest is already here. `exit-code` is not a TAP dialect at
   * all: it runs each file with node and grades the whole suite as one pass/fail bit, for
   * a host whose suite prints nothing a parser can read.
   *
   * **`tap` is executable as of 2026-09-16, and it is the arm this comment specified.**
   * node-tap files emit flat TAP that `summarize()` already read correctly — measured
   * 2026-09-14: `node tests/test-parse.js` prints `ok 1 … 1..47` at column zero, exactly the
   * dialect `parseFlatTap` counts. What was missing was the *invocation*: `command()` returns
   * one spawn and this dialect needs one per file, so a host declaring `tap` fell through to
   * mocha's final `return` and would have been graded as zero. `runTapFiles` in `run.ts` is
   * the arm — one spawn per file, outputs concatenated — and `dotenv` is the first row
   * through it, at a 141 / 141 control. `node --test` is **not** that arm: measured, it
   * collapses a 47-case file to one `ok`.
   *
   * One property of this dialect a reader has to carry: node-tap's plan counts **assertions**,
   * so the denominator moves with the branches that ran. dotenv 17.4.2's control plans summed to 141 and
   * its target's to 147. `rate()` divides by the larger, so nothing can score above its own
   * denominator, and the row is coarser than a per-case one without being dishonest.
   *
   * **`tsd` grades a type-only suite, one case per assertion** (`extra-typings-drop-in` R1).
   * `@commander-js/extra-typings`' `npm test` is `tsd`: its files are `expectType` and
   * `expectAssignable` calls that compile or do not, and tsd prints diagnostics, not cases.
   * The arm runs the suite's own pinned tsd (`suiteDeps`) and reports every assertion call site
   * tsd itself recognises, failing those an error diagnostic falls inside, plus one failure per
   * error no assertion owns (`tsd.ts`). It never reports a file as one case: a 182-assertion
   * file that does not compile is 182 failures, not one. The vendored root needs upstream's
   * `tsconfig.json` (`extraDirs`), or the run is refused — tsd would otherwise find this
   * repository's own by searching upward.
   *
   * **`twist` reads the counts twist prints, never its exit code** (`colour-facades` R2).
   * colorette's `npm test` is `twist tests/*.js`, and twist exits 0 for a run of failures — 58 of
   * 67 failing against colorette itself, off a terminal, exited 0. The arm runs the suite's own
   * pinned twist once per file and reads its `Tests:` line (`twist.ts`); a file twist cannot load
   * is one failure, and a run with no summary is an error. twist names only failing cases, so
   * there is nothing to exclude by, and an exclusion on a twist host is refused.
   *
   * **`uvu` reads the summary uvu prints** (`colour-facades` R1). kleur's `npm test` is
   * `uvu -r esm`, and uvu prints `Total`, `Passed` and `Skipped` and exits 1 on a failure. The arm
   * runs the suite's own pinned uvu once per file (`uvu.ts`); a file uvu cannot load is one
   * failure, and a run that ends with no summary is an error. Like twist, uvu names only failing
   * cases, so an exclusion on a uvu host is refused. `-r esm` is {@link Host.tsLoader}.
   */
  runner: 'node:test' | 'mocha' | 'ava' | 'vitest' | 'tap' | 'exit-code' | 'tsd' | 'twist' | 'uvu';
  /**
   * The shim's module system. Unset, every shim is ESM and Node resolves the implementation
   * through its `import` condition. `'cjs'` writes `module.exports = require(…)` instead, for a
   * suite written against a dual package's CommonJS build — which a dual package is free to
   * make behave differently, and signal-exit does.
   */
  shim?: 'cjs';
  /**
   * The incumbent this suite reaches only **through the library it grades** — set for a suite
   * whose subject is built on the incumbent rather than being it.
   *
   * `@inkjs/ui`'s suite tests `@inkjs/ui`, which imports `ink`, and renders through
   * `ink-testing-library`, which imports `ink` too. Swapping the suite's own import for the
   * target, as every other row does, would grade the target in place of `@inkjs/ui` — a
   * façade `controlroom/spec.md` R17 rules out. What R17 grades is `@inkjs/ui` unmodified on
   * top of the target. So for a host that sets this, the shim hands the suite its library on
   * **both** runs (each import's `control`), and a target run loads a resolve hook into every
   * process that sends every `import 'ink'` — the suite's, the library's, the testing
   * helper's — to the target instead. The control run loads nothing. Not a drop-in pair of its
   * own: the drop-in it exercises is the alias's own row, so `migrate` reads this row as
   * neither.
   */
  alias?: string;
  /**
   * The target's own **optional peers**, which on a target run resolve from the suite's tree
   * rather than from the target package's.
   *
   * `controlroom/ink` renders the program's React through the program's `react-reconciler`;
   * both are optional peers and the drop-in imports them itself. The suite's React is the copy
   * in `vendor/<host>/node_modules` — React 19 under ink's row, React 18 under `@inkjs/ui`'s —
   * while the target resolves from `packages/controlroom`, which finds the workspace's. Two
   * Reacts in one process break every hook (D-20261005-controlroom-ink-suite left this for
   * phase 3). A user's install has one copy of each, so the hook loaded for this row sends a
   * peer the target imports to the suite's copy, which is what npm's peer resolution gives a
   * real program. The control run loads nothing, and nothing outside the target is moved.
   */
  peers?: string[];
  /**
   * Other incumbents the suite imports by bare name **whose state reaches the drawing**, each
   * sent on a target run to the drop-in `burgee migrate` rewrites it to — so the suite runs as
   * a migrated program does, with both imports moved.
   *
   * boxen 9's colour cases set `chalk.level = 3` on the suite's own `chalk` and assert the box
   * comes out coloured. That holds for boxen because npm hands boxen and the program one chalk;
   * it holds for `flagstaff/boxen` because a migrated program's `chalk` is `roundel/chalk`, the
   * one instance flagstaff draws with. Left on the real chalk, a target run grades ten cases on
   * which of two unrelated objects a level was written to (measured 2026-10-06: 203 / 213).
   * Keys are specifiers, values the drop-in, and each pair must be a row of `burgee`'s
   * `DROP_INS` — a lock holds that, so this can only name a rewrite `migrate` really makes. The
   * control loads nothing: there the suite's chalk is boxen's, installed beside it.
   *
   * ink 8 is the second row: `helpers/force-colors.ts` sets `chalk.level = 3` on the suite's
   * chalk 6, which ink colours through, and seven background cases assert truecolor and
   * 256-colour output. At 6.8 those seven were excluded as runner-dependent colour; with the
   * suite's chalk moved to `roundel/chalk`, the level is written to the instance
   * `controlroom/ink` colours through, and they are graded (D-20261006-controlroom-ink-8).
   */
  migrated?: Record<string, string>;
  /**
   * For a **target** run only: the target's own module behind an internal path a gated file
   * imports, and the names it supplies there.
   *
   * ink's `render.tsx` imports `bsu` and `esu` from `../src/write-synchronized.js`, and
   * `kitty-keyboard.tsx` imports `parseKeypress` from `../src/parse-keypress.js`; neither is
   * ink's public surface. The control links ink's own compiled file (`publishedInternalDir`).
   * Without this the target's shim re-exports its main entry, which has no such names, and
   * both files die at link time — 104 cases measuring nothing. With it, the shim re-exports
   * the target's own module of the same job, by absolute path (an exports map blocks a deep
   * import by name): the drop-in's write protocol and key decoder, graded by the same cases
   * that grade ink's. `file` is relative to the target package's root.
   *
   * At a `.cjs` path the shim is CommonJS, as the path is parsed: it `require()`s the file and
   * hands over an object of the names. yargs 17's suite requires `../build/index.cjs`.
   */
  targetInternals?: Record<string, { file: string; names: Record<string, string> }>;
  /** Our entry point graded against it. */
  target: string;
  /**
   * Set when the target is **not a drop-in** for the incumbent and never will be, and the row
   * is graded to publish how far apart they are: a ceiling, with its reason here.
   *
   * Every other graded row is a drop-in pair, level or not yet — `burgee migrate` rewrites the
   * level ones and reports the rest as a path that exists, and `migrate-drop-ins-lock.test.ts`
   * holds `DROP_INS` equal to every row with a baseline. A row like this one is left out of
   * both, because reporting it would name a path that does not exist. The baseline fragment
   * carries `"ceiling": true` so the locks that read the directory as text can tell, and
   * `baseline-scope.test.ts` holds the two in step. execa is the one (bellpull spec R7).
   */
  ceiling?: string;
  status: 'active' | 'planned' | 'rejected';
  /** Why, for anything not active. */
  note?: string;
  /**
   * C1 — set on a row in {@link PREVIOUS_MAJORS} only: the key of the {@link HOSTS} row whose
   * incumbent this grades at an older major. The same package, the same façade, the suite of
   * another release — so the row's `pinnedVersion` names the major and this names the host.
   */
  majorOf?: string;
}

/**
 * execa's suite directories that are vendored and deliberately not graded (D-160). One reason
 * for all nine, because it is one reason: the suite is too large to run here, and the target
 * could not pass a case in any of them.
 */
const EXECA_UNGRADED = ['convert', 'io', 'ipc', 'pipe', 'resolve', 'stdio', 'terminate', 'transform', 'verbose'];
const EXECA_UNGRADED_WHY =
  "Vendored and not graded, for cost. execa's suite is 5,125 cases run one file at a time (upstream's own `concurrency: 1`, `--test-concurrency=1` since 10.1.0), and the control measured **647 s** across the twelve directories on 2026-09-27 — past the oracle's 300 s cap on one suite run, and more than half of the ratchet job's 20 minutes on its own. The graded slice is `arguments/`, `methods/` and `return/`: how a command is built, the entry points, and the result and error a caller reads, which is the whole of what bellpull's `run` overlaps with execa (bellpull R1, R6). Nothing is hidden by leaving these out: graded over all 149 files the same day, `bellpull` passed **0** — every file imports `execa`, which bellpull does not export, and fails at link time. Re-measured at 10.1.0 on 2026-10-07 over all 152 files: **0**, for the same reason. D-160.";

/** The reason fifteen of openapi-typescript's cases are subtracted, once; each entry adds which document. */
const BIG_EXAMPLE =
  // Stryker disable next-line StringLiteral: a subtraction's written reason, which the compatibility page publishes and nothing else reads.
  "Upstream's `examples/` is 69 MB in 2,052 files (measured at the 7.13.0 tag), and this case converts one of its documents and compares the result with the committed output beside it";

/** The four names dotenv's `index.js` assigns one by one so Node can see them from ESM. */
const DOTENV_NAMES = ['config', 'configDotenv', 'parse', 'populate'];

export const HOSTS: Host[] = [
  {
    name: 'commander',
    repo: 'https://github.com/tj/commander.js',
    testDir: 'tests',
    // Four of its suites are .cjs or .mjs on purpose — they test what `require()` and
    // `import` each get — so the glob has to name all three extensions.
    testGlob: '*.test.{js,cjs,mjs}',
    imports: [{ upstream: '../index.js', subpath: '', reexportDefault: false }],
    surfaceFiles: ['typings/index.d.ts', 'index.js'],
    runner: 'node:test',
    // Re-vendored at 15.1.0 on 2026-11-12 (burgee#1494; D-20261112-upstream-issues-2026-11-12): 1418 / 1418 against a control of
    // 1418 / 1418, level, after five lines of 15.1.0's `lib/` were ported (`commander/release-15-1.test.ts`).
    target: 'burgee/commander',
    status: 'active',
  },
  {
    // commander's typed variant (`extra-typings-drop-in` R2). Its JavaScript is
    // `export * from 'commander'`, graded by the row above; what this suite grades is the
    // declarations, one case per tsd assertion. Upstream's `tsconfig.json` is vendored at the
    // root because tsd refuses to guess one, and `types: ["node"]` in it is why `@types/node`
    // is pinned beside tsd at the version upstream's lockfile resolves.
    name: 'extra-typings',
    npmName: '@commander-js/extra-typings',
    repo: 'https://github.com/commander-js/extra-typings',
    testDir: 'tests',
    testGlob: '*.test-d.ts',
    imports: [{ upstream: '../index.js', subpath: '', reexportDefault: false }],
    extraDirs: ['tsconfig.json'],
    suiteDeps: ['tsd@0.33.0', '@tsd/typescript@5.9.3', '@types/node@22.19.19', 'commander@15.1.0', '@commander-js/extra-typings@15.1.0'],
    surfaceFiles: ['index.d.ts', 'index.js'],
    // Stryker disable next-line StringLiteral: graded in another process: only a re-vendor reads the pin, and `vendor.test.ts` holds it to the installed `@commander-js/extra-typings`
    pinnedVersion: '15.1.0',
    runner: 'tsd',
    target: 'burgee/commander/extra-typings',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored at 15.1.0 on 2026-11-12 (burgee#1499; D-20261112-upstream-issues-2026-11-12): 369 / 369 against a control of 369 / 369, level.** 15.1.0 changes only `index.d.ts` and no assertion; `suiteDeps` and the pin moved with it. **Graded 2026-10-12 at 15.0.0: `burgee/commander/extra-typings` 369 / 369 against a control of 369 / 369**, one case per tsd assertion and none excluded (`extra-typings-drop-in` R2, R3). Before the façade the target run reported `target not built yet`; with only `burgee/commander`'s own declarations behind the subpath it read 205 / 390, 164 assertions failing and 21 errors outside any assertion. The runtime is `burgee/commander`'s, graded by the row above.",
  },
  {
    name: 'yargs',
    repo: 'https://github.com/yargs/yargs',
    testDir: 'test',
    testGlob: '*.mjs',
    imports: [
      { upstream: '../index.mjs', subpath: '', reexportDefault: true },
      { upstream: '../helpers/helpers.mjs', subpath: '/helpers', reexportDefault: false },
      { upstream: 'yargs-parser', subpath: '/parser', reexportDefault: true, control: 'yargs-parser' },
    ],
    runner: 'mocha',
    ungradedDirs: [
      {
        dir: 'fixtures',
        why: "Fixture programs the tests spawn as subprocesses. They match `*.mjs` only because that is how yargs writes an ESM fixture; running one as a test grades nothing.",
      },
      {
        dir: 'helpers',
        why: "`utils.mjs`, the output-capture helper the top-level tests import. A helper, never a test — mocha would load it and register no cases.",
      },
      {
        dir: 'esm',
        why: "yargs' separate ESM suite, which upstream runs under its own command. Found by this walk on 2026-09-09 and deliberately not graded yet: `platform-shim-test.mjs` imports `lib/platform-shims/esm.mjs`, an internal the vendor step's `../lib/` detector does not reach from a subdirectory, so grading the directory today adds three files that fail to load rather than three that measure anything. Named here so it is a decision with a date rather than a silence; grading it is its own piece of work.",
      },
    ],
    controlFailures: {
      count: 2,
      why: "Real yargs reports its own version by reading the nearest package.json, and from inside a vendored copy that lookup finds ours. Two usage tests assert the version string; burgee scores 816 where yargs itself scores 814. Documented since the host was activated.",
    },
    preamble: 'before.mjs',
    timeoutMs: 24_000,
    extraDirs: ['locales'],
    surfaceFiles: ['lib/yargs-factory.ts', 'lib/typings/yargs-parser-types.ts', 'helpers/helpers.mjs'],
    target: 'burgee/yargs',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: '108 methods. Built in wave 4.',
  },
  {
    // The first host graded against a layer other than the engine: chalk 6's suite against
    // `roundel/chalk` (roundel design R6, output-stack-compat U11). Its tests import
    // `../source/index.js` (an ESM default export) and two of its files spawn a fixture
    // beside them with execa, so the fixtures are vendored and rewritten like any test.
    name: 'chalk',
    repo: 'https://github.com/chalk/chalk',
    testDir: 'test',
    testGlob: '*.js',
    imports: [{ upstream: '../source/index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['source/index.d.ts', 'source/index.js'],
    runner: 'ava',
    target: 'roundel/chalk',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: 'Graded against roundel, not burgee: the colour layer has its own façade.',
  },
  {
    // `roundel/colorette`'s grader (`colour-facades` R2). Upstream's `npm test` is `c8 twist` over
    // every `.js` file directly in `tests`: the three `*.test.js` files. The `index.test.cjs` beside them is not
    // vendored: it is the legacy workflow's tape copy of `index.test.js` for Node 10, and reads a
    // build (`index.cjs`) the repository does not commit. twist exits 0 on failure, so the `twist` arm
    // reads its counts (`twist.ts`). `tests/scripts/bin.js` is vendored with the suite and spawned
    // by `environment.test.js` as `<path> --color`, through its shebang; its `../../index.js`
    // reaches the library, so the vendor step rewrites it to the shim like any test's import.
    // Stryker disable all: graded in another process: the compat ratchet's run and its `--control` run read this row against `baseline/colorette.json` (67 of 67), and a mutant here moves one of those counts — except `repo`, `surfaceFiles` and `tagPrefix`, which only a re-vendor and the upstream watch read, and `note`, which nothing renders for an active row
    name: 'colorette',
    repo: 'https://github.com/jorgebucaran/colorette',
    // colorette tags its releases bare: `2.0.20`.
    tagPrefix: '',
    testDir: 'tests',
    testGlob: '*.test.js',
    imports: [{ upstream: '../index.js', subpath: '/colorette', reexportDefault: false, control: 'colorette' }],
    // Installed beside the suite at the graded release, never whatever the root hoists; twist is
    // upstream's runner, `*` in its manifest and 0.0.5 since 2020.
    suiteDeps: ['colorette@2.0.20', 'twist@0.0.5'],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'twist',
    // Upstream CI's environment (`.github/workflows/ci.yml`): `NODE_ENV=development` on the job,
    // `FORCE_COLOR=` on the test step — present and empty, which colorette reads as forced — and
    // the `CI` GitHub Actions sets, under which twist draws its view once, at the end. Off a
    // terminal and without `FORCE_COLOR`, 58 of colorette's own 67 cases fail.
    env: { NODE_ENV: 'development', FORCE_COLOR: '', CI: 'true' },
    target: 'roundel',
    status: 'active',
    note: "Graded against roundel, as chalk, picocolors and supports-color are. `roundel/colorette` decides colour by colorette's own rule — a *present* `NO_COLOR` or `FORCE_COLOR`, the flags, Windows, a terminal with a `TERM`, three CI vendors — not by `roundel/policy`'s.",
  },
  // Stryker restore all
  {
    // `roundel/kleur`'s grader (`colour-facades` R1). Upstream's `npm test` is
    // `uvu -r esm -i utils -i xyz` from the repository root: uvu's default pattern, every `.js` in
    // `test/`, less the helper `utils.js` and `xyz.js` (a two-line program `env.sh` runs). That
    // leaves `colors.js` and `index.js`, written out as the glob. `env.sh` itself is the separate
    // `Test w/ Environment` step of upstream CI, a bash script over `script -qfc` that runs only on
    // Linux, and is not `npm test`; the decision it pins is `roundel/kleur`'s own differential test.
    // Both entries are graded, `kleur` and `kleur/colors`, because both files are the suite.
    // Stryker disable all: graded in another process: the compat ratchet's run and its `--control` run read this row against `baseline/kleur.json`, and a mutant here moves one of those counts — except `repo`, `surfaceFiles` and `tagPrefix`, which only a re-vendor and the upstream watch read, and `note`, which nothing renders for an active row
    name: 'kleur',
    repo: 'https://github.com/lukeed/kleur',
    testDir: 'test',
    testGlob: '{colors,index}.js',
    imports: [
      { upstream: '../index.mjs', subpath: '/kleur', reexportDefault: true, control: 'kleur' },
      { upstream: '../colors.mjs', subpath: '/kleur/colors', reexportDefault: false, control: 'kleur/colors' },
    ],
    // Installed beside the suite at the graded release, never whatever the root hoists; uvu is
    // upstream's runner at its own pin, and `esm`, its other devDependency, is substituted (`tsLoader`).
    suiteDeps: ['kleur@4.1.5', 'uvu@0.3.3'],
    surfaceFiles: ['index.d.ts', 'colors.d.ts', 'index.mjs', 'colors.mjs'],
    runner: 'uvu',
    tsLoader: 'tsx',
    target: 'roundel',
    status: 'active',
    note: "Graded against roundel, as chalk, colorette, picocolors and supports-color are. `roundel/kleur` decides colour by kleur's own rule — `NODE_DISABLE_COLORS`, a present `NO_COLOR`, `TERM=dumb`, then `FORCE_COLOR` other than `0` or a terminal on stdout — not by `roundel/policy`'s.",
  },
  // Stryker restore all
  {
    // `roundel/picocolors`' grader (`graded-override-targets` R7). picocolors' own `npm test` is
    // `node tests/test.js` and nothing else: `tests/environments.js` is not in it, so the glob
    // names the one file upstream runs. That file is a script of bare assertions that throws on
    // the first failure, so the grade is its exit code, as rc's is.
    name: 'picocolors',
    repo: 'https://github.com/alexeyraspopov/picocolors',
    testDir: 'tests',
    testGlob: 'test.js',
    imports: [{ upstream: '../picocolors.js', subpath: '/picocolors', reexportDefault: true, control: 'picocolors' }],
    suiteDeps: ['picocolors@1.1.1'],
    surfaceFiles: ['picocolors.d.ts', 'picocolors.js'],
    // The suite asserts coloured bytes from the module's default instance, so it needs a run
    // picocolors itself colours. Upstream's runs are GitHub Actions', which set `CI`; a piped
    // runner here is not a TTY, and without it the control fails on the first assertion.
    env: { CI: 'true' },
    runner: 'exit-code',
    target: 'roundel',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Graded 2026-10-11 at 1.1.1: `roundel/picocolors` 1 / 1 against a control of 1 / 1, by exit code** (D-20261011-roundel-picocolors). Before the façade the target run read 0 / 1. `tests/environments.js` is not graded: upstream's `npm test` does not run it, and it evaluates picocolors' source text in a `vm` with a fake `process`, which only one self-contained script can pass. Its nine environments are held by `roundel/src/picocolors.test.ts` against picocolors' own source instead. The façade bundles 1,607 B against picocolors' 2,739 B, which is R7's kill criterion, held in `scripts/subpath-weight-lock.test.ts`.",
  },
  {
    // `roundel/supports-color`'s grader (`supports-color-drop-in` R1). Upstream's `npm test` is
    // `xo && ava && tsd`; the ava half is graded, as chalk's is, and the declarations are held by
    // `scripts/drop-in-type-surface-lock.test.ts`. Every case re-imports `./index.js` with a query
    // string after setting the process up, so the import is declared `fresh`.
    // Stryker disable all: graded in another process: the compat ratchet's run and its `--control` run read this row against `baseline/supports-color.json` (55 of 55), and a mutant here moves one of those counts — except `repo` and `surfaceFiles`, which only a re-vendor and the upstream watch read, and `note`, which nothing renders for an active row
    name: 'supports-color',
    repo: 'https://github.com/chalk/supports-color',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '/supports-color', reexportDefault: true, control: 'supports-color', fresh: ['createSupportsColor'] }],
    // Installed beside the suite at the graded release, never whatever the root hoists.
    suiteDeps: ['supports-color@11.0.0'],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    // Upstream's own `ava` block. Every case rewrites `process.env`, `process.argv` and
    // `process.platform` and then imports: run concurrently, they read each other's process.
    avaConfig: { serial: true, workerThreads: false },
    target: 'roundel',
    status: 'active',
    note: 'Graded against roundel, as chalk and picocolors are: `roundel/supports-color` answers in supports-color 11\'s order, where `roundel/policy` keeps its own (a `--no-color` beats `FORCE_COLOR=3` there, and `NO_COLOR` is honoured).',
  },
  // Stryker restore all
  {
    // `roundel/yoctocolors`' grader (`colour-facades` R3). Upstream's `npm test` is
    // `xo && ava && tsd`; the ava half is graded, as supports-color's is, and the declarations are
    // held by `scripts/drop-in-type-surface-lock.test.ts`. One case spawns `node fixture.js` from
    // the repository root with `FORCE_COLOR=0` and expects plain `foo`: `fixture.js` is vendored
    // byte for byte (`extraDirs`), and the `./index.js` it imports is written per run (`entries`),
    // as cli-cursor's is — yoctocolors' own file on the control, the target re-exported otherwise.
    // Stryker disable all: graded in another process: the compat ratchet's run and its `--control` run read this row against `baseline/yoctocolors.json` (78 of 78), and a mutant here moves one of those counts — except `repo` and `surfaceFiles`, which only a re-vendor and the upstream watch read, and `note`, which nothing renders for an active row
    name: 'yoctocolors',
    repo: 'https://github.com/sindresorhus/yoctocolors',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '/yoctocolors', reexportDefault: true, control: 'yoctocolors' }],
    extraDirs: ['fixture.js'],
    entries: [{ at: 'index.js', control: 'index.js', target: '/yoctocolors' }],
    // Installed beside the suite at the graded release, never whatever the root hoists.
    suiteDeps: ['yoctocolors@2.2.0'],
    surfaceFiles: ['base.d.ts', 'base.js'],
    runner: 'ava',
    // Upstream's own `ava` block. yoctocolors decides colour once, at import, from
    // `tty.WriteStream.prototype.hasColors()`; a piped runner has none, so every byte case needs it.
    avaConfig: { environmentVariables: { FORCE_COLOR: '1' } },
    target: 'roundel',
    status: 'active',
    note: "Graded against roundel, as chalk, picocolors and supports-color are. `roundel/yoctocolors` decides colour by yoctocolors' own rule — Node's `hasColors()`, once at import — not by `roundel/policy`'s.",
  },
  // Stryker restore all
  {
    name: 'ora',
    repo: 'https://github.com/sindresorhus/ora',
    // Its suite is one file at the repo root, beside the implementation it tests.
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    env: { NODE_ENV: 'test' },
    surfaceFiles: ['index.d.ts'],
    runner: 'node:test',
    target: 'flagstaff/ora',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-11-01: re-vendored at 10.0.0 (burgee#1391) and level — `flagstaff/ora` 223 / 223 against a control of 223 / 223 (D-20261101-upstream-issues-2026-11-01).** The suite grew from 99 cases to 223: a frame laid out cell by cell as a terminal shows it (tabs to their stop, a wide grapheme that does not fit moved to the next row), kept above the last row with a truncation message that shortens to fit, an erase count a resize never raises, an unfinished external line that pauses rendering until its newline with no timeout, a render with no caller to throw to that stops the spinner instead, and what a persisted line carries. Before the port the target run never finished: `stream with zero columns falls back to 80 columns` hands the ora 9 port `columns: 0`, its line count came out `Infinity`, and the erase loop ran forever, so the 300 s suite timeout recorded nothing. With that case counted as failed, the ora 9 port read **130 / 223**. The port follows ora 10's `index.js` method for method. Before that: the second output-stack incumbent, 30M/wk, and the loop every other spinner copies; graded 99 / 99 at 9.4.1.",
  },
  {
    name: 'log-update',
    repo: 'https://github.com/sindresorhus/log-update',
    // One file at the repo root, like ora's.
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts'],
    runner: 'node:test',
    target: 'flagstaff/log-update',
    status: 'active',
    // Its suite renders every frame through a real terminal emulator (`terminal.js`) and
    // asserts the screen, not the bytes — the strongest grading of the four render hosts.
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: 'Vendored and controlled 2026-09-08; the façade is next (it needs wrap-ansi and slice-ansi ported first).',
  },
  {
    name: 'boxen',
    repo: 'https://github.com/sindresorhus/boxen',
    testDir: 'tests',
    // boxen 9 moved its suite from ava to `node --test` (its own `npm test`), renamed every
    // file `*.test.js`, and added `setup.js` — a helper every file imports, not a test.
    testGlob: '*.test.js',
    imports: [{ upstream: '../index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts'],
    // Installed beside the suite so the control is 9.0.0 and not the workspace's hoisted 8.0.1,
    // and so the suite's `chalk` is the instance boxen draws with: `setup.js` sets
    // `chalk.level = 0` and the colourless snapshots depend on that reaching boxen.
    suiteDeps: ['boxen@9.0.0', 'chalk@6.0.1', 'string-width@8.3.0'],
    migrated: { chalk: 'roundel/chalk' },
    runner: 'node:test',
    target: 'flagstaff/boxen',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-10-06: re-vendored at 9.0.0 — control 213 / 213, `flagstaff/boxen` 213 / 213 (D-20261006-flagstaff-boxen-9).** boxen 9 moved its suite from ava to `node --test` with `.snapshot` files, renamed every file `*.test.js`, and grew it from 84 cases to 213: control characters in the text, the labels and the border, border sides wider than a column or empty, `footer`, `maxWidth`, `titleColor`, `borderBackgroundColor`, and an option that is not a usable size meaning its default. PR #794's control read 0 / 84 for two harness reasons and none of boxen's: the glob still named every `.js` (so the runner was ava over files ava cannot run), and `import './setup.js'` — a side-effect import with no `from` — was not seen as a sibling, so the helper that fixes `COLUMNS`, chalk's level and the snapshot path was never vendored. The incumbent is installed beside the suite (`suiteDeps`), because the workspace hoists 8.0.1 and the suite's `chalk` has to be the one boxen draws with. The port of 9 read 203 / 213 with the suite's `chalk` left alone, and the ten were the colour cases that set `chalk.level = 3` on that import; `migrated` sends it to `roundel/chalk`, as `burgee migrate` does to a program that imports both, and the row is level. Before 9: unblocked 2026-09-08 by the decision in `.sdlc/intents/output-stack-compat/spec.md` — a drawing is a contract, and for a pure string function it is the *whole* contract, so every snapshot case gates. `box()` takes a state and returns a string — that is `static(state)` — so there was never a U3 tension here to resolve.",
  },
  {
    name: 'cli-table3',
    repo: 'https://github.com/cli-table/cli-table3',
    testDir: 'test',
    testGlob: '*-test.js',
    internalDir: 'src',
    // `table-layout-test.js` wants the Cell class at `../src/cell`, not the package
    // namespace: it does `new Cell(opts)` and `expect(cell).toBeInstanceOf(Cell)`. The other
    // three internal paths are namespaces of free functions and keep the default shim.
    internalExports: { 'src/cell': 'Cell' },
    imports: [{ upstream: '../src/table', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'src/table.js'],
    tagPrefix: 'v',
    runner: 'vitest',
    excludes: [
      {
        match: 'test/verify-legacy-compatibility-test.js > verify original cli-table behavior > ',
        why: "Nine cases that call `commonTests(require('cli-table'))` — the *legacy* incumbent, not the target. They pass whatever `COMPAT_TARGET` names: breaking the target completely still scored 10 / 33, because 27% of the row was a self-test of a third-party package. The other nine, `@api cli-table2 matches verified behavior`, run the same assertions through the shim and are gated. `cli-table` stays a devDependency so the file still loads and the excluded cases still run; they are subtracted from the number, not hidden from the TAP.",
      },
    ],
    target: 'flagstaff/cli-table3',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "Decided 2026-09-08 in `.sdlc/intents/output-stack-compat/spec.md`; every count corrected 2026-09-09 after measurement, because the ones written here were wrong. The suite runs **235** cases: 197 reach the host's internals (`../src/cell`, `../src/utils`, `../src/layout-manager` — 94 + 63 + 11 + 29 across four files) and **38** reach the package root — table-test.js 10, original-cli-table-newlines-test.js 5, verify-legacy-compatibility-test.js 18 (it runs its nine assertions twice) and test/issues/ 5, in four files that were vendored, committed and graded by nobody until the walk became recursive. Of those 38, the nine excluded above grade cli-table rather than the target, so **29 gate**. Under C4 a file importing only the host's internals is informational and never gated, because passing it means reproducing the host's file layout, which is the thing that rule exists to refuse. The target moved to `flagstaff/cli-table3` when that façade landed — the condition this note set for the move. Until then the target was `flagstaff/table`, the table API that is deliberately *not* a cli-table3 façade, and it measured 0 / 29; that zero was measured, not assumed. The rule the move respects: never name the target after a façade that does not exist, because that publishes `target not built yet` where there had been a real number.\n\n**The internals column, measured 2026-09-20: 0 / 104 -> 90 / 104, against a control of 103 / 104.** Three numbers in the paragraph above need reading together, and only one of them is what the column counts. 197 internal cases are *written* — 94 + 11 + 29 + 63 in `cell-test.js`, `layout-manager-test.js`, `table-layout-test.js` and `utils-test.js`. **103 of them ever register.** `cell-test.js` dies at load, for the control exactly as for the target, so its 94 cases are not failures — they are absent, and the column's denominator of 104 is those 103 plus the one file-level entry the dead file leaves behind. The reason is in the runner's own generated `vitest.setup.mjs` and is not about either implementation: the file opens with `jest.requireActual('../src/utils')`, a *relative* id, and the wrapper that supplies `jest` is anchored at the vendored root and cannot know its caller. That comment already says so. What was missing is that nobody had written down what it costs — 94 cases, 48% of the internals, invisible on both sides of the measurement. It is **not** a `controlFailures` allowance and must not be declared as one: that field is counted against the *gated* row, where this host is 29 / 29 and the correct allowance is zero.\n\n**What moved the 103, and what it cost.** Every one of the 104 failed as `X is not a function`. Not a divergence — a delivery failure. `internalShimBody` writes `module.exports = loaded?.default ?? loaded` for a CommonJS host, and that unwrap is correct for a target whose whole meaning is its default export and lossy for one whose names live beside it: the namespace of `flagstaff/cli-table3` carries `Cell`, `strlen`, `computeWidths` and fifteen more, and `.default` is the `Table` class alone. The fix is one line at the foot of `cli-table3.ts` hanging that surface off the default export — which is how cli-table3's own `src/cell.js` publishes `ColSpanCell` and `RowSpanCell` — and it cost 240 B, the whole of the headroom `flagstaff`'s `weight.test.ts` had left on that entry, so its budget moved 29,000 -> 29,300 with the reasoning written there. The honest reading of that line is that it accommodates the instrument: the names were already public, and the shim is where the loss happens. Fixing `internalShimBody` instead would be the smaller lie and it is `run.ts`'s to make, not this row's.\n\n**The thirteen that were called a ceiling were the instrument, and they are closed — 103 / 104 on 2026-09-21, equal to the control.** What this paragraph said before was that a target with one entry point cannot make `../src/cell`'s default both the `Cell` class and the `Table` class, that the only ways to fake it were lies about our own types, and that closing them needed `internalShimFrom` to resolve an internal path to something other than the target's main entry. The first two were right. The third named the wrong function: `internalShimFrom` chooses *which module* the shim points at, and what was wrong was *what it re-exported from it*. `internalExports` on this host now says `src/cell` stands for the target's `Cell`, the shim body picks that name off the target on a target run, and a control run never consults it because its shim points at the host's own file, which already is `Cell`. Nine cases moved on that alone. The remaining four wanted `Cell.RowSpanCell`, and `flagstaff/cli-table3` now ends `Object.assign(Cell, { ColSpanCell, RowSpanCell })` — which is not an accommodation but the incumbent's own shape: cli-table3's `src/cell.js` ends `module.exports = Cell; module.exports.ColSpanCell = …; module.exports.RowSpanCell = …`, and a caller who reaches those on the incumbent now reaches them here. The earlier throwaway `Symbol.hasInstance` probe that read 99 / 104 was right that no divergence hid behind the nine and wrong that the other four were the same artifact wearing its other face: they were a missing export, and they pass on content. **The one case still outstanding is `cell-test.js` dying at load**, which is the `jest.requireActual('../src/utils')` relative-id problem described above, costs the control exactly what it costs the target, and is the whole of the gap between 103 and 104.",
  },
  {
    // The first host graded against the foundation tier. `string-width` is the package
    // `linegauge`'s `width` replaces head-on, and — measured 2026-09-10 — it is *right*: all
    // six grapheme rows in `linegauge/intent.md` that break a naive implementation, it gets
    // correct. So this row is not evidence that the incumbent is broken. It is the only thing
    // that can hold `linegauge` to the incumbent's own definition of correct while the claim
    // it actually makes — one package where a caller installs fourteen — is argued on weight.
    //
    // Its suite is one file at the repo root beside the implementation, so `testGlob` names
    // that file rather than a directory: "every `.js` here" would vendor the host's own
    // `index.js` and grade it as a test. Same shape as ora's.
    name: 'string-width',
    repo: 'https://github.com/sindresorhus/string-width',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    // 9.0.0 moved its suite from ava to `node --test`; left at ava, both runs read 0.
    // Stryker disable next-line StringLiteral: graded in another process: the compat ratchet's run and its `--control` run read this row against `baseline/string-width.json` (466 of 466), and a runner other than `node:test` cannot run the suite at all — both read 0.
    runner: 'node:test',
    // The incumbent installed beside the suite, as `slice-ansi-7` does, so the control is 9.0.0
    // itself. The workspace root stays at `^8.3.0`: slice-ansi 10.0.1, wrap-ansi 10.0.2,
    // cli-truncate 6.2.0, widest-line, boxen and ink all still depend on `^8`, and a root at 9
    // nests a copy of 8 under each of them (D-20261113-string-width-9).
    // Stryker disable next-line StringLiteral: graded in another process: only a re-vendor reads the pin, and the vendored `PROVENANCE` and `.source.json` record the release it produced (9.0.0)
    pinnedVersion: '9.0.0',
    // Stryker disable next-line StringLiteral,ArrayDeclaration: graded in another process: the `--control` run installs this beside the suite and reads 466 of 466 only against 9.0.0 itself
    suiteDeps: ['string-width@9.0.0'],
    target: 'linegauge',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Moved to 8.3.0 on 2026-09-28: 233 / 233 against a control of 233 / 233.** The four new cases are runs of `U+034F` COMBINING GRAPHEME JOINER (1,000 and 3,000,000) before a spacing mark, an emoji modifier or nothing, and they found a hang: `width()` tested a cluster for zero width with `^(?:DI|Control|Format|Mn|Me|Surrogate)+$`, `U+034F` is in two of those classes, and the regex backtracked exponentially — the suite never reached its summary. A code-point loop replaced it (`leadingInvisible` in `width.ts`). Before that: 229 / 229 control and 229 / 229 target, measured 2026-09-15 — up from 201 / 229, and the 28 that moved were four defects rather than twenty-eight, categorised in `.sdlc/intents/linegauge/spec.md` § R10 before any of them was touched. (A) `Intl.Segmenter` joins a run of conjoining Hangul jamo into one cluster, and measuring that cluster by its first code point answered 2 where a terminal draws 12; modern Hangul composes L + V (+ T) into one two-column syllable and leaves the rest additive — 10 cases. (B) the zero-width class matched `\\p{Mark}`, which is the spacing marks as well as the non-spacing ones, so Devanagari vowel sign AA measured 0 — 3 cases. (C) a prepended concatenation mark is `Format` but not `Default_Ignorable`, so it missed the zero-width class, was then stripped as leading non-printing, and was charged a column for the code point 0 that remained — 3 cases. (D) `\\p{RGI_Emoji}` matches only the fully-qualified spelling, so the same sequence without its `U+FE0F` fell through to the East Asian Width of its base scalar — 12 cases. Every one of the four was linegauge wrong and the incumbent right; none is a judgement call, which is why the row is now exact rather than argued. linegauge exports `width` as its default, which is the shape string-width's own tests import.",
  },
  {
    // R3's grader. `strip-ansi` is 464 M/wk and ships one dependency (`ansi-regex`, 345 M/wk)
    // for a single scan — the clearest instance of the fragmentation `linegauge` exists to
    // collapse. Its suite is eight cases and every one of them is a shape `strip` has to get
    // right: OSC 8 hyperlinks, the 8-bit CSI introducer ``, and a bare BEL terminator.
    //
    // Its suite is one file at the repo root beside the implementation, so `testGlob` names
    // that file rather than a directory — the ora / string-width shape.
    name: 'strip-ansi',
    repo: 'https://github.com/chalk/strip-ansi',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    target: 'linegauge/strip',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: 'Graded against the `linegauge/strip` subpath, not the root: the root default is `width` (R8), so a strip-ansi façade can only be a subpath.',
  },
  {
    // The jest host, and the one the plan expected to need a fifth TAP dialect. It does not.
    //
    // `npm view cross-spawn scripts.test` is `jest --env node --coverage`, and jest emits no
    // TAP — which is why `.sdlc/PLAN.md` §2.14 planned a vendored `jest-tap-reporter`. But
    // the dialect that grades a jest suite was already here: cli-table3's suite is jest's
    // too, and it runs under **vitest**, whose `tap-flat` reporter this file's runner has
    // parsed since that host was activated. jest's globals are vitest's; the three this
    // suite reaches for that `globals: true` does not supply (`setTimeout`, `spyOn`,
    // `restoreAllMocks`) are mapped in `run.ts`'s generated setup file beside the existing
    // `fn`, `mock` and `requireActual`. So this row costs no new package in the workspace,
    // no new package under `vendor/`, and no fifth parser — measured 2026-09-14.
    //
    // What it *does* cost is three test dependencies: the suite requires `rimraf`, `mkdirp`
    // and `path-key` by name. They are declared in `vendorDeps` rather than at the root for
    // the reason written there.
    name: 'cross-spawn',
    repo: 'https://github.com/moxystudio/node-cross-spawn',
    testDir: 'test',
    testGlob: '*.test.js',
    // The suite never imports the host directly: `test/util/run.js` does, as `../../index`,
    // and the rewrite resolves it from that file's own directory onto the one shim.
    imports: [{ upstream: '../index', subpath: '', reexportDefault: true }],
    vendorDeps: { mkdirp: '^0.5.1', 'path-key': '^3.1.0', rimraf: '^3.0.0' },
    surfaceFiles: ['index.js'],
    runner: 'vitest',
    target: 'bellpull/cross-spawn',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "The suite runs each of its cases four times — `spawn`, `spawn-force-shell`, `sync`, `sync-force-shell` — so a divergence in one path cannot hide behind the other three. It is also the most load-sensitive row here: every case spawns a real subprocess under the suite's own `jest.setTimeout(10000)`, and `sync-force-shell > should support shebang…` spawns three. Measured 2026-09-14 on a 14-core machine at load 16–21 (five agents at once), one `spawn.sync` of the shebang fixture took 0.6–3.5 s and that case timed out in 3 runs of 6; at load ~1 the same call takes 32 ms and the control is 68 / 68 every time. A control of 67 / 68 on this case means the machine, not the target — which is a reason to read the TAP before re-recording anything, not a reason to widen a timeout the suite chose.",
  },
  {
    // node-which 7 — `which(cmd, opts)` and `which.sync` — graded against `bellpull/node-which`
    // (R9), its own entry so `bellpull/which` stays resolution alone. `test/index.js` only:
    // `test/bin.js` spawns node-which's own CLI, `bin/which.js`, which bellpull does not ship
    // and a drop-in for the library does not owe.
    name: 'which',
    repo: 'https://github.com/npm/node-which',
    testDir: 'test',
    testGlob: 'index.js',
    // The suite reloads the module per case with `t.mock('..')` after flipping
    // `process.platform`, so the shim is CommonJS and evicts its target, as signal-exit's does.
    imports: [{ upstream: '..', subpath: '/node-which', reexportDefault: true, control: 'which' }],
    surfaceFiles: ['lib/index.js'],
    runner: 'tap',
    shim: 'cjs',
    suiteDeps: ['which@7.0.0', 'tap@16.3.4'],
    target: 'bellpull',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "Vendored 2026-09-23 at 7.0.0. The row grades `bellpull/node-which`, node-which's own API as its own entry beside `bellpull/which`'s `whichSync` family: `all`, `nothrow`, `path`, `pathExt`, `delimiter`, Windows' working-directory-first search and its extension list, quoted `PATH` parts, and the `ENOENT` error. The platform is read per call rather than at load, which is what lets one ESM module answer a suite that flips `process.platform` between cases.",
  },
  {
    // execa — the third of bellpull's R9 suites (GAPS A10, D-160). Graded against the package
    // root `bellpull`, because there is no execa façade and a row may not name one before it
    // exists (D-006, D-007): bellpull's `run` *resolves* on a non-zero exit where execa throws,
    // which is the product, so an `execa` override would silently stop every caller's error
    // path firing (bellpull spec R7). The number this row carries is therefore a ceiling with
    // its reason, not a target somebody is working towards.
    name: 'execa',
    repo: 'https://github.com/sindresorhus/execa',
    testDir: 'test',
    testGlob: '*.js',
    imports: [
      // Every test file, one or two directories down, reaches `../../index.js`.
      { upstream: '../index.js', subpath: '', reexportDefault: false },
      // The `graceful-*.js` fixtures import execa by its own name, which upstream is a
      // self-reference and here would be the installed incumbent on a *target* run too.
      { upstream: 'execa', subpath: '', reexportDefault: false, namedOnly: true },
    ],
    // Upstream's devDependencies at the release's ranges, pinned exactly, plus the incumbent
    // for the control — and five of execa's own dependencies the tests import by name
    // (`figures`, `get-stream`, `is-plain-obj`, `is-stream`, `which-command`), pinned here
    // rather than left to whatever the hoist supplies. No runner: 10.1.0 dropped ava for
    // `node:test`, which ships with Node.
    suiteDeps: [
      'execa@10.2.1',
      // Not imported: `arguments/local.js` runs `c8 --version` under `preferLocal`, so it has
      // to be in `node_modules/.bin` and nowhere on PATH. 10.0.1 ran `ava` the same way.
      'c8@12.0.0',
      'figures@6.1.0',
      'get-stream@9.0.1',
      'is-plain-obj@4.1.0',
      'is-stream@4.0.1',
      'which-command@0.1.0',
      'get-node@15.0.4',
      'is-in-ci@2.0.0',
      'is-running@2.1.0',
      'log-process-errors@12.0.1',
      'path-exists@5.0.0',
      'path-key@4.0.0',
      'tempfile@6.0.1',
    ],
    // Upstream's own `npm run unit` at 10.1.0: `node --test --test-concurrency=1
    // --test-timeout=240000` over every file one directory below `test/` but `fixtures/` and
    // `helpers/` — one file at a time, and the long timeout its subprocess-heavy cases were
    // written against. 10.0.1 said the same in an
    // `ava` block (`concurrency: 1`, `timeout: '240s'`); 10.1.0 moved the suite to `node:test`.
    testConcurrency: 1,
    timeoutMs: 240_000,
    excludes: [
      {
        match: 'write to fast-exit subprocess',
        exact: true,
        // Where the suite registers it — off Windows, and then only on an x64 CPU. On an arm64
        // Mac or on Windows the case never exists, so there is nothing to exclude and the
        // control is not asked to find it.
        registers: { notOn: ['win32'], arch: ['x64'] },
        why: "`return/early-error.js` runs ``execa(`fast-exit-${process.platform}`, …)`` — a compiled executable upstream ships as `test/fixtures/fast-exit-darwin` (Mach-O) and `fast-exit-linux` (ELF). The vendor step never copies a compiled executable (`binaries.ts`; both are listed under `omitted` in `vendor/execa/PROVENANCE`), so the case cannot pass for anyone and is excluded for ours and the control alike. It was the one case the suite guards with the CPU (`if (!isWindows)`, then `if (arch() === 'x64')`), so the reference is now 1179 on every machine rather than 1180 on ubuntu and 1179 on an arm64 Mac. `bellpull` failed it where it ran, so the target's number does not move.",
      },
    ],
    ungradedDirs: [
      {
        dir: 'fixtures',
        why: 'The programs the tests spawn — `noop.js`, `forever.js`, `ipc-echo.js` and a hundred and forty more. Upstream\'s own glob skips the directory (ava did by convention before 10.1.0); running one as a test grades nothing, and several never exit.',
      },
      {
        dir: 'helpers',
        why: 'Modules the tests import (`fixtures-directory.js`, `stdio.js`, `verbose.js` …). Upstream\'s own glob skips the directory (ava did by convention before 10.1.0); each one declares no case of its own.',
      },
      ...EXECA_UNGRADED.map((dir) => ({ dir, why: EXECA_UNGRADED_WHY })),
    ],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'node:test',
    target: 'bellpull',
    ceiling:
      "bellpull ships no execa API and will not: `run` resolves a record on a non-zero exit where execa throws, so an execa façade would silently stop every caller's error path firing (bellpull spec R7). The row is graded to publish that distance as a number rather than as a sentence — every graded file imports `execa`, which `bellpull` does not export, and fails at link time.",
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-10-27: re-vendored at 10.2.1 (#1227; D-20261027-revendor-dotenv-execa-inquirer): target `bellpull` 0 / 1360, control 1360 / 1360, unchanged.** 10.2.1 rewrites two graded files (`arguments/command-resolution.js`, `methods/node.js`) and a helper, and adds no title, so the reference holds at 1360; `suiteDeps` moved only its `execa` pin, and the root devDependency followed it, since `bellpull/capabilities.json` cites the installed incumbent. **2026-10-19: re-vendored at 10.2.0 (#1102, #1107; D-20261019-revendor-execa-dotenv-lilconfig): target `bellpull` 0 / 1360, control 1360 / 1360.** The upstream check named 176 test titles added and none removed; the counted cases over `arguments/`, `methods/` and `return/` moved 1179 -> 1360, and the one new platform branch (`arguments/escape.js`) picks an expected string on Windows rather than registering a case, so the reference is still the same on every machine. The zero is still a link-time zero: every graded file imports `execa`, which `bellpull` does not export. 10.2.0 adds no import by name to the suite, so `suiteDeps` moved only its `execa` pin. **2026-10-11: target `bellpull` 0 / 1179, control 1179 / 1179, on every machine.** The two compiled executables execa ships beside its tests are no longer vendored (OpenSSF Binary-Artifacts), and `write to fast-exit subprocess`, the one case that runs them, is excluded for both sides — see `excludes`. Before that it was declared in `conditionalCases`, because it registers only on x64; with it excluded nothing about this row depends on the machine. **Re-vendored 2026-10-07 at 10.1.0 (#843): target `bellpull` 0 / 1180, control 1180 / 1180 on ubuntu (1179 / 1179 on an arm64 Mac, see `conditionalCases`).** 10.1.0 moved the suite from ava to `node:test` (`node --test --test-concurrency=1 --test-timeout=240000`), so the row's runner moved with it and `timeoutMs` now reaches node's `--test-timeout`; `ava` left `suiteDeps` and `c8` joined it, because `arguments/local.js` now proves `preferLocal` by running `c8` where it ran `ava`. The upstream check named 144 test titles added and 4 removed (`prototype-pollution.js` is new); the counted cases moved 1048 -> 1180. The zero is still a link-time zero and still the whole suite's: over all 152 files, every one fails on `does not provide an export named 'execa'`. The paragraph below is 10.0.1's. Vendored 2026-09-27 at 10.0.1 (GAPS A10, D-160). **Target `bellpull` 0 / 1048, control 1048 / 1048** over `arguments/`, `methods/` and `return/`; the other nine directories are vendored and named in `ungradedDirs` with the cost that keeps them out. Every graded file fails at link time against the target — `The requested module '../../shim.js' does not provide an export named 'execa'` — and the same was measured over all 149 files, so the zero is the whole suite's and not the slice's. This is a ceiling by design, not a façade in progress: see `ceiling`. The one rewrite this row needed was `namedOnly` on the bare `execa` import, because `test/verbose/info.js` also uses the word as a `NODE_DEBUG` value.",
  },
  {
    // The host with no parseable output, and the reason `mode: "exit-code"` exists.
    //
    // `npm view rc scripts.test` is `set -e; node test/test.js; node test/ini.js; node
    // test/nested-env-vars.js`: three scripts of bare `assert` calls that print their config
    // objects with `console.log` and say nothing about cases. There is no reporter to ask for
    // TAP, so the honest grade is one bit — the suite ran against this target and exited 0 —
    // and `baseline/rc.json` has to carry `mode: "exit-code"` so the row says on its face
    // that it is coarser than the others.
    //
    // **The blocker this row carried was a misreading of its own options, and it is gone.**
    // The note said `rc` had to become a root devDependency — a `package-lock.json` edit the
    // integrator lane owns — "because nothing installs a vendored manifest". That is true of
    // `vendorDeps`, which leans on the workspace hoist, and false of `suiteDeps`, which
    // `installSuiteDeps` installs into `vendor/rc/node_modules` at an exact pin on the first
    // grade of a clean checkout. It is the same arrangement clack and `@inquirer/core` use
    // for the incumbent their controls re-export, and `vendored-suite.test.ts` accepts it as
    // a declaration for exactly that reason. So the incumbent is pinned here, the lockfile
    // is untouched, and the control runs on `npm ci`.
    //
    // Also deliberate: `testGlob` names one of the three files. `ini.js` tests `lib/utils`,
    // an internal, and pulls the `ini` package; `nested-env-vars.js` is public and is the
    // obvious second file to grade once the first row exists.
    name: 'rc',
    repo: 'https://github.com/dominictarr/rc',
    testDir: 'test',
    testGlob: 'test.js',
    imports: [{ upstream: '../', subpath: '', reexportDefault: true }],
    // The incumbent, for the control, at the release the suite comes from. Nothing else: the
    // one graded file requires `assert`, `fs` and `path` and no package at all.
    suiteDeps: ['rc@1.2.8'],
    surfaceFiles: ['index.js', 'lib/utils.js'],
    runner: 'exit-code',
    target: 'seniority/rc',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-09-23: 0 → 1 / 1 under D-135** — `seniority/rc` reads the ambient environment when given none, through `seniority/src/runtime.ts`, which is the one allow-list entry this note said the difference was. The history below predates this. Activated 2026-09-16; the target subpath built and measured 2026-09-20. Control **1 / 1** by exit code, graded against `rc@1.2.8` installed under `vendor/rc/node_modules` by `suiteDeps`. Target `seniority/rc` is **0 / 1**, and that zero is now a measurement rather than the `target not built yet` placeholder this row used to print: the subpath exists, the suite loads it, and it fails on one line. Run `node test/test.js` in the vendored directory and it is `AssertionError [ERR_ASSERTION]: undefined == 42 at test.js:14` — `assert.equal(config.envOption, 42)`, having already passed `assert.equal(config.option, true)` on line 13. **The gap is R11, not rc.** rc's signature is `rc(name, defaults, argv, parse)`: argv is a parameter, which the second half of that file uses and which `seniority/rc` honours, and the environment is not one. Nothing in `seniority` reads `process.*`, and `packages/burgee/src/process-reference-lock.test.ts` allows exactly one file per package to — `<pkg>/src/runtime.ts` — of which seniority has none, which its design states as a claim about itself. So the environment arrives as an argument (`rc(name, defaults, argv, parse, { env })`) and the one ambient assertion fails. `packages/seniority/src/rc.test.ts` is that same file, case for case, with the environment supplied, and it passes: the difference between 0 and 1 here is one allow-list entry in another lane's file and no line of rc semantics. **This row is one bit, not one case**, so `baseline/rc.json` declares `mode: \"exit-code\"` and `report.ts` refuses it without that line; read `1 / 1` as \"the suite ran and exited 0\", never as 100% of anything. The suite's own `require('../')` is *not* rewritten — the rewrite matches `'..'` and the source writes `'../'` — and it reaches the shim anyway through the vendored root's `main`, which is the mechanism commander's and yargs' CJS fixtures already rely on.",
  },
  {
    // `wrap-ansi` is the one incumbent in this layer with a measured correctness gap, and it
    // is already closed upstream: two family-ZWJ emoji hard-wrapped at three columns come back
    // as **eight** fragments under 8.1.0 and 9.0.2 and as two correct lines under 10.0.1
    // (`cli-foundation-stack/baseline.md`, 2026-09-10). `linegauge/src/wrap.ts` is a port of
    // 10, so this row grades the port against the major it was ported from — which is exactly
    // what `wrap.test.ts` asserts in-package, and what this makes public.
    //
    // `testDir`/`testGlob`/`runner` were wrong here while the row was `planned`, and measuring
    // is what corrected them: 10.0.1 keeps one `test.js` at the repo root and runs it under
    // `node:test`, not a `test/` directory under ava. A planned row's shape is a guess until
    // a vendor run touches it.
    name: 'wrap-ansi',
    repo: 'https://github.com/chalk/wrap-ansi',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'node:test',
    // Declared, not committed. `has-ansi` used to sit in `vendor/wrap-ansi/node_modules/`
    // with a `.gitignore` note naming the hazard — "a `--vendor` re-run deletes it" — and on
    // 2026-09-21 a re-vendor run did exactly that, taking this row from 80 / 80 to **0 / 80**
    // on `Cannot find package 'has-ansi'`. A documented hazard is still a hazard.
    // `installSuiteDeps` restores this on every grade, so a re-vendor cannot remove it.
    suiteDeps: ['has-ansi@6.0.2'],
    // Committed by hand, so a re-vendor carries them over instead of dropping them (#794
    // deleted the `.gitignore`). It un-ignores this directory's `node_modules/`, which is why
    // that tree is committed at all.
    keep: ['.gitignore', 'node_modules'],
    target: 'linegauge/wrap',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Moved to 10.0.2 on 2026-09-28: 85 / 85 against a control of 85 / 85.** The five new cases keep an escape sequence whole when a combining mark follows it and leave OSC payloads un-normalized; `linegauge/wrap` failed four of them, because `wrap()` ran NFC over the whole string and `ESC[31m` + `U+0301` composed into `ESC[31ḿ`. It normalizes only the text between sequences now, as 10.0.2 does. Before that: 80 / 80 control and 80 / 80 target, measured 2026-09-14 — the port reproduces wrap-ansi 10 exactly, which is what `wrap.test.ts` already asserted in-package and this makes public. Its suite imports `has-ansi`, declared in `suiteDeps` since 2026-09-21: it was a committed `vendor/wrap-ansi/node_modules/` directory, the `.gitignore` beside it named the hazard that a re-vendor would delete it, and a re-vendor then deleted it and took the row to 0 / 80.",
  },
  {
    // R4's grader, and the reason the style stack was extracted from `wrap.ts` at all:
    // `slice-ansi` and `wrap-ansi` each carry their own copy of open/close/reopen and
    // disagree at the edges.
    //
    // **The pin is the installed version, and the two move together.** The control run
    // grades the suite against the *installed* `slice-ansi`, so the vendored suite has to be
    // the same release's: vendoring a newer major's suite against an older control would
    // measure the gap between two of the incumbent's own majors and publish it as ours. The
    // row sat at 7.1.2 while npm had 9 for exactly that reason (burgee#317), and moved on
    // 2026-09-27 as one change — root manifest `^9.0.1`, `benchmarks/package.json` `9.0.1`,
    // this pin — which is the only order that keeps control and suite on one release. It moved
    // to 10.0.0 the same way on 2026-11-01 (burgee#1392): `^10.0.0`, `10.0.0`, this pin.
    // `vendor.test.ts` holds the pin to the installed version, so a bump of either alone fails.
    name: 'slice-ansi',
    repo: 'https://github.com/chalk/slice-ansi',
    // The pin the paragraph above describes, in a form `vendor()` can read.
    pinnedVersion: '10.0.1',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    // Stryker disable next-line StringLiteral: graded in another process: the compat ratchet's run and its `--control` run read this row against `baseline/slice-ansi.json`, and a runner other than `node:test` cannot run the suite at all — the control read 0 under ava.
    runner: 'node:test',
    // Declared, not committed — the move wrap-ansi's `has-ansi` made on 2026-09-21, for the
    // same reason: the 9.0.1 re-vendor deleted the committed `node_modules/random-item` and
    // the control read 0 / 15. 9's suite also gained `tokenize-ansi.js`, a helper that
    // imports its dependencies by name. In 10 that helper imports `ansi-styles` 7 and
    // `string-width` — its columns are string-width's now, not `is-fullwidth-code-point`'s — so
    // both are pinned to what slice-ansi 10.0.0 itself resolves, and `chalk` and `strip-ansi`,
    // which 10's `test.js` imports, are pinned to its devDependencies rather than left to the
    // hoist. 10 also moved its suite from ava to `node --test`, and with the runner left at
    // ava the control read 0 / 104.
    suiteDeps: ['random-item@4.0.1', 'ansi-styles@7.0.0', 'string-width@8.3.0', 'chalk@6.0.1', 'strip-ansi@7.2.0'],
    target: 'linegauge/slice',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Moved to 10.0.1 on 2026-11-12 (burgee#1515; D-20261112-upstream-issues-2026-11-12): 129 / 129 against a control of 129 / 129, level.** 10.0.1 added 20 cases and removed one. `linegauge/slice` read 126 / 129 at the re-vendor: a link's URI separator is now looked for before its terminator, so a link with none is an ordinary OSC; a cut that takes back openers takes back the link moves after them; and a style between the two halves of a surrogate pair rides inside the one code point. Each is ported red first in `slice.test.ts`. Root `^10.0.1`, `benchmarks` `10.0.1` and this pin moved together. **Moved to 10.0.0 on 2026-11-01 (burgee#1392): 106 / 106 against a control of 106 / 106, level (D-20261101-upstream-issues-2026-11-01).** 10 moved the suite to `node --test`, dropped `treats CRLF as a single grapheme cluster`, and added `counts CRLF as zero width`, `counts columns the same way as string-width` and `a halfwidth voiced sound mark widens its cluster`: a cluster's columns are now string-width's. `linegauge/slice` read 104 / 106 at the re-vendor, because it still counted slice-ansi 9's positions — every cluster at least one, a lone regional indicator two. `positions()` is gone and `slice` cuts by `clusterColumns`, the numbers `width` already gave, so the two agree; `slice.test.ts` states CRLF, the lone indicator and an `ESC` that introduces nothing against the real slice-ansi 10, red on the unported source. The 9.0.1 history follows. **Moved to 9.0.1 on 2026-09-27 (burgee#317): 104 / 104 against a control of 104 / 104, level.** The suite grew from 15 cases to 104, and `linegauge/slice` first graded **53 / 104** against it. `slice.ts` was rewritten over slice-ansi 9's own token grammar and walk — `tokenize-ansi.js` is in the vendored suite, and its rules are what the suite grades — keeping `linegauge`'s style stack and `measure` for the columns. What moved the 49: (1) **escapes it did not read** — `OSC 8` ended by `ESC \\` or `U+009C`, the C1 `OSC` introducer, `DCS`/`SOS`/`PM`/`APC` strings, a lone `ST`, a truncated or malformed `CSI` (which now ends at the first byte no `CSI` can hold, so `ESC[31ĀA` keeps its `ĀA`), and a private `ESC[?25m` that is not an SGR; (2) **a cluster interrupted by an escape** — `ESC[31me ESC[39m U+0301` is one `é`, so the visible text is segmented with the escapes set aside; (3) **hyperlinks** — no nesting (a second open replaces the first, closed with its own introducer and terminator), an empty link removed rather than emitted, the open code kept with its parameters; (4) **SGR at the edges** — a close just after `end` kept as written rather than synthesised, an opener with no text after it dropped, a C1 `CSI` opener reopened as C1; and (5) **rounding inward at a wide character**, where `linegauge` used to round outward. That last one was a documented divergence and it was wrong: `truncate` is a slice plus an ellipsis and returned `あい…`, five columns, for a budget of four. **The last two were a position rule, and they moved too.** `treats CRLF as a single grapheme cluster` wants `\\r\\n` to take one position, and `counts emoji-style graphemes as fullwidth` wants a lone regional indicator `🇦` to take two. `string-width`, graded 229 / 229 in the row above, measures those as 0 and 1, and so do `measure` and `width`. At 102 / 104 the row was not level, which took slice-ansi out of `burgee migrate`'s `MAPPING` (only level drop-ins are rewritten, D-137). So `slice` counts **positions** for a cut, not rendered columns: every cluster is at least one, and a lone indicator is two (`positions()` in `slice.ts`). `width` is unchanged. The two differ only on clusters that draw nothing, and the difference can only shorten a `truncate`, never widen it. `slice.test.ts` states both cases, and the `truncate` bound, against the real slice-ansi. The suite imports `random-item` and, through `tokenize-ansi.js`, `ansi-styles` and `is-fullwidth-code-point` — all three in `suiteDeps`, the committed `node_modules/random-item` having been deleted by this re-vendor exactly as wrap-ansi's `has-ansi` was. `slice links`, the case 7 marked `test.failing()` and `linegauge` passed, is an ordinary passing case in 9: the incumbent learned to round-trip `OSC 8`.",
  },
  {
    // `linegauge/cli-truncate`'s grader (`graded-override-targets` R5). linegauge's README said
    // its truncation was "checked case by case against `cli-truncate` in `truncate.test.ts`":
    // honest, and no number. The suite is one file beside the implementation, and it imports
    // `string-width` by name to measure what it asserts.
    name: 'cli-truncate',
    repo: 'https://github.com/sindresorhus/cli-truncate',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '/cli-truncate', reexportDefault: true, control: 'cli-truncate' }],
    suiteDeps: ['cli-truncate@6.2.1', 'string-width@8.3.0'],
    surfaceFiles: ['index.d.ts', 'index.js'],
    // Stryker disable next-line StringLiteral: graded in another process: the compat ratchet's run and its `--control` run read this row against `baseline/cli-truncate.json`, and a runner other than `node:test` cannot run the suite at all — the control read 0 under ava.
    runner: 'node:test',
    target: 'linegauge',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored 2026-12-21 at 6.2.1: `linegauge/cli-truncate` 26 / 26 against a control of 26 / 26.** Nine cases are new and one changed: the mark is cut to a budget it does not fit, `space` applies with `preferTruncationOnSpace`, a break that leaves only blank text is refused, and colon-form SGR is one style. **Re-vendored 2026-11-01 at 6.2.0 (burgee#1393): `linegauge/cli-truncate` 17 / 17 against a control of 17 / 17 (D-20261101-upstream-issues-2026-11-01).** 6.2.0 moved the suite from ava to `node --test`, renamed three cases and added five, all on `preferTruncationOnSpace`: the space is found by terminal column over the visible text, not by UTF-16 index over the raw string, so a style, a wide character or a zero-width one before the break no longer moves the search, and the text after the mark drops its leading spaces instead of being `trim()`med — which took its trailing spaces and its closing style with it. The façade read 12 / 17 at the re-vendor; it now builds the same column map over `strip` and the shared segmenter, and `cli-truncate.test.ts` holds it byte-equal to the installed 6.2.0 over 2,970 inputs, five new texts among them, which fail on the unported source. **Graded 2026-10-11 at 6.1.1: `linegauge/cli-truncate` 12 / 12 against a control of 12 / 12.** Before the façade the target run reported `target not built yet: linegauge/cli-truncate`. The façade is cli-truncate's arithmetic over linegauge's `slice` and `width`, and `cli-truncate.test.ts` holds it byte-equal to the installed incumbent over 1,980 inputs. `linegauge/truncate` stays the family's API, with a different rule at the edges.",
  },
  {
    // `linegauge/widest-line`'s grader (`graded-override-targets` R6): one case, three
    // assertions, and ava counts the case.
    name: 'widest-line',
    repo: 'https://github.com/sindresorhus/widest-line',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '/widest-line', reexportDefault: true, control: 'widest-line' }],
    suiteDeps: ['widest-line@6.0.0'],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    target: 'linegauge',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Graded 2026-10-11 at 6.0.0: `linegauge/widest-line` 1 / 1 against a control of 1 / 1.** The suite is one case of three assertions, and ava counts the case. Before the façade the target run reported `target not built yet: linegauge/widest-line`.",
  },
  {
    // seniority's two incumbents (PLAN 2.2–2.13, `seniority/spec.md` R10).
    //
    // `cosmiconfig` is the one the root export is graded against: R8 says the default export
    // matches cosmiconfig's exactly, so its own suite is the only thing that can hold that
    // claim to cosmiconfig's definition of it rather than ours.
    //
    // `test/util.ts` is a helper, not a test — `TempDir`, which ten of the eleven files
    // import as `'./util'`. `copySiblings` looks for a file at that exact name and TypeScript
    // writes it with an extension, so the sibling is never found and every file that imports
    // it fails to load. `extraDirs: ['test']` is the way to bring it: the copy runs before
    // `copyTests`, which then overwrites each `*.test.ts` with its rewritten form and leaves
    // the helper alone. It is not the field's original purpose (yargs uses it for `locales`),
    // and it is the only mechanism here that moves a non-test file into the suite.
    name: 'cosmiconfig',
    repo: 'https://github.com/cosmiconfig/cosmiconfig',
    testDir: 'test',
    testGlob: '*.test.ts',
    internalDir: 'src',
    imports: [{ upstream: '../src', subpath: '', reexportDefault: false }],
    // One *file*, not a directory: `cpSync(…, { recursive: true })` copies either, and this
    // is the narrowest thing that works. Copying the whole `test/` directory also brings
    // `test/tsconfig.json`, which vite's oxc transform reads and then dies on —
    // `[TSCONFIG_ERROR] Failed to load tsconfig ''`, all nine files, measured — because it
    // `extends` a base outside the copy and declares a project `reference` to a directory
    // that is not vendored. Vendoring the base alongside does not help; not vendoring the
    // tsconfig at all does.
    extraDirs: ['test/util.ts'],
    // Installed into `vendor/cosmiconfig/node_modules` by the oracle itself on a clean
    // checkout, never into this workspace's manifest or lockfile. All three are what the
    // *suite* reaches for by name: `cosmiconfig` for the control, `env-paths` and
    // `parent-module` because two of its files import them directly. Pinned exactly, because
    // the hoisted copies are a different answer — measured 2026-09-15, the workspace resolves
    // `cosmiconfig` at 9.0.2 (through @commitlint/load) and `parent-module` at 1.0.1 against
    // the 3.x this suite was written for, so a control without these grades the 10.0.1 suite
    // against 9.0.2 and calls the difference incompatibility.
    suiteDeps: ['cosmiconfig@10.0.1', 'env-paths@2.2.1', 'parent-module@3.2.0'],
    surfaceFiles: ['src/index.ts', 'src/types.ts'],
    controlFailures: {
      count: 1,
      why: "`index.test.ts` imports `'../src/index.js'` — cosmiconfig's own entry module, by path — in addition to the public entry, and `vi.mock`s `../src/Explorer` and `../src/ExplorerSync` to assert the CONSTRUCTOR ARGUMENTS the entry passes them. The vendor step generates a shim for every internal specifier the suite names, but `../src/index.js` is the host's public entry reached by an internal path, so no shim is written and the file fails to load. That is one graded case, and it fails identically for the control and for the target: it is the harness's file-layout assumption, not a property of either implementation. This is the C4 shape `seniority/spec.md` finding 4 left open, decided here — the fix is in `vendor.ts`'s internal-shim discovery, which is the harness lane's file, and until it lands the honest form is a named allowance of exactly one rather than an unexplained 240.",
    },
    conditionalCases: {
      count: 2,
      only: ['linux'],
      passing: 2,
      why: "`search-strategies.test.ts` wraps its `global › finds config in OS default directory (XDG)` describe in `if (process.platform === 'linux')`, so its two cases — `async` and `sync` — are **not registered at all** anywhere else. The suite is 241 cases on darwin and 243 on ubuntu, and that is the whole of the difference: no other conditional construct exists in the nine files (`process.platform`, `os.platform`, `describe.each`, `skipIf` and `runIf` return exactly this one hit). The reference is the ubuntu 243, because the reference has to be the full suite or the number means less on the machine that has more. Both pass against cosmiconfig and, since 2026-09-30, against seniority: its global search reads `XDG_CONFIG_HOME` (and `APPDATA` on Windows) as `env-paths` does, through `runtime.ts` (D-20260930-seniority-xdg-config-home). Until then it derived the directory from the home directory alone, failed both, and they were counted against it on every platform rather than excluded — excluding them would have raised the published rate from 76.5% to 77.2% by dropping two cases it lost. They are declared `passing: 2` now for the same reason: a darwin run credits exactly the two it cannot register, and no more.",
    },
    // Upstream's own `vite.config.ts` sets both, and its suite depends on them. Measured
    // 2026-09-14 and again 2026-09-15: without them 28 cases in
    // `successful-directories.test.ts` fail on a `readFileSync` spy that still holds the
    // previous case's calls (`expected [ …(28) ] to deeply equal [ …(19) ]`), and the
    // control reads 210 / 241 instead of 240 / 241. Those 28 were harness noise inside a
    // published compatibility rate — the exact class of error the oracle exists to keep
    // out of the number.
    vitestConfig: {
      restoreMocks: true,
      mockReset: true,
      // A published rate must not read the machine it ran on. Measured 2026-09-15: three
      // oracle runs of the *unchanged control* — real cosmiconfig against its own suite —
      // read 240, 238 and 231 while other work was running on the same laptop, and a direct
      // `vitest run` over the same nine files read 240 / 240 every time. The difference is
      // vitest's 5 s default per test against cases that walk and stat a temp tree: under
      // load some of them cross it. Thirty seconds is far past anything this suite needs
      // when the machine is idle, and it touches no assertion — the same shape as the
      // ambient-colour finding already recorded in `run.ts`, and the reason `timeoutMs`
      // exists for the mocha arm.
      testTimeout: 30_000,
      hookTimeout: 30_000,
    },
    runner: 'vitest',
    target: 'seniority',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Level on ubuntu 2026-09-30: 242 / 243, the control's 242 / 243** (D-20260930-seniority-xdg-config-home). The linux-only XDG pair in `conditionalCases` passes: the global search reads `XDG_CONFIG_HOME` as `env-paths` does, through `runtime.ts`. The one left is `index.test.ts` in `controlFailures`, which the control fails too. On darwin, where the pair is not registered, both read 240 / 243 and the ratchet credits the declared two. Earlier the same day: **240 / 243 against a control of 240 published** (D-20260930-seniority-yaml) — the 54 YAML cases passed with `seniority/yaml`, and the XDG pair was still lost on linux, where the control reached 242. The history, kept as written: activated 2026-09-16; **the gap re-attributed mechanically 2026-09-20 and unchanged at 186 / 243, 76.5%**. The 57 this row is short of its reference are, case for case: **54 the missing YAML parser**, **1** the `index.test.ts` shim gap in `controlFailures`, and **2** the linux-only XDG pair in `conditionalCases`. That split used to be a reading of the fixture files; it is now a count of the raw TAP — every one of the 54 carries `no YAML parser` (a `LoaderError` from `loadYaml`) in its diagnostic body, and the 55th failing entry is `index.test.ts` and carries no such message. Which means there is nothing else in this row: no behavioural divergence hiding inside the number, and no route to a higher one that is not `js-yaml` or a parser written to replace it. That is constraint 3 — no format parser bundled, 747 M/wk of them deliberately not taken — so the ceiling here is a **product decision, not a defect**, and moving it is an identity call rather than an implementation one. The largest single block is `import.test.ts`, all 22 of it: `$import` is exercised entirely over `.yml` fixtures, so the feature is built and reachable and the suite cannot see it. Activated 2026-09-16, and **corrected the same day for a denominator that read the machine**. The reference is the ubuntu suite's 243, not darwin's 241 — see `conditionalCases` for the two-case difference and for why they are counted rather than subtracted. So: target `seniority` **186 / 243, 76.5%** on every platform, control **240 of the 241 darwin registers** and 242 of 243 on ubuntu, against an allowance of 1 and a declared two-case shortfall off linux. Both reproduced on a clean vendored directory (`rm -rf vendor/cosmiconfig/node_modules` before each). The row as first committed read 77.2% from darwin and measured 76.5% on ubuntu for the same commit, which `compat:page --check` caught on PR #338. The one reason this row stayed `planned` was the `installSuiteDeps` line below, and it is fixed: the check now compares the installed version *and its location* against the pin. The history: Measured 2026-09-15 (PLAN 3.2) and NOT activated — for one reason, and it is a line in `run.ts` rather than anything about either implementation. Target `seniority` grades **186 / 241, 77.2%**, reproducible on a clean checkout with nothing installed beside the suite (verified by removing `vendor/cosmiconfig/node_modules` and re-running). Control grades **240 / 241, 99.6%** — up from 210 / 241 once `vitestConfig` carried upstream's own `restoreMocks`/`mockReset`, measured before and after — but only when the `suiteDeps` pins are actually installed. They are not, on a clean checkout: `installSuiteDeps` skips a package that `resolvesFrom` the vendored directory **by name**, and this workspace hoists `cosmiconfig` at 9.0.2 (through @commitlint/load) and `parent-module` at 1.0.1. So the install never ran, the 10.0.1 suite was graded against 9.0.2, and the control read **234 / 241** — seven failures against an allowance of one. A control below its own reference must not publish a rate, so the row did not. `unsatisfiedPins` in `run.ts` is the fix and its doc comment carries the measurement; the second half of that comment is a second wrong answer the same door let through, found while activating `rc`."
  },
  {
    // seniority's third incumbent, and the one that grades the *claim* rather than the API:
    // `lilconfig` describes itself as "a zero-dependency alternative to cosmiconfig", which is
    // seniority's own sentence, so its suite is the nearest thing to an adversarial reading of
    // R8. Its last case — `npm package api › exports the same things as cosmiconfig` — is
    // literally that comparison, run against the real `cosmiconfig` beside it.
    //
    // ## Two public specifiers for one entry, and why both are listed
    //
    // The suite reaches the library twice and spells it differently: `require('..')` at the
    // top of the file, and `require('../index')` inside the last case. Both name the same
    // module and only the first is the package root, so both are declared and both are
    // rewritten to a generated shim. Leaving the second alone would point it at
    // `vendor/lilconfig/src/index`, a file the vendor step deliberately does not copy, and
    // the file would fail to load — a rewrite gap reading as a compatibility failure.
    //
    // ## Its tests live under `src/`, which is the thing to know before re-vendoring
    //
    // upstream files the suite at `src/spec/`, so `testDir` puts the vendored copy at
    // `vendor/lilconfig/src/spec/`. `packages/compat-oracle/.gitignore` used to ignore
    // `vendor/*/src/` outright — a blanket rule for the generated internal shims — and that
    // rule would have swallowed this entire suite: gitignored, never committed, and on CI
    // "not vendored" rather than a number. The rule now names the two hosts that actually
    // file internals there, and `vendored-suite.test.ts` goes red if a third ever needs one.
    name: 'lilconfig',
    repo: 'https://github.com/antonk52/lilconfig',
    testDir: 'src/spec',
    testGlob: '*.spec.js',
    imports: [
      { upstream: '..', subpath: '/lilconfig', reexportDefault: false, control: 'lilconfig' },
      { upstream: '../index', subpath: '/lilconfig', reexportDefault: false, control: 'lilconfig' },
    ],
    // All three are what the *suite* reaches for by name, pinned exactly to what upstream's
    // own manifest declares at this release: the incumbent for the control, `cosmiconfig`
    // because the parity case compares against the real one, and `typescript` because the
    // ts-loader cases transpile through `transpileModule`. `cosmiconfig` is pinned at the 8.x
    // upstream tested against and *not* at the 9.0.2 this workspace hoists — a parity case
    // compared against a different major is measuring the wrong disagreement.
    suiteDeps: ['lilconfig@3.1.5', 'cosmiconfig@8.3.6', 'typescript@5.9.3'],
    surfaceFiles: ['src/index.d.ts', 'src/index.js'],
    // **Seven cases that assert nothing, for anybody.** Each writes
    // `expect(promise).rejects.toThrowError(…)` with no `await`, so the assertion is a
    // promise nobody waits for and the case ends before it settles. jest 29 lets that pass
    // silently — which is how upstream ships them green — and vitest 5 turns it into an
    // error naming the missing `await`. Counting them against either side would score a
    // *vacuous* case, so they are subtracted from the number rather than allowed: an
    // allowance says "this failed and we know why", and the honest statement here is "this
    // measured nothing". `requireMatch` makes the control refuse an exclusion that stops
    // matching, so a reworded title cannot turn this into a silent seven-case discount, and
    // they remain in the raw TAP.
    excludes: [
      { match: '> options > packageProp > string[] with null in the middle > async', why: "Un-awaited `expect(…).rejects.toThrowError`: the assertion never settles before the case ends, so it passes vacuously under jest and errors under vitest 5. Its `> sync` sibling asserts the same thing synchronously and is gated." },
      { match: '> lilconfig > when to throw > non existing file', why: "Un-awaited `expect(…).rejects.toThrowError`, twice — once against lilconfig, once against cosmiconfig. The `lilconfigSync` case of the same name is synchronous, real, and gated." },
      { match: '> lilconfig > when to throw > throws for invalid json', why: 'Un-awaited `expect(…).rejects.toThrowError`. The `lilconfigSync` case of the same name is gated.' },
      { match: '> lilconfig > when to throw > throws for provided filepath that does not exist', why: 'Un-awaited `expect(…).rejects.toThrowError`. The `lilconfigSync` case of the same name is gated.' },
      { match: '> lilconfig > when to throw > no loader specified for the search place', why: 'Un-awaited `expect(…).rejects.toThrowError`. The `lilconfigSync` case of the same name is gated.' },
      { match: '> lilconfig > when to throw > loader is not a function', why: 'Un-awaited `expect(…).rejects.toThrowError`. The `lilconfigSync` case of the same name is gated.' },
      { match: '> lilconfig > when to throw > throws for empty strings passed to load', why: 'Un-awaited `expect(…).rejects.toThrowError`. The `lilconfigSync` case of the same name is gated.' },
    ],
    conditionalCases: {
      count: 2,
      notOn: ['win32'],
      why: "`default for searchFrom till root directory` and `searches root directory correctly`, each wrapped in `if (process.platform !== 'win32')` because both assert an `fs` call list rooted at `/`. They are the only conditional construct in the file — the `isNodeV20orNewer` branches pick an expected *message* and never add or drop a case, and this repository is Node 24 only. So the count does not move between darwin and ubuntu, which is why the reference is 77 on both and no number here changes. It is declared anyway: without it a Windows contributor's control registers 75 of 77 and goes red for doing exactly what the suite told it to, and finding that on their machine is worse than writing it here.",
    },
    runner: 'vitest',
    target: 'seniority',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored at 3.1.5 on 2026-11-12 (burgee#1523; D-20261112-upstream-issues-2026-11-12): 81 / 81 against a control of 81 / 81, level.** 3.1.5 resolves a relative `searchFrom` and `stopDir` against the cwd. `seniority` read 77 / 81 until it did the same, red first in `lilconfig.test.ts`. **2026-10-19: re-vendored at 3.1.4 (#1106; D-20261019-revendor-execa-dotenv-lilconfig): 77 / 77, control 77 / 77, unchanged.** 3.1.4's one behaviour change — its JSON loader drops a leading byte-order mark — is graded only in `old-node-tests.uvu.js`, which `testGlob` does not run; `seniority/lilconfig` ports it anyway and holds it in its own unit cases. `typescript` moved 5.3.3 -> 5.9.3 with upstream's range. **2026-09-23: 67 / 77 -> 77 / 77, control 67 -> 77, and all ten were the harness.** The `controlFailures` allowance of ten is gone because nothing is left for it to excuse. Two harness fixes, both jest semantics rather than leniency: `jest.mock('fs', factory)` of a *builtin* now writes the factory's values onto the one shared `fs` object and syncs ESM importers, because vitest's mocking never reaches `require()` and the suite's spies were the real functions (eight cases); and a generated `jest-hoist` transform moves `jest.mock(…)` to the top of the file as babel-plugin-jest-hoist does, because lilconfig captures `fs.promises.readFile` at load and the mock used to run after it (the last two, `options > cache > … > async load()`). The target passed those two before the hoist, which is the one behavioural difference this row shows: seniority reads `fs.promises.readFile` at call time. Vendored and activated 2026-09-16 at 3.1.3 (`v3.1.3` -> commit 77d7186c). Control **67 / 77** against a declared allowance of 10; target **67 / 77, 87.0%** as of 2026-09-20 — the same number as the control, which is this row's ceiling and it is reached. **It was 0 / 77 until the target stopped being a package root**, and the reason is D-006 in one line of TAP repeated seventy-seven times: `TypeError: lilconfigSync is not a function`. seniority's root export is cosmiconfig's surface (R8), so pointing this suite at it measured the *absence* of a lilconfig façade rather than a partial one. `packages/seniority/src/lilconfig.ts` is that façade and `imports[].subpath` is now `/lilconfig` with `control: 'lilconfig'` — the `dotenv` / `restore-cursor` / `exit-hook` shape, where the target stays the package root and the import composes the subpath. **The root could not have carried it**, and that is worth stating because it is not a style preference: the suite's last case, `npm package api > exports the same things as cosmiconfig`, reads `Object.keys()` of the module it is handed, drops the four factory names and `metaSearchPlaces`, and compares what is left against the real cosmiconfig's. A module exporting both surfaces fails it by construction. The subpath therefore publishes **four runtime names and no more**, locked in `lilconfig.test.ts`. The remaining ten are the declared blind spot below and are exactly the ten the control loses — eight `options > cache` cases plus the two root-directory searches — so no case in this suite now separates `seniority/lilconfig` from `lilconfig`. The denominator is 77 and not 84 because of the seven vacuous cases subtracted above; read it with that paragraph or not at all.",
  },
  {
    // The load-bearing one. `.sdlc/intents/seniority/issues.md` records 20 closed issues at
    // ten reactions or more against dotenv, topped by #89 "Importing dotenv in ES6" at 165 —
    // the largest closed-issue demand signal of any incumbent in this layer.
    name: 'dotenv',
    repo: 'https://github.com/motdotla/dotenv',
    testDir: 'tests',
    // `test-*.js` and not `*.js`: the directory also holds `.env` fixtures and a `types/`
    // subdirectory whose `test.ts` is a `tsc` type-check, not a runnable case.
    testGlob: 'test-*.js',
    // `control` is load-bearing and was missing until the control first ran: without it the
    // control's shim re-exports `${target}${subpath}` — `dotenv/dotenv`, a subpath dotenv's
    // exports map does not have — and the whole suite fails to load. Every host whose
    // façade sits behind a subpath needs it, which is why `restore-cursor` and `exit-hook`
    // carry one.
    imports: [{ upstream: '../lib/main', subpath: '/dotenv', reexportDefault: true, control: 'dotenv' }],
    // Everything the suite reaches for by name, installed into `vendor/dotenv/node_modules`
    // and pinned to what upstream's own lockfile resolves at 18.0.9 — tap 21, and
    // `process-on-spawn`, which `test-config-quiet.js` requires. This is the route the
    // earlier note called closed: it said `tap` "pulls 203 packages and 140 MB, which this
    // repository will not commit beside a suite or put in its lockfile" — both true, and
    // neither is what `suiteDeps` does. They are installed on the first grade of a clean
    // checkout, under a gitignored directory, and touch no manifest and no lockfile.
    // Measured 2026-09-16: 319 packages, 86 MB, once.
    suiteDeps: ['dotenv@18.0.10', 'tap@21.7.4', 'sinon@14.0.1', 'process-on-spawn@1.1.0'],
    // Six files, all of them named individually because `copyTests` copies a *directory*
    // whole and otherwise takes only files the glob matches — and every fixture dotenv reads
    // is a dotfile beside the tests, which no glob of runnable tests can name.
    //
    //   `config.js`  the source-mode preload `test-config-import.js` spawns as
    //                `node -r ./config.js`. It is at the repo root, not under `tests/`, and
    //                it reaches the library through `./lib/main`, which `entries` writes.
    //   `tests/.env…` the five fixtures the suite parses; 18 deleted `.env.vault` with the
    //                vault tests and added `.env.bom`. 17.4.2's list is on `dotenv-17`.
    extraDirs: ['config.js', 'tests/.env', 'tests/.env-multiline', 'tests/.env.bom', 'tests/.env.local', 'tests/.env.multiline'],
    surfaceFiles: ['lib/main.d.ts', 'lib/main.js'],
    // dotenv 18's suite tests the *build*: `dist/index.cjs` is spawned as the `dotenv run`
    // CLI, `dist/config.cjs` is preloaded, and the vendored root `config.js` requires
    // `./lib/main`. The published package ships only `dist/`, so the control's `lib/main`
    // is the bundle too — which is what upstream's `lib/main.js` is bundled into.
    entries: [
      { at: 'dist/index.cjs', control: 'dist/index.cjs', target: '/dotenv', names: DOTENV_NAMES, runs: '/dotenv/cli' },
      // 18.0.10 ships the CLI as its own bundle, `dist/cli.cjs` (its `bin`), and the suite spawns
      // that file where it spawned `dist/index.cjs` (burgee#1516). Without this entry the control
      // read 172 / 199: every spawned `run` failed on a missing module, against dotenv itself.
      // Stryker disable next-line StringLiteral: graded in another process: the compat ratchet's run and its `--control` run read this entry against `baseline/dotenv.json` (198 of 198), and an emptied path moves that count
      { at: 'dist/cli.cjs', control: 'dist/cli.cjs', target: '/dotenv', runs: '/dotenv/cli' },
      { at: 'dist/config.cjs', control: 'dist/config.cjs', target: '/dotenv/config' },
      { at: 'lib/main.js', control: 'dist/index.cjs', target: '/dotenv', names: DOTENV_NAMES },
    ],
    // Upstream's own exports map, less `./package.json`: the spawned programs name `dotenv`,
    // `dotenv/config` and `dotenv/config.js` from the repo root and upstream answers all three
    // by self-reference.
    selfExports: { '.': './dist/index.cjs', './config': './dist/config.cjs', './config.js': './dist/config.cjs' },
    runner: 'tap',
    // The package **root**, with the façade reached through the import's own `/dotenv`
    // subpath — the `restore-cursor` / `exit-hook` shape. It read `seniority/dotenv` while
    // the row was `planned` and nothing ever composed the two: `missingTarget` concatenates
    // them, looked for `seniority/dotenv/dotenv`, and the first real target run reported
    // "target not built yet" for a subpath that exists. A planned row's shape is a guess
    // until a run touches it, which is the same lesson `wrap-ansi`'s note records.
    target: 'seniority',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored at 18.0.10 on 2026-11-12 (burgee#1516; D-20261112-upstream-issues-2026-11-12): `seniority` 198 / 198 against a control of 198 / 198, level.** 18.0.10 ships its CLI as `dist/cli.cjs`, and the suite spawns that file. With no entry for it the control read 172 / 198, and the target 173: every spawned `run` failed on a missing module against dotenv itself. That was the 24-case gap #1514's refresh reported, and it was the harness, not the drop-in. With the entry, the one real gap was `exits when the command dies from a signal Node ignores`: a re-raised SIGPIPE never lands, so `dotenv run` now exits `128 + signal` a second later, as 18.0.10 does. **2026-10-27: re-vendored at 18.0.9 (#1228) and level — `seniority` 197 / 197 against a control of 197 / 197 (D-20261027-revendor-dotenv-execa-inquirer).** 18.0.9's four new titles count four: three pin the `{ fast: true }` scanner against the regex parser, which `seniority` already passed, and one runs `dotenv run` with `DOTENV_PATH` or `DOTENV_CONFIG_PATH` set empty and expects the default `.env`. `seniority/dotenv/cli` read the empty string as a path and failed with `EISDIR`, so the re-vendor read 196 / 197 until it tested the path's truthiness as upstream does. **2026-10-19: re-vendored at 18.0.8 (#1105) and level — `seniority` 193 / 193 against a control of 193 / 193 (D-20261019-revendor-execa-dotenv-lilconfig).** 18.0.8 makes the `{ fast: true }` scanner unquote segments that end at a U+2028 or U+2029 inside an unquoted value, as the regex parser always did (#1073), and types `populate`'s result `string | undefined` (#1074). Its two new test titles count two; the re-vendor read `seniority` 192 / 193 until the scanner change was ported. **2026-10-11: re-vendored at 18.0.7 (#946) and level — `seniority` 191 / 191 against a control of 191 / 191 (D-20261011-revendor-dotenv-18-0-7).** 18.0.7 drops options given as `undefined` before laying them over the `DOTENV_*` defaults (#1070), and `dotenv run` reads a `DOTENV_QUIET` the loaded `.env` sets when neither the flags nor the starting environment said (#1071). Its three new test titles count ten, eight of them one loop of spawned runs; the re-vendor read `seniority` 188 / 191 until both rules were ported. **2026-10-07: re-vendored at 18.0.6 (#844) and level — `seniority` 181 / 181 against a control of 181 / 181.** 18.0.6 reads `populate`'s `override` and `debug` through `parseBoolean` instead of `Boolean` (#1069), so the string `'false'` is off, and adds the two cases that say so; `seniority/dotenv`'s `populate` now reads both through `truthy`, its port of `parseBoolean`. Nothing else in the package moved. **2026-10-06: level at 18.0.5 — `seniority` 179 / 179 against a control of 179 / 179 (D-20261001-seniority-dotenv-vault).** `seniority/dotenv` follows dotenv 18, and `seniority/dotenv/config` and `seniority/dotenv/cli` are the entries the suite spawns; nothing is excluded. The paragraph below is the re-vendor's, when the target read 128 / 179. **2026-10-06: re-vendored at 18.0.5 — control 179 / 179, `seniority` 128 / 179 (D-20261006-flagstaff-boxen-9 records the harness).** dotenv 18.0.0 (2026-09-17) deleted `.env.vault`, `DOTENV_KEY`, `decrypt` and the log-line tips together with the 31 cases that asserted them, and added 42: the `{ fast: true }` character scanner (`test-parse-fast.js`), `DOTENV_*` defaults and their `DOTENV_CONFIG_*` fallbacks (`test-config-options.js`), the `quiet` rules of `config()` and of `dotenv/config` (`test-config-quiet.js`, `test-config-import.js`), and a `dotenv run` command line with signal forwarding (`test-cli.js`, `test-cli-signals.js`). **The suite tests the build, so the row declares it.** It spawns `node dist/index.cjs run …`, preloads `dist/config.cjs`, and runs programs that name `dotenv` and `dotenv/config` from the repo root; `entries` writes those files per run (a link to the incumbent's own file on the control, upstream's `index.js` pointed at the target otherwise) and `selfExports` gives the vendored root dotenv's name so the spawned programs reach whichever is graded. Without them the control was 141 / 179 against dotenv 18 — and against 17.4.2 before the pin moved, which is what PR #794 read as 52 failing. The 51 the target fails are seniority's: it still speaks 17, and the `seniority/dotenv/config` and `seniority/dotenv/cli` subpaths the entries point at are not built yet; that lane brings them. The informational line is **4 / 10 on the control**: `test-config-options.js` loads the private `lib/config-options`, the published package ships only `dist/`, so its six `optionsFromEnv` cases fail against dotenv itself, and its four spawned cases pass. One case, `Windows resolves executables and batch shims with spaces in their paths`, skips itself off win32 on both sides. dotenv 17.4.2 is graded as `dotenv-17` in `PREVIOUS_MAJORS`. The paragraphs below are the 17.4.2 history. **2026-09-23: 80 → 106 / 141 under D-135.** `config()` now defaults `processEnv` to the process's own and `path` to `./.env` through `seniority/src/runtime.ts`, reads through the `fs` and `os` module objects the suite stubs, takes a `URL` or a `~` path, and returns `{ parsed, error }` together as dotenv 17 does. The 35 left: 27 vault/decrypt (declined), 2 dotenvx tips (declined), and 6 that load dotenv's private `lib/*` modules, which the harness maps to the package root. The history below predates this. Activated 2026-09-16; re-measured 2026-09-20 at **80 / 141, 56.7%**, up from 74. Control **141 / 141, 100%**, unchanged — the first row graded through the `tap` arm, one `node <file>` spawn per file with the outputs concatenated. **Four of the six came from the harness declaration, not from this package.** `test-populate.js` opens with `sinon.stub(dotenv, 'parse')` in a top-level `beforeEach`; an ES module namespace is non-extensible with non-configurable properties, so sinon refused with `ES Modules cannot be stubbed`, the hook threw, and all six of that file's cases failed before their first assertion — twelve entries in the raw TAP against the control's plan of six, none of them having reached a `populate` call. Probed directly 2026-09-20: `require` of a shim that `export *`s from the **CJS** incumbent hands back a mutable object (`parse` writable, enumerable, configurable), and the same shim over an ESM target hands back a sealed namespace. The fix is `reexportDefault: true` on this row plus a default export on `seniority/dotenv` carrying the three functions — the `module.exports` name Node's `require()` of an ES module returns whole, which is the mechanism commander's and yargs' CJS fixtures already run on and which this row simply never declared. The control is 141 / 141 with it and was 141 / 141 without it. The other two came from `populate` itself: it validates **`parsed`** and not `processEnv` upstream (the `OBJECT_REQUIRED` message names the wrong argument, and a case asserts that exact string), returns what it set, and logs through `console.log` under `debug`. **The remaining 61 are a ceiling with two named causes and no third.** 26 in `test-config-vault.js` plus 1 in `test-decrypt.js` are `DOTENV_KEY` / `.env.vault`, which dotenv deprecated in favour of dotenvx and this package declines; 31 of `test-config.js`'s 32 and all 3 of `test-config-cli.js` need `config()` to default `processEnv` to `process.env` and `path` to a cwd-relative `.env`, which R11 forbids — read the case list and every one of them asserts `process.env.BASIC` after a bare `config()`. The single case in that file that hands `config` an object of its own, `can write to a different object rather than process.env`, passes. **One thing to read carefully in this row and in any `tap` row after it:** node-tap's plan counts *assertions*, not cases, so the size of the suite depends on which branches ran — the control plans sum to 141 and the target's to 141 now that the populate hook no longer throws (it was 147). `rate()` divides by `max(reference, registered)`, so a target can never score above its own denominator. Three things had to change together when this row was activated and none of them is about dotenv: the arm in `run.ts`; `control: 'dotenv'` on the import, without which the control's shim re-exported the non-existent `dotenv/dotenv`; and `target` reading the package root rather than the subpath it was already composing. The suite's own `tap`, `sinon` and `decache` are `suiteDeps` — 319 packages and 86 MB installed once into a gitignored `vendor/dotenv/node_modules`, in no manifest and no lockfile.",
  },
  {
    // `seniority/find-up`'s grader (`graded-override-targets` R2). Its header called it "the
    // override target for `find-up`" and the README said every path was graded, while no suite
    // held it. find-up 8 runs `ava test/findup.js test/finddown.js`; `helpers.js` beside them
    // is a module the two import, not a test, so the glob names the two files.
    name: 'find-up',
    repo: 'https://github.com/sindresorhus/find-up',
    testDir: 'test',
    testGlob: '{findup,finddown}.js',
    imports: [{ upstream: '../index.js', subpath: '/find-up', reexportDefault: false, control: 'find-up' }],
    // The incumbent for the control, and the two packages the suite imports by name, at what
    // upstream's manifest resolves to at 8.0.0.
    suiteDeps: ['find-up@8.0.0', 'is-path-inside@4.0.0', 'tempy@3.2.0'],
    // The tree the suite walks: `helpers.js` resolves every expected path against the
    // vendored root, and `fixture/` carries the two symlinks the `allowSymlinks` cases read.
    extraDirs: ['fixture'],
    // `directory-link -> .` loops, so it is made per run rather than committed (see `links`).
    links: { 'fixture/directory-link': '.' },
    // Two cases that grade the checkout, not the walk: each asserts the nearest `.git`
    // directory is `<repo root>/.git`, which is true in find-up's own clone and in no vendored
    // copy. Here the walk climbs past the vendored root and finds whichever repository holds
    // it — this one, or nothing in a worktree, whose `.git` is a file. Measured 2026-10-11:
    // they fail against find-up 8.0.0 itself with `/…/burgee/.git` against the expected
    // `/…/vendor/find-up/.git`, and against the target the same way.
    excludes: [
      { match: 'findup › async (dot file)', exact: true, why: "Asserts the nearest `.git` directory is the package's own repository root. A vendored copy has none, so the walk finds whatever repository holds the vendored copy: find-up 8.0.0 fails it here, the same way." },
      { match: 'findup › sync (dot file)', exact: true, why: 'The synchronous twin of `async (dot file)`, with the same expectation of a `.git` at the vendored root, and the same failure against find-up 8.0.0 itself.' },
    ],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    target: 'seniority',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Graded 2026-10-11 at 8.0.0: `seniority/find-up` 104 / 104 against a control of 104 / 104** — level, with the two `.git` cases subtracted by exact title from both. The first target run failed at link time, `does not provide an export named 'findUpStop'`: the subpath then took a required `cwd`, matched any entry by name and returned every name per directory, which is the resolver's walk and not find-up's. It now follows find-up 8 — a file unless `type` says otherwise, the first name per directory, `cwd` from the process through `runtime.ts` when none is given, matcher functions, `findDown` — and `search.ts` keeps the bounded walk config discovery uses.",
  },
  {
    // The first monorepo host. Its key is flat because `@clack/prompts` cannot be a
    // directory name or a baseline filename; `npmName` carries the real one.
    name: 'clack',
    npmName: '@clack/prompts',
    repo: 'https://github.com/bombshell-dev/clack',
    tagPrefix: '@clack/prompts@',
    testDir: 'packages/prompts/test',
    packageDir: 'packages/prompts',
    testGlob: '*.test.ts',
    internalDir: 'src',
    imports: [{ upstream: '../src/index.js', subpath: '', reexportDefault: false }],
    surfaceFiles: ['packages/prompts/src/index.ts'],
    suiteDeps: [
      // The incumbent itself, for the control, at the release the suite comes from.
      '@clack/prompts@1.9.0',
      // Its sibling in the same repo, imported by name from the test files.
      '@clack/core@1.6.0',
      // `memfs` backs the `__mocks__/fs.cjs` the path prompt's tests install, and
      // `vitest-ansi-serializer` is the snapshot serializer upstream's own vitest config
      // declares: without it every `toMatchSnapshot` compares raw escapes against a
      // committed rendering and the whole suite is red for a reason that is not clack's.
      'memfs@4.78.0',
      'vitest-ansi-serializer@0.1.2',
    ],
    // Upstream's own vitest config sets it, and the drawings are the suite: without colour
    // every snapshot differs from the committed one.
    env: { FORCE_COLOR: '1' },
    vitestConfig: { snapshotSerializers: ['vitest-ansi-serializer'] },
    // `path.test.ts` calls `vi.mock('node:fs')` with no factory, which vitest answers from
    // a `__mocks__` directory beside the project root — upstream's `packages/prompts`, not
    // its test dir, so the copy step never saw it. Without it those 30 cases run against
    // the real filesystem and every one of them fails against clack itself.
    extraDirs: ['packages/prompts/__mocks__'],
    // ---------------------------------------------------------------------------------
    // D-001, executed. Seventeen entries, one per file, and every one of them is a file
    // whose cases carry `toMatchSnapshot()`. The other two files of the nineteen —
    // `limit-options.test.ts` and `guide.test.ts` — carry none, and they are the row.
    //
    // **Why the unit is the file.** Counted on 2026-09-20 with `grep -c toMatchSnapshot`
    // over the vendored suite: 289 snapshot assertions across these seventeen, zero across
    // the other two. Excluding case by case would mean 589 entries, each needing its own
    // reason, and the reason would be the same sentence 589 times. It does mean a
    // snapshot-free case sitting inside a snapshot-carrying file is subtracted along with
    // its file, and that error runs in the flattering direction — so it is stated here
    // rather than left for a reader to find.
    //
    // **`summarize()` will accept this, and that was checked before it was written.** It
    // refuses an exclusion it cannot name, and some runners' TAP prints counts with no
    // per-case names (ava's, which is why `ansi-escapes`' ceiling is prose). vitest's
    // `tap-flat` prints one named line per case — verified in the raw TAP of both the
    // control and the target run — so every entry below matches real lines, and
    // `requireMatch` makes the control red the day one of these files is renamed upstream.
    excludes: [
      {
        match: 'test/path.test.ts > ',
        why: "30 cases. Snapshots of the path prompt's frames, **and** the one file in this suite that fails against clack's own published package here: it mocks `node:fs` with `vi.mock('node:fs')` and no factory, which vitest answers from a `__mocks__` directory beside the project root. Upstream's `__mocks__/fs.cjs` is vendored there by `extraDirs` and is still never loaded — measured 2026-09-14 by putting a `console.error` in it and watching it not print under vitest 5.0.0, which upstream's vitest 3.2.4 does load; a `test.alias` for `node:fs` is no better. So those 30 read the real filesystem, list the real `/tmp`, and diff against a memfs snapshot. That was a `controlFailures` allowance of 30 until 2026-09-20 and is now redundant: the file is subtracted as a drawing like the other sixteen, and an allowance that excuses a case nobody counts is a dial, which is the objection `term-img`'s note already records.",
      },
      { match: 'test/autocomplete.test.ts > ', why: '27 cases, 24 snapshot assertions — the autocomplete prompt drawn frame by frame.' },
      { match: 'test/box.test.ts > ', why: '46 cases, 23 snapshot assertions — box borders, padding and title placement, drawn.' },
      { match: 'test/confirm.test.ts > ', why: '24 cases, 12 snapshot assertions — the confirm prompt drawn in each of its states.' },
      { match: 'test/date.test.ts > ', why: '16 cases, 7 snapshot assertions — the date prompt drawn.' },
      { match: 'test/group-multi-select.test.ts > ', why: '42 cases, 21 snapshot assertions — grouped selection drawn.' },
      { match: 'test/log.test.ts > ', why: '32 cases, 16 snapshot assertions — the log symbols and their bars, drawn.' },
      { match: 'test/multi-line.test.ts > ', why: '28 cases, 14 snapshot assertions — the multi-line editor drawn.' },
      { match: 'test/multi-select.test.ts > ', why: '48 cases, 24 snapshot assertions — multi-selection drawn.' },
      { match: 'test/note.test.ts > ', why: '18 cases, 9 snapshot assertions — the note box drawn.' },
      { match: 'test/password.test.ts > ', why: '18 cases, 9 snapshot assertions — the masked prompt drawn.' },
      { match: 'test/progress-bar.test.ts > ', why: '44 cases, 19 snapshot assertions — the progress bar drawn at each fill.' },
      { match: 'test/select-key.test.ts > ', why: '24 cases, 12 snapshot assertions — the key-select prompt drawn.' },
      { match: 'test/select.test.ts > ', why: '40 cases, 20 snapshot assertions — the select prompt drawn.' },
      { match: 'test/spinner.test.ts > ', why: '60 cases, 28 snapshot assertions — spinner frames, drawn.' },
      { match: 'test/task-log.test.ts > ', why: '64 cases, 27 snapshot assertions — the task log drawn as it fills and clears.' },
      { match: 'test/text.test.ts > ', why: '28 cases, 14 snapshot assertions — the text prompt drawn.' },
      // One case, not a file, and by exact title: `guide.test.ts` holds a second case whose
      // title differs only by the word `globally`, and it stays graded (D-20260930).
      {
        match: 'test/guide.test.ts > guide > no prompt renders a guide when withGuide is globally false',
        exact: true,
        why: "One case, not a drawing, and it is excluded because it grades a package other than `@clack/prompts`. The test file itself runs `import { updateSettings } from '@clack/core'`, calls it, and asserts that every prompt reads the module-level state of that sibling package. U6 forbids caique a runtime dependency, so no implementation of ours can see that state (D-152). The same setting through the public name is `updateSettings`, which `@clack/prompts` re-exports and `caique/clack` exports. `packages/caique/src/clack.test.ts` holds all twelve prompts to it. The sibling case `no prompt renders a guide when withGuide is false` stays graded and passes. A program that imports `updateSettings` from `@clack/core` directly still reaches clack's state, not caique's (D-20260930-caique-clack-core-exclusion).",
      },
    ],
    runner: 'vitest',
    target: 'caique/clack',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored at 1.9.0 on 2026-11-12 (burgee#1517; D-20261112-upstream-issues-2026-11-12): 23 / 23 against a control of 23 / 23, level.** 1.9.0 adds `spinner-accessible.test.ts`, which carries no snapshot and so is graded. Its seven cases plus `limit-options`' new one move the reference 16 to 23. `caique/clack` read 18 / 23 until its spinner took the accessible mode (`accessible`, the setting, `ACCESSIBLE`), red first in `clack-output.test.ts`. **2026-09-30: 16 / 17 -> 16 / 16, level with a control of 16 / 16 (D-20260930-caique-clack-core-exclusion).** The pass count did not move. The denominator did: the one case that imports `updateSettings` from `@clack/core` is now excluded by its exact title. It grades the module state of a sibling package, not `@clack/prompts`' contract. The history below predates this. **Read the denominator before the number: this row publishes 16, not 606, and every subtraction is declared above.** Measured 2026-09-08 at 1.8.0 and re-counted 2026-09-20: 289 of the suite's 444 assertions are `toMatchSnapshot()`, in 17 of its 19 files. Those seventeen grade clack's exact drawing, and a façade matching them frame for frame would *be* clack — which caique's design rejects for a stated reason, that clack \"has no static projection to give\" (U3). D-001 chose the `cli-table3` shape over publishing 0 / 606: subtract the drawings as a declared subset with the reason written in. **A named subtraction was possible here and is not possible everywhere** — vitest's `tap-flat` prints one named line per case, so `summarize()` can name what it removes and `requireMatch` makes the control red if a file is renamed upstream; ava's TAP prints counts and no names, which is why `ansi-escapes`' ceiling is prose instead. Control **17 / 17** after the subtraction (576 / 606 before it, the 30 being `path.test.ts`, now excluded as a drawing rather than allowed as a control failure). Target `caique/clack` **16 / 17, 94.1%** since D-152 (2026-09-27; 14 / 17 before it). The two `guide.test.ts` cases that render all twelve of clack's prompts were written off here as \"the drawing\" while `caique/clack` exported only `limitOptions`; they grade that the twelve prompts exist, take clack's options and streams, cancel on escape and draw clack's layout with and without `withGuide`, which is the drop-in, and they pass now that the twelve are built on caique's own keypress loop. **The one case left was a ceiling, not a shortfall, and it is the one excluded since 2026-09-30:** `no prompt renders a guide when withGuide is globally false` calls `updateSettings({ withGuide: false })` **imported from `@clack/core`** and asserts our prompts obey it — module-level state inside a package caique does not depend on and cannot read, so no implementation of ours passes it without taking the dependency U6 forbids. `caique/clack` exports its own `updateSettings`, which its prompts do obey. The row named `caique`, the package root, and measured 0 / 606 until `caique/clack` was built on 2026-09-20; it moved the same day, which is D-007 (never name a façade before it exists) and D-006 (a root can never match an incumbent) in one edit.",
  },
  {
    // `@inquirer/prompts` — the ten prompts a program imports by name, each graded by its own
    // package's suite (`.sdlc/intents/inquirer-prompts-drop-in/`). Before `inquirer-core` on
    // purpose: both rows rewrite `@inquirer/core` to `caique/inquirer`, and the drop-in pair
    // is that row's, so it is the one `migrate-drop-ins-lock.test.ts` keeps when it de-duplicates.
    name: 'inquirer-prompts',
    npmName: '@inquirer/prompts',
    repo: 'https://github.com/SBoudrias/Inquirer.js',
    tagPrefix: '@inquirer/prompts@',
    testDir: 'packages',
    testGlob: '*.vitest.ts',
    // Ten packages, eleven files: `select` keeps its pagination suite beside its own. That
    // file is the pagination suite the intent's R1 asked for under `@inquirer/core` — upstream
    // moved it to `select` with the 2025-05-25 rewrite of `usePagination` (5985e79), and core
    // 12.0.4 ships none (D-20261011-inquirer-pagination-suite-is-selects). 8.7.5 renamed every
    // suite file from `*.test.ts` to `*.vitest.ts`, contents unchanged by the rename
    // (D-20261028-revendor-inquirer-8-7-5).
    suiteFiles: [
      'checkbox/checkbox.vitest.ts',
      'confirm/confirm.vitest.ts',
      'editor/editor.vitest.ts',
      'expand/expand.vitest.ts',
      'input/input.vitest.ts',
      'number/number.vitest.ts',
      'password/password.vitest.ts',
      'rawlist/rawlist.vitest.ts',
      'search/search.vitest.ts',
      'select/test/pagination.vitest.ts',
      'select/test/select.vitest.ts',
    ],
    // Each suite imports its prompt as its package's default; the program imports it by name
    // from `@inquirer/prompts`. `defaultExport` grades that name, read off `@inquirer/prompts`
    // on the control and off `caique/inquirer/prompts` on a target run: the prompts are a
    // subpath of their own, so `caique/inquirer` (`@inquirer/core`'s drop-in) keeps its byte
    // budget (D-20261012-caique-inquirer-prompts-subpath). checkbox's suite also imports
    // `ValidationError` from `@inquirer/core` and asserts the prompt rejects with that class,
    // so the core import moves with it, as it does in a migrated program.
    imports: [
      { upstream: './input/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'input' },
      { upstream: './select/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'select' },
      { upstream: './checkbox/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'checkbox' },
      { upstream: './confirm/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'confirm' },
      { upstream: './password/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'password' },
      { upstream: './number/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'number' },
      { upstream: './expand/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'expand' },
      { upstream: './rawlist/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'rawlist' },
      { upstream: './search/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'search' },
      { upstream: './editor/src/index.ts', subpath: '/prompts', reexportDefault: false, control: '@inquirer/prompts', defaultExport: 'editor' },
      { upstream: '@inquirer/core', subpath: '', reexportDefault: false, control: '@inquirer/core' },
    ],
    surfaceFiles: ['packages/prompts/src/index.ts'],
    suiteDeps: [
      '@inquirer/prompts@8.8.1',
      '@inquirer/core@12.1.1',
      // The ten prompts `@inquirer/prompts` re-exports, at the releases 8.7.5 shipped with
      // (2026-10-27). It asks for each by caret, so unpinned they float to the newest, and a
      // later batch asking for a newer `@inquirer/core` would put a second core under each
      // prompt, beside the one pinned above — as the 2026-10-19 batch did to 8.7.3's 12.0.4.
      // checkbox's suite imports `ValidationError` from the top-level core and asserts the
      // prompt rejects with that class; a prompt built on the nested core rejects with the
      // other one, and the control read 212 / 213 (D-20261019-inquirer-prompts-pins-its-prompts).
      '@inquirer/checkbox@5.3.1',
      '@inquirer/confirm@6.4.1',
      '@inquirer/editor@5.5.0',
      '@inquirer/expand@5.2.1',
      '@inquirer/input@5.2.1',
      '@inquirer/number@4.3.1',
      '@inquirer/password@5.3.1',
      '@inquirer/rawlist@5.4.1',
      '@inquirer/search@4.4.1',
      '@inquirer/select@5.3.1',
      // The harness every file renders through: a headless xterm that asserts the screen.
      '@inquirer/testing@3.4.1',
      // `withResolver`, a promise helper `search.test.ts` imports for itself.
      '@inquirer/type@4.3.1',
      // `editor.test.ts` imports `editAsync` from it to mock it.
      '@inquirer/external-editor@3.1.1',
    ],
    // Upstream runs this suite against its own source, where `@inquirer/editor` is a module of
    // the repository and `vi.mock('@inquirer/external-editor')` reaches its import. Vendored,
    // the control loads the published package from `node_modules`, which vitest externalizes
    // and the mock never reaches: all eleven editor cases opened a real `vi` and the run hung
    // to the oracle's cap (measured 2026-10-11, 213 / 224). Inlining the two packages that
    // stand between the suite and the mocked module gives the control upstream's conditions
    // back, 224 / 224. Harness,
    // not leniency: no assertion is touched, and a target run inlines nothing of ours.
    vitestConfig: { server: { deps: { inline: ['@inquirer/prompts', '@inquirer/editor'] } } },
    // The editor cases are excluded below, and on a target run they still execute: a prompt
    // that launches `$EDITOR` there must not open a real one on the grading machine and wait
    // for it. `true` exits at once on every runner the oracle uses, so those cases fail fast.
    env: { EDITOR: 'true', VISUAL: 'true' },
    // Every case in `editor.vitest.ts` asserts on `editAsync`, the mock of `@inquirer/external-editor`
    // the suite installs — what it was called with and how often — and answers the prompt only
    // through that mock. That is a module caique does not import and may not (U6, zero runtime
    // dependencies), so no implementation of ours can be seen by these assertions: the
    // D-20260930-caique-clack-core-exclusion class, excluded by exact title, never by file.
    excludes: [
      ...[
        'open editor after pressing enter',
        'accepts explicit undefined as default',
        'open editor immediately',
        'allow setting a default value & postfix',
        'allow setting temp file options',
        'handles validation',
        'clear value on failed validation',
        'goes back to default value on failed validation',
        'surfaces external-editor errors',
        'displays custom waitingMessage',
        'displays custom loadingMessage',
        // 8.7.4: answers through `editorAction`, the same mock, and counts `editAsync` calls.
        'ignores keypresses while validation is running',
        // 8.8.1: four more, each answering through `editorAction` and counting `editAsync` calls.
        'displays custom validationError',
        'keeps the process alive when a validate throw races EOF',
        'keeps the user edits when validate throws',
        'goes back to the default value when validate throws in clear mode',
      ].map((title) => ({
        match: `packages/editor/editor.vitest.ts > editor prompt > ${title}`,
        exact: true,
        why: "Asserts on, and answers through, `vi.mock('@inquirer/external-editor')`'s `editAsync` — a module of the incumbent's tree that `caique/inquirer` does not import (caique takes no dependency outside the burgee family, U6), so the mock can neither observe nor drive any implementation of ours. Excluded for both sides by exact title (D-20261011-inquirer-prompts-editor-mock).",
      })),
    ],
    runner: 'vitest',
    target: 'caique/inquirer',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored at 8.8.1 on 2026-11-23 (D-20261123-revendor-inquirer-prompts-8-8-1): 290 / 290 against a control of 290 / 290, level.** 8.8.1 adds 62 cases and renames one, and `caique/inquirer/prompts` read 245 / 290 until the behaviours were ported, held in `inquirer-release-8-8-1.test.ts`: a refused answer stays in readline's line to edit (expand, rawlist, search), keys typed during an async validation are dropped (input, number, password, search), an arrow pick lands in the line (rawlist, search), number takes plain decimals only, confirm matches whole keywords and the built-in y/n before prefixes and shows whole graphemes, checkbox names a digit on a disabled choice and clears its error on a shortcut, a failed search empties and recovers, and the screen writes a typed Tab as a tab. Four new editor cases answer through the `editAsync` mock and are excluded with the other twelve. `suiteDeps` moved to 8.8.1's ten prompts, core 12.1.1, testing 3.4.1, type 4.3.1 and external-editor 3.1.1. **Re-vendored at 8.8.0 on 2026-11-12 (burgee#1526; D-20261112-upstream-issues-2026-11-12): 228 / 228 against a control of 228 / 228, level.** The ten prompts are pinned at the releases 8.8.0 shipped with. `caique/inquirer` read 224 / 228 until three changes were ported, red first in `inquirer-release-8-8.test.ts`: number calls `validate` with `undefined` for an empty optional answer, select takes an index only from plain digits, and rawlist takes one only from digits around their whitespace. **2026-10-28: re-vendored at 8.7.5 (#1296) and level — `caique/inquirer/prompts` 222 / 222 against a control of 222 / 222 (D-20261028-revendor-inquirer-8-7-5).** 8.7.5 renames every suite file `*.test.ts` -> `*.vitest.ts`, so `suiteFiles`, `testGlob` and the editor exclusions follow the new names, and adds one title: `password` keeps the space after its message while the mask has nothing to draw. The re-vendor read 221 / 222 until `password` joined its parts unfiltered, as `@inquirer/password` 5.2.5 does, ported. `suiteDeps` moved to 8.7.5's ten prompts, core 12.0.6, testing 3.3.16, type 4.2.1 and external-editor 3.0.7, and `depsBefore` with them; the vendored tree holds one `@inquirer/core`. **2026-10-27: re-vendored at 8.7.4 (#1193, #1224) and level — `caique/inquirer/prompts` 221 / 221 against a control of 221 / 221 (D-20261027-revendor-dotenv-execa-inquirer).** 8.7.4 adds nine titles: six for `checkbox` while an async `validate` is pending, two for `number` reading whitespace-only input as empty, and one for `editor`, which answers through the `editAsync` mock and is excluded with the other eleven. The re-vendor read 216 / 221 until `checkbox` ignored keys while it validates and `number` trimmed the line, both ported. `suiteDeps` moved to 8.7.4's ten prompts, core 12.0.5 and testing 3.3.15, and `depsBefore` with them. **2026-10-12 (R1, R3 of inquirer-prompts-drop-in): `caique/inquirer/prompts` 100 / 213, control 213 / 213** — `select` (its own 42 cases and its pagination suite's 10) and `checkbox` (48) level over `usePagination`; `input`, `confirm`, `password`, `number`, `expand`, `rawlist` and `search` are not built yet, and fail with `prompt is not a function`. **Vendored 2026-10-11 at 8.7.3 (R2 of inquirer-prompts-drop-in): control 213 / 213, target `caique/inquirer` 0 / 213.** Eleven files, 224 cases, of which `editor.test.ts`'s eleven are excluded above. Every target case fails with `prompt is not a function`: `caique/inquirer` exports `@inquirer/core`'s surface and none of the ten prompts yet. The table of imports and counts this design is read from is in `.sdlc/intents/inquirer-prompts-drop-in/spec.md`.",
  },
  {
    // 2.16: the testable unit of the inquirer monorepo, and the decision that came with it.
    //
    // `inquirer` the package is 34.3M/wk of the *legacy* API and its tarball ships no
    // tests at all, so there is nothing there to grade. The repo's testable units are
    // `@inquirer/core` — one file, `packages/core/core.test.ts`, 41 cases, and the only
    // one that grades the prompt *loop* rather than a drawing — and `@inquirer/prompts`,
    // 28.8M/wk, which is the API a new CLI writes against and the one caique's design
    // mirrors. So: grade core, and name `@inquirer/prompts` as the compatibility target in
    // caique's README. `inquirer@8` legacy is out of scope, and caique's design says so.
    name: 'inquirer-core',
    npmName: '@inquirer/core',
    repo: 'https://github.com/SBoudrias/Inquirer.js',
    tagPrefix: '@inquirer/core@',
    testDir: 'packages/core',
    packageDir: 'packages/core',
    // The suite is one file beside the implementation, like ora's and string-width's, so
    // the glob names the file rather than a directory.
    testGlob: 'core.vitest.ts',
    internalDir: 'src',
    imports: [{ upstream: './src/index.ts', subpath: '', reexportDefault: false }],
    surfaceFiles: ['packages/core/src/index.ts'],
    suiteDeps: [
      '@inquirer/core@12.1.1',
      '@inquirer/ansi@2.1.1',
      // The harness the suite renders through: a headless xterm that asserts the screen,
      // not the bytes. Same shape as log-update's `terminal.js`.
      '@inquirer/testing@3.4.1',
    ],
    runner: 'vitest',
    target: 'caique/inquirer',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored at 12.1.1 on 2026-11-23 (D-20261123-revendor-inquirer-core-12-1-1): 47 / 47 against a control of 47 / 47, level at the re-vendor.** The suite moved one assertion; the three behaviours 12.1.1 changed (Ctrl+D rejecting on a TTY, a deferred paint of effect-set state, the right edge measured in columns) are graded by none of it, and are held to literals in `caique/src/inquirer-release-12-1-1.test.ts`. **Re-vendored at 12.1.0 on 2026-11-12 (burgee#1527; D-20261112-upstream-issues-2026-11-12): 47 / 47 against a control of 47 / 47, level.** `makeTheme` keeps the default for a key set to `undefined`. `caique/inquirer` read 46 / 47 until it did, red first. **2026-10-28: re-vendored at 12.0.6 (#1295) and level — 46 / 46, control 46 / 46 (D-20261028-revendor-inquirer-8-7-5).** 12.0.6 renames the suite `core.vitest.ts` and splits the buffered-keypress case in two: keys buffered before the prompt are still dropped on a TTY, and input already piped into a non-TTY stdin is now read. `caique/inquirer` deferred the first render for every modern readable and dropped the piped answer, so the re-vendor read 45 / 46 until it deferred only for a TTY, as upstream does. **2026-10-27: re-vendored at 12.0.5 (#1194) and level — 45 / 45, control 45 / 45 (D-20261027-revendor-dotenv-execa-inquirer).** 12.0.5's four `settlement:` cases settle a prompt before its deferred first render; three failed against `caique/inquirer`, which still ran that render after a cancel or an abort and left readline listening on the input. The render is now a cleanup of the prompt, as upstream's is. **Re-vendored 2026-10-06 at 12.0.4: 41 / 41, control 41 / 41**, the suite unchanged from 12.0.3. PR #794 recorded it `tag: null` because the vendor step refused every `@scope/pkg@x` tag as unsafe and cloned the default branch; that branch happened to be 12.0.4. Activated 2026-09-20 at **41 / 41, 100.0%**, control **41 / 41**. The row moved from the package root `caique` (0 / 41) to the drop-in subpath `caique/inquirer` the same day the subpath was built, which is D-006 and D-007 in one edit: every row at 100% names a dedicated façade and every row at zero names a root, and a façade may not be named before it exists. **The 41 are a loop, not a drawing, and that is why they were reachable.** `@inquirer/testing` renders through a headless xterm and asserts the screen, so what is graded is hooks keeping their place across re-renders, keypresses that stop the instant a prompt settles, a `useEffect` cleanup that throws superseding the answer it was about to give, and an already-aborted signal still restoring the cursor — behaviours a second implementation can share. Contrast `clack`'s row directly below, where 289 of 444 assertions snapshot the incumbent's exact frames. **Three things had to be right that no amount of reading the API would have told us**, and each is a case: `AsyncResource.bind` on every setter and every keypress handler, without which a `setState` called from an `EventEmitter` listener registered inside an effect finds no hook store; the first render deferred by one `setImmediate` **only** when the input has `readableFlowing`, which is how a keystroke typed before the prompt existed is discarded rather than answered (upstream issue #1303); and `createPrompt`'s caller file captured at construction through `Error.prepareStackTrace`, because the error a render function gets for returning nothing names that file and the case snapshots it. The façade reaches `closeout/exit-hook` and `linegauge/wrap` and nothing else — both published from this repository, both declared in `packages/caique/package.json`, and `weight.test.ts` is what enforces that. `@inquirer/core`'s `usePagination` is not touched by this suite; it is built in `caique/src/inquirer-pagination.ts` and graded by `select`'s pagination suite in the `inquirer-prompts` row (D-20261011-inquirer-pagination-suite-is-selects).",
  },
  {
    name: 'meow',
    repo: 'https://github.com/sindresorhus/meow',
    testDir: 'test',
    testGlob: '*.js',
    // Two spellings, because meow's suite reaches the library two ways: most files import
    // the source, and `build.js` and one flags file import the built bundle — which is what
    // meow actually publishes (`exports.default` is `./build/index.js`).
    imports: [
      { upstream: '../source/index.js', subpath: '', reexportDefault: true },
      { upstream: '../build/index.js', subpath: '', reexportDefault: true },
    ],
    suiteDeps: ['meow@14.1.0', 'ava@6.4.1', 'common-tags@2.0.0-alpha.1', 'execa@9.6.1', 'indent-string@5.0.0', 'read-pkg@10.1.0', 'stack-utils@2.0.6'],
    controlFailures: {
      count: 2,
      why: "Two cases no implementation can pass from a vendored copy of meow's tests, and they are one assertion made twice: `build › main` and `test › return object` each `t.like` the result against `pkg: {name: 'meow'}`. `pkg` is the nearest package.json, which is the vendored root, and that root is deliberately `@vendored/meow-suite` (`rootPackage()` — upstream's name would let Node's self-reference resolve `meow` to the root rather than the installed package). It carries upstream's `description` and `version`, which the suite also reads; the name is the one field it cannot. Re-measured 2026-09-27: the control is 146 / 148 and `burgee/meow` fails these two and nothing else. The version of this paragraph from 2026-09-21 named `pkg normalization is lazy` as the second and said `build/index.js` was absent; the control passes the first, and the shim serves the second.",
    },
    ungradedDirs: [
      {
        dir: 'fixtures',
        why: "Twenty-four CLI programs the tests spawn with execa — two thirds of everything under `test/`. ava's own globs exclude them and the harness's walk did not, so ava was handed them as test files and each one that exits non-zero was counted: the row read `# fail 22` beside `# tests 148 / # pass 144`, a summary that disagrees with itself. Ungraded, `test/` is 12 test files.",
      },
    ],
    runner: 'ava',
    target: 'burgee/meow',
    status: 'active',
    note:
      // Kept short on purpose: a `planned` row's note is published verbatim in the
      // compatibility page's table. This row is active now, so the number does the talking
      // and the full account lives in `.sdlc/FINISH-ALL.md` under "meow".
      // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
      "Vendored 2026-09-21 at 14.1.0 and built the same day at 132 / 148. **2026-09-27: target `burgee/meow` 146 / 148, 98.6%, level with a control of 146 / 148** — the two left are the control's own, both `pkg.name` read off the vendored root. 148 cases across 18 graded files; the other 24 files under `test/` are the `fixtures/` CLI programs the tests spawn, pruned by `ungradedDirs`. meow is one function over `yargs-parser`, and burgee already ships its own for `burgee/yargs`, so the façade took nothing new into the tree. The fourteen it closed were meow's own rules read off its `build/`, not the parser: unknown flags are *tokens* the parser sets aside under `unknown-options-as-args`, not parsed keys (so `--no-auto-help` against a declared `noAutoHelp` is known, though the parser also sets `auto-help`); `--help`/`--version` answer only a one-argument command line, declared or not; the help block is meow's trim-newlines-then-redent, which keeps the blank last line a template literal leaves; and the declaration checks it makes before parsing — choices of the wrong type, `flags: null`, `booleanDefault: null`. The rest are `-F` keeping its case, `''` counting as a value for a required flag, and `pkg` normalized lazily in the caller's own object, which needs no `normalize-package-data`.",

  },
  {
    name: 'cac',
    // Stryker disable all: a planned row is never vendored or graded — only its name, status and note are read (compat-page's "Other hosts", locked by hosts-page.test.ts) — so its repository, glob, imports, runner and target describe a run that does not happen
    repo: 'https://github.com/cacjs/cac',
    testDir: 'test',
    testGlob: '*.test.ts',
    imports: [{ upstream: '../src', subpath: '', reexportDefault: false }],
    runner: 'node:test',
    target: 'burgee/cac',
    // Stryker restore all
    status: 'planned',
    note: 'Deferred: 49.4M/wk is almost entirely vite and vitest bundling it, not developers choosing it, so a façade converts few people.',
  },
  {
    name: 'citty',
    // Stryker disable all: a planned row is never vendored or graded — only its name, status and note are read (compat-page's "Other hosts", locked by hosts-page.test.ts) — so its repository, glob, imports, runner and target describe a run that does not happen
    repo: 'https://github.com/unjs/citty',
    testDir: 'test',
    testGlob: '*.test.ts',
    imports: [{ upstream: '../src', subpath: '', reexportDefault: false }],
    runner: 'node:test',
    target: 'burgee/citty',
    // Stryker restore all
    status: 'planned',
    note: 'Deferred for the same reason as cac: nitro and unjs bundle it.',
  },
  {
    name: 'oclif',
    // Stryker disable all: a rejected row is never vendored or graded — only its name, status and note are read (compat-page's "Other hosts", locked by hosts-page.test.ts) — so its repository, glob, imports, runner and target describe a run that does not happen
    repo: 'https://github.com/oclif/core',
    testDir: 'test',
    testGlob: '*.test.ts',
    imports: [{ upstream: '../src/index.ts', subpath: '', reexportDefault: false }],
    runner: 'mocha',
    target: '—',
    // Stryker restore all
    status: 'rejected',
    note: 'Its API is inseparable from its shape: a project layout, a build step and a generator. A façade could not be adopted without adopting the shape that Z1 exists to prevent, and oclif does 10.9M/wk against commander’s 508M, so the shape is also what lost.',
  },
  // ---------------------------------------------------------------------------------------
  // paratext's three incumbents (PLAN 2.2–2.13, `paratext/spec.md` R9). This is the layer
  // with **no demand signal**: `.sdlc/intents/paratext/issues.md` records 2 open issues and 0
  // closed above ten reactions across all three trackers, so nothing here can be justified by
  // "users asked". The compatibility claim rests entirely on these suites, which is why the
  // rows below say what they do *not* measure as loudly as what they do.
  // ---------------------------------------------------------------------------------------
  {
    name: 'ansi-escapes',
    repo: 'https://github.com/sindresorhus/ansi-escapes',
    // One file at the repo root beside the implementation — ora's shape, and the reason the
    // glob names the file: "every `.js` here" would vendor `index.js` and grade it as a test.
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'index.js', 'base.d.ts', 'base.js'],
    runner: 'ava',
    // The entry point that replaces it is the package root: `paratext/spec.md` R8 puts the
    // ansi-escapes-compatible default export in `index.ts`, not behind a subpath. Naming a
    // `paratext/ansi-escapes` façade instead would publish the oracle's `target not built
    // yet` note in place of a number, which is the mistake cli-table3's row is written to
    // stop. Today it is a *measured* zero, and the raw TAP says why in one line.
    target: 'paratext',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-09-23: 1 → 4 / 4 under D-138.** paratext took the CSI half (`csi.ts`, byte-exact with 7.3.0 and checked member by member against it in `ansi-escapes.test.ts`), so the three CSI cases the paragraph below calls a ceiling now pass, and `burgee migrate` rewrites `ansi-escapes` to `paratext`. What follows is the row as it stood before. Vendored 2026-09-14 at 7.3.0 from the tag, never the tarball: `npm pack ansi-escapes && tar tzf ansi-escapes-7.3.0.tgz | grep -c test` is **0**, because its `files` array ships four files and no suite. Control **4 / 4, 100.0%**; target `paratext` **0 / 4**, and the reason is one line of TAP — `SyntaxError: The requested module 'paratext' does not provide an export named 'default'`. That is R8 unbuilt, stated by the host's own suite, which is exactly what design R9 said this row was for (\"it grades R7 and tells us where R8 must match\"). **Its own suite is four tests, and three of them are CSI.** `default export` and `clearTerminal` assert `cursorTo(2, 2)` and the clear sequence, `synchronized output` asserts `ESC [ ? 2026 h/l`; only `named export(s)`, which checks that `setCwd` is the same function object as the default export's member, touches OSC at all. paratext owns OSC and states CSI out of scope, so this row can never legitimately reach 4 / 4 — the ceiling is 1, and a reader who sees 25% must read it as \"the one OSC case\", not as \"a quarter compatible\". The out-of-scope three cannot be recorded as an `excludes` subtraction: ava's TAP prints counts and no per-case names, and `summarize()` refuses an exclusion it cannot name (run.ts). So the ceiling is written here, in prose, and the rate is read with this paragraph or not at all.",
  },
  {
    name: 'terminal-link',
    repo: 'https://github.com/sindresorhus/terminal-link',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true, control: 'terminal-link' }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    // Upstream's own `ava` block, carried into the vendored manifest by `rootPackage()`.
    // Every case mutates `supportsHyperlinks.stdout` / `.stderr` on one shared module object
    // and restores it in `afterEach`; run concurrently the ten cases read each other's writes.
    avaConfig: { serial: true },
    // Both by name, and both at exact pins, installed into `vendor/terminal-link/node_modules`.
    // `supports-hyperlinks` is pinned at the version `terminal-link@5.0.0`'s own `^4.1.0`
    // resolves to, which matters for more than reproducibility: npm dedupes the two to one
    // top-level copy, and the suite's whole method is that the object it mutates is the same
    // object the implementation reads. A nested second copy would make every fallback case
    // read the ambient terminal instead.
    suiteDeps: ['terminal-link@5.0.0', 'supports-hyperlinks@4.5.0'],
    // Exact titles: `stderr` is also a word in three other case titles here.
    excludes: [
      { match: 'main', exact: true, why: "Sets `supportsHyperlinks.stdout = true` on the incumbent's detection module and expects OSC 8 on a headless runner. paratext takes no runtime dependency, so it cannot see an assignment to another package's module object; it answers from the same detection that module computes — graded environment by environment against supports-hyperlinks 4.5.0 in `paratext/src/hyperlinks.test.ts` (A27) — and on that runner the answer is no. The six cases that assign `false` stay graded and pass." },
      { match: 'stderr', exact: true, why: "Sets `supportsHyperlinks.stderr = true` on the incumbent's detection module and expects OSC 8 on a headless runner. paratext takes no runtime dependency, so it cannot see an assignment to another package's module object; it answers from the same detection that module computes — graded environment by environment against supports-hyperlinks 4.5.0 in `paratext/src/hyperlinks.test.ts` (A27) — and on that runner the answer is no. The six cases that assign `false` stay graded and pass." },
    ],
    target: 'paratext/terminal-link',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-09-23: 8 / 10 -> 8 / 8 under A27, and the denominator is what moved, not the pass count.** `main` and `stderr` are excluded by exact title (`stderr` is a word in three other titles, which is why `Exclusion.exact` exists). That exclusion is honest only because the detection it stands in for is now the incumbent's own: `paratext/terminal-link` used paratext's `LINK.when`, which disagreed with `supports-hyperlinks` 4.5.0 in 30 of 55 environments graded in `paratext/src/hyperlinks.test.ts` (no version floors, a yes for Hyper and Terminal.app, no `FORCE_HYPERLINK`, `--no-hyperlink`, `CI` or win32). It now carries upstream's table and agrees in all 55, each asked of the real package in a fresh process. What the paragraph below calls the ceiling still stands; it is now subtracted by name instead of reported as 80%. **2026-09-20: 0 / 10 -> 8 / 10, and the remaining two are a ceiling rather than a gap.** `paratext/terminal-link` now exists as a subpath and the row points at it. It could not be the package root: the root default export is already `ansi-escapes`' object (R8) and `terminal-link`'s default export is a function, and one default cannot be both — the general case D-006 records. The two that stay red are `main` and `stderr`, confirmed by name from the raw TAP, and they are the two cases that set `supportsHyperlinks.stdout = true` (or `.stderr`) and then expect OSC 8. The suite's method is to mutate that module object and have the implementation read it at call time; paratext takes no runtime dependency, so it cannot see the mutation and answers from its own detection, which on a headless runner says no hyperlinks. The six cases that set the flag to **false** agree with us and pass, and the two `isSupported` cases only assert a boolean. Reading `supports-hyperlinks` when it happens to be installed would turn the two green and would be gaming this oracle: it would change what a real caller gets based on what else is in their `node_modules`. So the ceiling is **8 / 10**, and a reader who sees 80% must read it as \"every case that does not require us to see inside another package's module object\". Activated 2026-09-16, vendored at 5.0.0 (`v5.0.0` -> commit 975358c3; the tarball ships no test, like the other two here). Control **10 / 10, 100.0%**; target `paratext` **0 / 10**, and this zero is a finer one than `ansi-escapes`' or `term-img`'s — every one of the ten cases *registers* and fails, eight of them on `TypeError: terminalLink is not a function` and two on `terminalLink.stderr is not a function`. The file loads; there is simply no callable OSC-8 link on `paratext`'s default export yet. **What the earlier note said blocked this row was a root-manifest edit, and that was the wrong of two available routes.** Its objection was exact — the suite's ten cases `import supportsHyperlinks from 'supports-hyperlinks'` and reassign `supportsHyperlinks.stdout` per case, the package is in neither manifest, and `undeclared` really did come back as `['supports-hyperlinks (vendor/terminal-link/test.js)']` — but it is an objection to `vendorDeps`, which leans on the workspace hoist. `suiteDeps` installs both names into a gitignored `vendor/terminal-link/node_modules` at exact pins, touches no manifest and no lockfile, and `vendored-suite.test.ts` reads a name in the vendored manifest as a declaration however it got there. **Why `supports-hyperlinks` is pinned at 4.5.0 rather than left to the hoist**: the suite's entire method is that the object it mutates is the object the implementation reads, and 4.5.0 is what `terminal-link@5.0.0`'s own `^4.1.0` resolves to, so npm dedupes the two to one top-level copy (verified: `vendor/terminal-link/node_modules/supports-hyperlinks` exists and no nested copy does). A second, nested copy would leave every fallback case reading the ambient terminal instead of the value it just set — green or red by which terminal ran it. The other half of the note was right and is now fixed in `vendor.ts`: upstream declares `ava: { serial: true }`, `rootPackage()` wrote a manifest without it, and ten cases sharing one mutable module object would have raced. It is carried through the `avaConfig` field, and the raw TAP shows it working — one `afterEach` printed after each case rather than all ten batched at the end, which is what the concurrent `term-img` run looks like two rows up. Nothing in this suite varies by platform: no `process.platform`, no `describe.each`, no skip guard, and the two `isSupported` cases assert `typeof … === 'boolean'`, which is true of whatever the ambient terminal reports.",
  },
  {
    name: 'term-img',
    repo: 'https://github.com/sindresorhus/term-img',
    testDir: '.',
    testGlob: 'test.js',
    // `fixture.jpg` is not a test and not a directory, and eleven of the sixteen cases call
    // `terminalImage('fixture.jpg')`, which `fs.readFileSync`s it relative to cwd — and cwd
    // is the vendored root. Without this the suite fails on the file system, not on us.
    extraDirs: ['fixture.jpg'],
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true, control: 'term-img' }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    // The incumbent itself, installed into `vendor/term-img/node_modules` at the release the
    // suite is vendored from. This is the route the note below called a root-manifest edit:
    // it is not one. `suiteDeps` touches no manifest and no lockfile — see `dotenv`.
    suiteDeps: ['term-img@7.1.0'],
    target: 'paratext/term-img',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-09-30: 12 / 18 -> 18 / 18, level with a control of 18 / 18 (D-20260930-paratext-term-img-path).** The six were one decision, and the decision was reversed for this subpath only: `paratext/term-img` now takes a file path (a string, or a `URL`) and reads it with `node:fs` `readFileSync`, as `term-img` does. The read sits at exactly the line upstream's does, after the argument check and after the terminal check, so the four cases that hand a path to an unsupported terminal still never open the file. The root `paratext` and every other entry stay free of `node:fs`, and `paratext/src/weight.test.ts` fails if `node:fs` is reachable from any published entry but `./term-img`. term-img 7.1.0 is still the latest release (checked 2026-09-30), so the suite was not re-vendored. The paragraph below is the history and its ceiling no longer holds. **2026-09-20: 0 / 18 -> 12 / 18, 66.7%, and the six that stay red are one decision rather than six gaps.** `paratext/term-img` now exists as a subpath and the row points at it. It could not be the package root, for the reason D-006 records and `terminal-link` demonstrated three rows up: the root default export is already `ansi-escapes`' object (R8) and `term-img`'s default export is a *function*. The six failures are named from the raw TAP and they are the same six every time — `iTerm2 support`, `WezTerm support`, `Konsole support`, `Rio support`, `VSCode support` and `handles options parameter correctly`. **Every one of them hands a PATH to a terminal the suite has just declared supported**, and D-030 says `image` takes bytes only: the caller reads the file and owns the I/O, which is what keeps `node:fs` out of a package that otherwise touches nothing but strings. So the façade refuses a string with a `TypeError` naming D-030, and it refuses it **at exactly the line upstream calls `fs.readFileSync`** — after the argument check and after the terminal check. That placement is what makes the number 12 rather than 8: the four cases that hand a path to an *unsupported* terminal (`throws UnsupportedTerminalError for unsupported terminal`, `calls custom fallback function`, `throws … when fallback is not a function`, and the four `should be unsupported` version cases) never reach it, because upstream would not have opened the file either. Turning the six green is available and is a lie: it means base64-ing the characters `fixture.jpg` and calling them a JPEG. **The ceiling is 12 / 18 and 66.7% on this row means complete**, exactly as 25% does on `ansi-escapes` two rows up. **The façade carries `term-img`'s own terminal table rather than `IMAGE.when`,** and that is a deliberate, narrower divergence than it looks. It is not a dependency and not a peek inside another package's module object — the thing `terminal-link` refused and recorded as *its* ceiling — it is five version comparisons over environment variables. The reason is that `term-img`'s unsupported branch is `fallback()`, which **by default throws**: applying paratext's `tty` clause here would convert a graceful projection into an `UnsupportedTerminalError` on every piped run, which is a drop-in taking down programs the incumbent left standing. The root's `image()` keeps the `tty` clause, where the projection really is a string. One case turns on this — `accepts valid Uint8Array image`, which sets WezTerm and no tty — and it is a pass rather than a seventh red. **One upstream defect fixed in passing, costing no compatibility:** `checkITermVersion` reads the major as `Number(version[0])`, the first *character*, so it refuses iTerm2 10.x. The façade uses `Number.parseInt`. Nothing in the suite distinguishes the two — its case is `3.3.7` — so this is recorded rather than measured. Activated 2026-09-16, vendored at 7.1.0. Control **18 / 18, 100.0%**, unchanged by this work since it resolves `term-img` itself. **What the original note established, and still holds.** The suite runs headless: every case sets `TERM_PROGRAM` / `TERM_PROGRAM_VERSION` / `KONSOLE_VERSION` and `process.platform` by hand and asserts the returned string or the thrown `UnsupportedTerminalError` — no tty, no protocol round-trip, nothing rendered. 13 `test()` calls, one of them a loop over a five-terminal table, so **18 cases**. `extraDirs` names `fixture.jpg` because the eleven cases that reach a supported terminal would `readFileSync` it relative to cwd, and cwd is the vendored root — it stays declared even though this target never opens it, because the control does. **Two things an earlier note got wrong, and both took a measurement to find out.** First, it said the row needed a root-manifest edit because `term-img` is in neither manifest: `suiteDeps` is the route it did not consider, and it installs the incumbent into a gitignored `vendor/term-img/node_modules` at an exact pin, touching no manifest and no lockfile — the arrangement `dotenv` and `rc` already use, and `vendored-suite.test.ts` reads a `suiteDeps` name as a declaration. Second, it reserved a `controlFailures` allowance for `iTerm2 support` on the grounds that the case reaches a real machine. It does not. `iterm2-version@5.0.0` returns `process.env.TERM_PROGRAM_VERSION` whenever `TERM_PROGRAM === 'iTerm.app'`, **before** it goes near `app-path` and the installed bundle's `Info.plist`, and the case sets both by hand (`3.3.7`) — so the plist read is dead code under this suite. The platform gate above it is `process.platform !== 'darwin'`, and the case redefines `process.platform` to `darwin` itself, so a Linux runner takes the same fast path. **No allowance is declared, because nothing fails** — an allowance that excuses a case nobody fails is a dial, and this row would have shipped with one turned to 1. **And one thing the note written the day the row was activated got wrong, found by this work:** it called the 0 / 18 \"a measured zero of the `ansi-escapes` shape\", which reads as *the surface is unbuilt*. It was the export map. R8 was built; the row was aimed at a default export that could never be this function, and the single line of TAP it printed — `SyntaxError: The requested module './shim.js' does not provide an export named 'UnsupportedTerminalError'` — was the export map talking, not eighteen behaviours. D-007 is the rule that follows: point the row at the façade only once the façade exists. The 18 are the same 18 on every machine: the suite's only `process.platform` read is the `beforeEach` capturing the original value, no `test()` call is guarded by a platform, and `conditionalCases` has nothing to declare. One fragility to carry, and it is upstream's rather than ours: `afterEach` restores `process.platform` with `configurable: false`, so the suite works only while ava runs every `beforeEach` and every case before any `afterEach` — which is what the pinned ava does, visible in the raw TAP. An ava that interleaved hooks would break this suite against term-img itself, and the control is the run that would say so.",
  },
  {
    // The closeout layer's first graded host. `restore-cursor` is the smallest package in
    // the shutdown layer and the one with the deepest dependency chain for its size —
    // `cli-cursor` (107.6 M/wk) → `restore-cursor` (107.5 M/wk) → `onetime` → `mimic-fn`,
    // four packages to show a cursor again — which is the whole argument in
    // `closeout/intent.md` for the layer existing.
    //
    // Its suite is one file at the repo root beside the implementation, so `testGlob` names
    // that file rather than a directory: the same shape as ora's and string-width's, and for
    // the same reason — "every `.js` here" would vendor `index.js` and grade the host's own
    // implementation as a test.
    //
    // **Where the control's copy of the incumbent comes from, and why that is fragile.**
    // `restore-cursor@5.1.0` is in the committed `package-lock.json` already, as a transitive
    // dependency of `ora` (`ora` → `cli-cursor` → `restore-cursor`), so `npm ci` installs the
    // exact version this row was measured against and the control reproduces on a clean
    // checkout. Nothing *declares* it, though: it is the `@colors/colors` shape recorded in
    // `compat-oracle/package.json`, one `ora` release away from vanishing, and if it does the
    // control goes red rather than quiet, because `controlShortfall` refuses a run that
    // registers nothing.
    name: 'restore-cursor',
    repo: 'https://github.com/sindresorhus/restore-cursor',
    testDir: '.',
    testGlob: 'index.test.js',
    imports: [{ upstream: './index.js', subpath: '/restore-cursor', reexportDefault: true, control: 'restore-cursor' }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'node:test',
    target: 'closeout',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "Graded against `closeout/restore-cursor`, the façade, not against `closeout` itself: the root export is the phase registry, and R6 reserves the root default for `signal-exit`'s. The suite spawns a child per case with `process.stdout.isTTY` / `process.stderr.isTTY` forced, so it grades the *stream choice* (stderr first, then stdout, then neither) as much as the escape sequence — which is exactly the part `closeout.showCursor()` gets wrong for this contract, since it re-reads `isTTY` at exit and the fixture deletes it before exiting.",
  },
  {
    // The second incumbent of the shutdown layer, and the one whose suite grades the part
    // that is actually hard: 21 ava cases, 18 of which spawn a fixture and assert the
    // *observed exit code* and the *bytes that made it out* — `SIGINT` → 130, `SIGTERM` →
    // 143, `process.exitCode` preserved on a graceful exit and ignored on a signal, 20,000
    // lines of stdout flushed under backpressure before the process is allowed to leave.
    // That is `closeout/intent.md`'s R10 and R3 graded by somebody else's assertions.
    //
    // ## Where the control's copy of the incumbent comes from
    //
    // `exit-hook` is not in the root manifest and not in `package-lock.json`, and PLAN 2.14
    // states the rule for this whole wave: a vendored grader's dependency goes *inside*
    // `vendor/<pkg>/`, never into the workspace. So the published 5.1.0 tarball is unpacked
    // at `vendor/exit-hook/node_modules/exit-hook/` and committed, which is where the
    // generated `shim.js` resolves it from — five files, MIT, byte-identical to the tarball
    // (sha256 `644e471d…`), and reproduced by the command in this directory's `PROVENANCE`.
    //
    // **That is necessary and, today, not sufficient.** `run.ts`'s `writeInternalShims()`
    // calls `packageRoot(host.name)` *eagerly* whenever the target is the host itself —
    // before the loop over `internals`, so it runs even for a suite like this one that has
    // none. `packageRoot` resolves by bare name from `packages/compat-oracle/dist/`, which a
    // vendor-local install cannot satisfy, and the control run dies with
    // `ERR_MODULE_NOT_FOUND` instead of grading. Moving that call inside the loop is one
    // line, and it is the line that makes PLAN 2.14's stated arrangement actually work; until
    // it lands, `--control` also needs `exit-hook` resolvable from the oracle's own package
    // (the measurements below were taken with the same tarball unpacked at
    // `packages/compat-oracle/node_modules/exit-hook/`, which `npm ci` does not create).
    // The target run is unaffected: it resolves `closeout/exit-hook` and never calls
    // `packageRoot`.
    //
    // ## The four cases that are a race, measured rather than suspected
    //
    // `SIGINT`, `SIGTERM` and their two `…causes process.exitCode to be ignored` siblings
    // spawn a fixture and kill it after a **fixed 1000 ms**. If the child has not finished
    // evaluating its module graph by then, the signal takes its default action and the child
    // dies *without* its handler — `isTerminated: true`, `exitCode: undefined`, empty stdout,
    // which is exactly the assertion failure observed. Measured 2026-09-14 on a machine at
    // load average 22 on 14 cores, against **real `exit-hook`**: 4 of 10 fixture runs lost
    // that race at 1000 ms, and **0 of 10 lost it when the same fixture was killed on a
    // readiness signal instead of on a clock**. The control's whole-suite rate over nine runs
    // was 21 / 21 six times, 17 / 21 twice and one ava crash, with the same four cases
    // failing together every time; the target's distribution over five runs was identical.
    //
    // So the ceiling for both is 21 / 21, that is what is recorded, and **a 17 / 21 on this
    // row is this race, not a regression** — check the four names before believing anything
    // else. No `controlFailures` allowance is declared on purpose: an allowance of 4 on a
    // 21-case suite would be a 19% blind spot that a genuinely broken implementation could
    // hide in, and this dialect cannot take an `Exclusion` either (`summarize()` refuses one
    // on a runner whose TAP carries only summary counts, which is ava's). A red run here is
    // loud and occasionally wrong, which is the right way round.
    name: 'exit-hook',
    repo: 'https://github.com/sindresorhus/exit-hook',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '/exit-hook', reexportDefault: true, control: 'exit-hook' }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    // The unpacked 5.1.0 tarball described above. No release of exit-hook ships it, so a
    // re-vendor carries it over (#794 deleted it).
    keep: ['node_modules/exit-hook'],
    target: 'closeout',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "Graded against `closeout/exit-hook`. The suite's fixtures live in `fixtures/` and `import … from '../index.js'`, which the vendor step rewrites to the same generated shim the test file gets, so one unedited suite grades either implementation. `ava` and `execa` are declared at the workspace root already, which is what `vendored-suite.test.ts` checks; the incumbent itself is the vendor-local copy described above.",
  },
  {
    // **Graded as of 2026-09-23: 134 / 135, level with signal-exit's own package.** The one
    // case both fail is signal-exit's, not ours — see `controlFailures`. Getting the control
    // to 126 took two harness fixes (`shim: 'cjs'`, and a shim that evicts its target from
    // `require.cache`, since `t.mock()` only busts the shim's own entry); getting the target
    // there took a CommonJS façade, `closeout/signal-exit`, because the suite re-evaluates the
    // module under a changed `process` and an ES module is evaluated once per process.
    //
    // `closeout/intent.md` R4 makes this row's pass rate the gate on the whole `overrides`
    // recipe.
    name: 'signal-exit',
    repo: 'https://github.com/tapjs/signal-exit',
    testDir: 'test',
    testGlob: '*.{js,ts}',
    // **Two public entries, and the second one is the whole reason this row works.**
    // `signals.js` is not an internal: signal-exit's own exports map declares `"./signals"`
    // beside `"."`, exactly as yargs declares `yargs/helpers`. Reading it as an internal was
    // the first attempt and it produced no shim at all, because the only `require()` of it is
    // inside `fixtures/`, which `ungradedDirs` prunes from the walk that collects internals —
    // so the two fixtures and `signals.js`'s `t.mock()` would all have resolved a path that
    // does not exist in a vendored copy. Declared here it is rewritten like any public
    // specifier, in the test files and in the copied fixture tree alike.
    imports: [
      { upstream: '../dist/cjs/index.js', subpath: '/signal-exit', reexportDefault: false, control: 'signal-exit' },
      { upstream: '../dist/cjs/signals.js', subpath: '/signal-exit/signals', reexportDefault: false, control: 'signal-exit/signals' },
    ],
    surfaceFiles: ['src/index.ts', 'src/signals.ts'],
    // signal-exit ships only its compiled output — its published `files` array is `["dist"]`
    // — so `dist` is where it files the modules a test may reach and a `dist` pattern is in
    // `INTERNAL_PATTERNS` for it. Nothing is on the internal list today, because both `dist`
    // paths the suite names are public; the declaration is what makes `classify()` read this
    // suite correctly, and what would catch a future release adding a third.
    internalDir: 'dist',
    runner: 'tap',
    shim: 'cjs',
    controlFailures: {
      count: 1,
      why: "`signal-exit-test.ts` > `does not exit if user handles signal` fails for signal-exit 4.1.0 itself. Its fixture, `signal-listener.js`, re-sends SIGTERM from a `setTimeout` inside the listener and expects the fourth to kill the process; on current Node the process exits cleanly after the first (`calledListener=1, code=0, signal=null`). Measured 2026-09-23 with the fixture requiring `signal-exit` directly — no shim — on Node 22.22, 24.13 and 26.10 on macOS, and on Node 24 in a Linux container. signal-exit's last release was 2023-07-29, before any of those Nodes.",
    },
    conditionalCases: {
      count: 8,
      only: ['linux'],
      passing: 8,
      why: "`all-integration-test.ts` loops twice over `signals` (lines 31 and 64), and the list is the platform's: Linux adds SIGIO, SIGPOLL, SIGPWR and SIGSTKFLT, so the suite registers 135 cases on ubuntu and 127 on darwin — 4 signals × 2 loops. The reference is the ubuntu 135. All 8 pass against signal-exit and against closeout. Windows is not declared because it differs by more than one count can say (the first loop is empty there and the list is three signals long), and the ratchet runs on ubuntu.",
    },
    // Upstream's `--loader ts-node/esm` does not run on Node 24 — see the field's own doc.
    tsLoader: 'tsx',
    // The incumbent for the control, and the suite's own runner, both at the release the
    // tests were vendored from. `tap@16.3.4` is what upstream's manifest declares at v4.1.0.
    suiteDeps: ['signal-exit@4.1.0', 'tap@16.3.4'],
    // `t.matchSnapshot()` reads these, and the path is relative to the vendored root because
    // that is the cwd a `tap` spawn runs in. The earlier note called this a blocker on the
    // grounds that the format "has no reader outside tap" — true, and the `tap` arm *is* tap:
    // measured, `node test/signals.js` from the vendored root prints `ok … must match
    // snapshot` against these files with no runner binary involved.
    extraDirs: ['tap-snapshots'],
    ungradedDirs: [
      {
        dir: 'fixtures',
        why: "Programs the tests spawn as child processes to watch them exit — `exit.js`, `sigint.js`, `sigkill.js` and eighteen more. They match `*.{js,ts}` because that is simply how they are written, and running one as a test grades nothing: it installs a handler and kills itself. Two of them (`signal-capture.js`, `sigkill.js`) reach the implementation through `../../dist/`, which is why `dist/cjs/signals.js` is on the internal-shim list at all.",
      },
    ],
    target: 'closeout',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "198.9 M/wk and stale since 2023-07-29 — the layer's headline incumbent. Graded against `closeout/signal-exit` (with `closeout/signal-exit/signals` for the suite's second public import): **134 of 135 on ubuntu, the same case the control fails** (126 of 127 on darwin, whose signal list is four shorter — see `conditionalCases`). The façade is the one CommonJS file in the family, and that is measured rather than preferred: `no-process.js` and `signals.js` require the module, swap out the global `process`, evict it from `require.cache` and require it again, and an ES module is evaluated once per process however the cache is edited — measured 2026-09-23, an ESM build of the same façade failed `process missing from the start` and all three `signals.js` snapshots when those files were run directly, and a two-line probe confirmed a second `require()` of an evicted ES module returns the first instance. It exports `export = { onExit, load, unload, signals }`, which Node's CommonJS lexer reads as named exports, so `import { onExit } from 'closeout/signal-exit'` works from ESM too. It shares signal-exit's global emitter (`Symbol.for('signal-exit emitter')`), so a program with this façade and a transitive copy of the real package runs each handler once.",
  },
  {
    // `closeout/onetime`'s grader (`graded-override-targets` R3). `restore-cursor` →
    // `onetime` → `mimic-function` is the chain `closeout/once`'s header says the drop-in
    // recipe is incomplete without, and until this row nothing graded the middle of it. The
    // suite is one file at the repo root beside the implementation — the ora / string-width
    // shape. It asserts nothing of `mimic-function`'s, so that package gets no row.
    name: 'onetime',
    repo: 'https://github.com/sindresorhus/onetime',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '/onetime', reexportDefault: true, control: 'onetime' }],
    // The workspace hoists onetime 7 for an unrelated dependency; the control is 8.
    suiteDeps: ['onetime@8.0.0'],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    target: 'closeout',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Graded 2026-10-11 at 8.0.0: `closeout/onetime` 6 / 6 against a control of 6 / 6** (D-20261011-closeout-onetime-cli-cursor). Before the façade the target run reported `target not built yet: closeout/onetime`. It is not `closeout/once` renamed: `retries if the first call throws` is a case here, and `once` marks a handler called before it runs, so an exit path never runs one twice.",
  },
  {
    // `closeout/cli-cursor`'s grader (`graded-override-targets` R4): `{ show, hide, toggle }`
    // over closeout's cursor vocabulary, restored on exit through `closeout/restore-cursor`
    // as cli-cursor restores through restore-cursor.
    name: 'cli-cursor',
    repo: 'https://github.com/sindresorhus/cli-cursor',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '/cli-cursor', reexportDefault: true, control: 'cli-cursor' }],
    // Upstream's own `ava` block. Each case swaps `process.stderr.write` and calls
    // `process.stderr.setEncoding`, which a worker thread's stderr does not have: under ava's
    // default the control read 0 / 8, every case on `setEncoding is not a function`.
    avaConfig: { workerThreads: false },
    // `require` spawns `node index.js` from the vendored root and expects no output (it once
    // threw, sindresorhus/log-update#2). The vendored copy has no `index.js`, so the run
    // writes one: the incumbent's own file on the control, the target re-exported otherwise.
    entries: [{ at: 'index.js', control: 'index.js', target: '/cli-cursor' }],
    suiteDeps: ['cli-cursor@5.0.0'],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    target: 'closeout',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Graded 2026-10-11 at 5.0.0: `closeout/cli-cursor` 8 / 8 against a control of 8 / 8** (D-20261011-closeout-onetime-cli-cursor). The control read 0 / 8 until `avaConfig` carried upstream's `workerThreads: false`, and 7 / 8 until `entries` wrote the `index.js` the `require` case spawns — an ES module re-export under this `type: module` root, which `entryBody` learned for this row. Before the façade the target run reported `target not built yet: closeout/cli-cursor`.",
  },
  // ---------------------------------------------------------------------------------------
  // controlroom's two incumbents (`controlroom/spec.md` R13, R17; phase 1 of its intent).
  // ---------------------------------------------------------------------------------------
  {
    name: 'ink',
    repo: 'https://github.com/vadimdemedes/ink',
    testDir: 'test',
    testGlob: '*.{ts,tsx}',
    internalDir: 'src',
    publishedInternalDir: 'build',
    imports: [{ upstream: '../src/index.js', subpath: '', reexportDefault: false }],
    extraDirs: ['tsconfig.json'],
    // `render.tsx` runs fourteen of upstream's own `examples/*` under a pseudo-terminal, and
    // `alternate-screen-example.tsx` imports one; each imports `../../src/index.js`.
    rewrittenDirs: ['examples'],
    ungradedDirs: [
      {
        dir: 'helpers',
        why: "Ten modules the tests import — `render-to-string.ts`, `create-stdout.ts`, `create-stdin.ts`, `test-renderer.ts`, `force-colors.ts`, `act.ts`, `mock-timer-calls.ts`, `reconstruct-terminal.ts`, and `run.ts` and `term.ts`, which spawn a fixture under `node-pty`. Upstream's `npm test` globs `test/*.{ts,tsx}`, one level, so none of them is run as a test; none declares a case.",
      },
      {
        dir: 'fixtures',
        why: "Sixty TSX programs `run.ts` and `term.ts` spawn in a pseudo-terminal (`node --import=tsx fixtures/<name>.tsx`) for the cases that need a real TTY, and the one `style-types.ts` hands to the TypeScript compiler. Upstream's `npm test` globs `test/*.{ts,tsx}`, one level, so none is run as a test; each renders an app and exits, and grades nothing on its own.",
      },
    ],
    // Upstream's own `npm test`: `FORCE_COLOR=true node --import=tsx --test --test-concurrency=1 'test/*.{ts,tsx}'`.
    tsLoader: 'tsx',
    testConcurrency: 1,
    // Against ink itself only, two files at once, which is what fits CI's budget
    // (D-20261224-real-package-shards): three runs on a 4-core Linux box took 130 to 144 s against
    // 219 s at one, each 1304 / 1304. `controlroom/ink` keeps one: at two it once read 1303.
    controlConcurrency: 2,
    // 95 files one after another, 78 of whose cases open a pseudo-terminal: 271 s against ink
    // itself on darwin (2026-10-06), the gated and informational runs together.
    suiteTimeoutMs: 600_000,
    // Measured on windows-latest, run 40577331465 (D-20261027-windows-controls-ink).
    notGradedOn: {
      platforms: ['win32'],
      why: 'upstream runs this suite on ubuntu only (`.github/workflows/test.yml` at v8.0.0), and on Windows no file after the first node-pty file ever reports: components.tsx passes its 93 cases, then nothing until the 600 s cap; issue-973-static-commit.tsx does the same in the internals run. Each grade was 1,200 s, three grades an hour',
    },
    env: { FORCE_COLOR: 'true', CI: 'false' },
    pinnedVersion: '8.0.0',
    suiteDeps: [
      'ink@8.0.0',
      'tsx@4.23.15',
      '@sindresorhus/tsconfig@8.1.0',
      'react@19.3.0',
      'node-pty@1.2.0-beta.15',
      'sinon@22.1.0',
      '@sinonjs/fake-timers@15.4.0',
      'delay@7.0.0',
      'strip-ansi@7.2.0',
      'chalk@6.0.1',
      'ansi-escapes@7.3.0',
      'boxen@9.0.0',
      'slice-ansi@9.0.1',
      'string-width@8.3.0',
      'wrap-ansi@10.0.2',
      'patch-console@2.0.0',
      'is-in-ci@2.0.0',
      'indent-string@5.0.0',
      'cli-boxes@4.0.1',
      'yoga-layout@3.2.1',
      'typescript@5.9.3',
      'ws@8.22.0',
      '@faker-js/faker@10.6.0',
      'ms@2.1.3',
      'p-queue@9.3.3',
    ],
    surfaceFiles: ['src/index.ts'],
    runner: 'node:test',
    excludes: [
      ...['build output files are not nested under build/src/', 'package.json export paths resolve to existing files', 'build/index.js and build/index.d.ts exist', 'tsconfig.json include only contains src'].map((match) => ({
        match,
        exact: true,
        why: "`build-output.ts` grades ink's **repository**, not a package: its `before` hook deletes `build/` and runs `npm run build` in the repo root, and its four cases assert the compiled layout (`build/index.js`, no `build/src/`), the `exports` paths of ink's own `package.json`, and the `include` of its `tsconfig.json`. There is no `build` script and no source tree in a vendored suite, so ink 8.0.0 itself fails all four here — and so would any implementation, because none of them is a behaviour of the library.",
      })),
      {
        match: 'Box width constraints only accept numbers',
        exact: true,
        why: "`style-types.ts` hands ink's own `src/global.d.ts` and `fixtures/box-width-types.tsx` to the TypeScript compiler and asserts no diagnostics. The vendored suite has no source tree and the shim has no types, so ink 8.0.0 itself fails it here (`File 'src/global.d.ts' not found`, `Could not find a declaration file for module '../../shim.js'`). What it checks — `minWidth` and `maxWidth` take numbers only, a string a type error — is held for `controlroom/ink` by `@ts-expect-error` lines in `packages/controlroom/src/ink/types.test.ts`, which the package's own typecheck compiles.",
      },
    ],
    controlFailures: {
      count: 1,
      why: "`measure-element.tsx` › `calculate layout while rendering is throttled` fails against ink 8.0.0 itself on darwin, three runs in three (2026-10-06): it renders, re-renders, waits 50 ms and asserts the last write is `Width: 100`, and ink's throttled trailing frame lands after that on this machine — the same program with a 300 ms wait writes `Width: 100`. A timing the case leaves to the machine, not a property of ink. `controlroom/ink` passes it.",
    },
    migrated: { chalk: 'roundel/chalk' },
    target: 'controlroom/ink',
    peers: ['react', 'react-reconciler'],
    // Every module of ink's own that a gated file imports beside the public entry, served by the
    // drop-in's module of the same job. The type-only ones (`styles.js`, `dom.js`,
    // `components/AppContext.js`) need no names: the loader erases their imports.
    targetInternals: {
      'src/write-synchronized.js': { file: 'dist/ink/terminal.js', names: { bsu: 'bsu', esu: 'esu' } },
      'src/parse-keypress.js': { file: 'dist/ink/keypress.js', names: { default: 'parseKeypress' } },
      'src/ink.js': { file: 'dist/ink/terminal.js', names: { homeAndEraseDown: 'homeAndEraseDown' } },
      'src/log-update.js': { file: 'dist/ink/terminal.js', names: { default: 'logUpdate' } },
      'src/components/ErrorOverview.js': { file: 'dist/ink/components.js', names: { default: 'ErrorOverview' } },
      'src/kitty-keyboard.js': { file: 'dist/ink/keypress.js', names: { resolveFlags: 'resolveFlags' } },
      'src/instances.js': { file: 'dist/ink/instance.js', names: { default: 'instances' } },
      'src/sanitize-ansi.js': { file: 'dist/ink/ansi.js', names: { default: 'sanitizeAnsi' } },
      'src/wrap-text.js': { file: 'dist/ink/dom.js', names: { default: 'wrapText', wrapTextCache: 'wrapTextCache' } },
    },
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Re-vendored 2026-10-06 at 8.0.0 (#831, D-20261006-controlroom-ink-8): control 1303 / 1304, `controlroom/ink` 1304 / 1304, on darwin.** ink 8.0.0 (2026-10-03) moved its suite from ava to `node --import=tsx --test --test-concurrency=1`, and grew it from 39 files to 95 and from 593 gated cases to 1,309: the alternate screen, `suspendTerminal`, bracketed paste and `usePaste`, `useAnimation`, `useBoxMetrics`, `useWindowSize`, `contentOffsetX`/`Y`, insets and `position: static`, `maxWidth`/`maxHeight`, `aspectRatio`, `alignContent`, baseline alignment, incremental line updates, colon and C1 SGR, control characters in text, wide characters under a clip, and the kitty protocol answered through the input stream. **The denominator: 95 files — 81 gated, 14 informational because they import only ink's own modules — 1,314 gated cases of which 5 skip themselves upstream, less 5 excluded: 1,304.** The informational line is 332 / 332 on the control. **What the oracle needed.** The `node:test` arm passes `tsLoader` ahead of `--test` as upstream's `--import=tsx` does, and the new `testConcurrency` passes its `--test-concurrency=1`; `suiteTimeoutMs` gives the serial run 600 s, against 271 s measured for the control with its informational files. `rewrittenDirs: ['examples']` brings upstream's `examples/` and rewrites their `../../src/index.js`, because `render.tsx` runs fourteen of them under a PTY and `alternate-screen-example.tsx` imports one. `migrated: { chalk: 'roundel/chalk' }` sends the suite's chalk to the instance the drop-in colours through, so `force-colors.ts`'s `chalk.level = 3` reaches it — the seven background cases the 6.8 row excluded as runner-dependent colour are graded here and pass. `targetInternals` grows from two paths to nine: every internal module a gated file imports is served by the drop-in's module of the same job. **The five excluded** are ink's repository rather than ink: `build-output.ts` runs `npm run build` and asserts `build/` and `package.json`'s `exports` (4), and `style-types.ts` type-checks `src/global.d.ts` (1); ink 8.0.0 itself fails all five here. `types.test.ts` in controlroom holds what the type case checks. **The control allowance of one** is `measure-element.tsx` › `calculate layout while rendering is throttled`, which ink 8.0.0 fails three runs in three on darwin and `controlroom/ink` passes. The 6.8.0 suite is graded as `ink-6` in `PREVIOUS_MAJORS`; its history follows. Vendored 2026-10-05 at **6.8.0**, the last 6.x and the release `controlroom/intent.md` names (D-20261005-controlroom-ink-suite records why not 7.1.1 or the 8.0.0 published two days earlier, which moved its suite off ava). **The denominator: 39 files — 32 gated, 7 informational because they import only ink's own modules — and 593 gated cases plus one `test.todo`, with 148 cases on the internals line.** Control **593 / 593** and internals **148 / 148** on darwin, measured under upstream's own CI environment (`CI=false`, `FORCE_COLOR=true`, from ink's `.github/workflows/test.yml`; under the runner's own `CI=true` ink takes its CI path, and one darwin measurement read **457 / 593** against ink itself — 42 failing, 94 never registering). **78 cases need a real PTY**: they spawn a fixture through `node-pty` (`helpers/run.ts`, `helpers/term.ts`) — `exit` 13, `hooks-use-input` 16, `hooks-use-input-navigation` 17, `hooks-use-input-kitty` 15, `render` 10, `hooks` 5, `components` 2. `node-pty` 1.2.0-beta.15 ships prebuilds for linux, darwin and win32, all 78 pass in the control, and none is excluded. Target `controlroom` read **0 / 593** while the row named the root, which exported `status` and nothing else — a measured zero, not a placeholder. **On `controlroom/ink` since 2026-10-05 (R11, D-20261005-controlroom-ink-drop-in): 576 / 584**, control 584 / 584, on darwin. The nine `excludes` above are colour that depends on the runner (seven background cases raise the level on the suite's own chalk singleton, and two `ansi256` cases are chalk 5 against roundel's chalk 6 at level 1). The eight that fail are kitty keyboard negotiation (`CSI > flags u`, `CSI < u`, `CSI ? u`), which the drop-in does not do yet: the sequences have no home in the family, and `caique/keys` is where they belong. Two oracle changes made the row measurable: `peers` resolves the drop-in's `react` and `react-reconciler` from this suite's tree, so the suite and the drop-in share one React, and `targetInternals` serves `render.tsx`'s `bsu`/`esu` and `kitty-keyboard.tsx`'s `parseKeypress` from the drop-in's own modules — without it both files died at link time and 104 cases measured nothing. The internals line reads 0 on a target run: its seven files import ink's own module layout, which the drop-in does not reproduce.",
  },
  {
    name: 'inkjs-ui',
    npmName: '@inkjs/ui',
    repo: 'https://github.com/vadimdemedes/ink-ui',
    testDir: 'test',
    testGlob: '*.tsx',
    imports: [{ upstream: '../source/index.js', subpath: '', reexportDefault: false, control: '@inkjs/ui' }],
    alias: 'ink',
    extraDirs: ['tsconfig.json'],
    avaConfig: {
      extensions: { ts: 'module', tsx: 'module' },
      nodeArguments: ['--import=tsx'],
      environmentVariables: { NODE_NO_WARNINGS: '1', FORCE_COLOR: 'true' },
    },
    suiteDeps: [
      '@inkjs/ui@2.0.0',
      'ink@5.2.1',
      'react@18.3.1',
      'ink-testing-library@4.0.0',
      'ava@5.3.1',
      'tsx@4.23.15',
      '@sindresorhus/tsconfig@5.1.1',
      'chalk@5.6.2',
      'figures@6.1.0',
      'delay@6.0.0',
      'cli-spinners@3.4.0',
      'cat-names@4.0.0',
      'boxen@7.1.1',
    ],
    surfaceFiles: ['source/index.ts'],
    runner: 'ava',
    excludes: [
      {
        match: 'spinner › spinner',
        exact: true,
        why: "The case collects every write `ink-testing-library` sees across a spinner's life and expects ink 5's: on unmount ink 5 wrote nothing more in debug mode. ink 8 — the incumbent `controlroom/ink` follows since D-20261006-controlroom-ink-8 — ends a non-interactive debug run with a final `\\n` (its own suite pins it: `components.tsx` › `debug mode in CI keeps final newline separation after waitUntilExit`) and then an empty write that resolves the exit only once every queued write has flushed. Measured 2026-10-06: `@inkjs/ui` 2.0.0's suite against real **ink 8.0.0** on React 19.3.0 fails this case with the same diff (`'\\n'` and `''` after the last frame) and passes the other 102. The case grades which ink major `@inkjs/ui` is installed over, not the drop-in, so it is excluded on both runs rather than read as 102 here and 103 under ink 5.",
      },
    ],
    // Reached through `alias`: every `'ink'` resolves to the drop-in, as a user's alias does.
    target: 'controlroom/ink',
    peers: ['react', 'react-reconciler'],
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-10-06: 102 / 102, control 102 / 102, with one case excluded because ink 8 fails it too.** `controlroom/ink` now follows ink 8.0.0, and `spinner › spinner` asserts ink 5's unmount writes; real ink 8.0.0 under `@inkjs/ui` 2.0.0's suite on React 19.3.0 was measured at 102 of 103 with this case the one failure (see `excludes`). The rest of the row is unchanged, and the drop-in is still graded on React 18 here. Vendored 2026-10-05 at **2.0.0**, the latest release (2024-05-22). `controlroom/spec.md` R17: `@inkjs/ui` runs unmodified with `'ink'` resolved to the drop-in, and there is no `@inkjs/ui` façade — so this row grades `@inkjs/ui` itself on both runs and moves only `ink` under it (`alias`). **13 files, 103 cases. Control 103 / 103** on darwin, against `ink@5.2.1` and `react@18.3.1`: upstream's own devDependencies at v2.0.0 (`ink ^5.0.0`, `react ^18.3.1`), which is not what ink's own row runs (6.8.0, React 19) — the drop-in is graded on both React lines. One substitution, and it touches no assertion: upstream loads its TypeScript with `--import=tsimp`, and tsimp 2.0.12 on Node 24 loads nothing — measured 2026-10-05, `node --import=tsimp` on a two-line `.ts` exits 0 without running it, and ava reports `Timed out while running tests` with 0 cases. `tsx`, which ink's own suite uses, runs all 103. Target `controlroom` read **0 / 103** while the alias landed on the root, which had none of ink's names. **On `controlroom/ink` since 2026-10-05: 103 / 103**, control 103 / 103, on `@inkjs/ui`'s own React 18.3.1 and `react-reconciler` 0.29.2 (resolved from this suite's tree through `peers`), so the drop-in's one host config is graded on React 18 here and React 19 on ink's row. Seven of the 103 are cases upstream marks `test.failing` because ink 5's string-width draws ✔, ⚠ and ℹ two columns wide; the drop-in draws them one column wide, as the boxen expectation in each case says, and the oracle counts a failing case that passes as passed.",
  },
  {
    // apicontract's first incumbent, and a monorepo package like clack: the suite sits in
    // `packages/openapi-typescript/test/` and reaches the library as `../src/index.js`.
    // Stryker disable all: a planned row is read by no gate and no ratchet. It is measured by hand with `grade()` (the commands are in apicontract's spec.md), and each mutant here would re-run a 61-case suite to change nothing a test observes.
    name: 'openapi-typescript',
    repo: 'https://github.com/openapi-ts/openapi-typescript',
    tagPrefix: 'openapi-typescript@',
    testDir: 'packages/openapi-typescript/test',
    packageDir: 'packages/openapi-typescript',
    // `cjs.test.js` is the one file this leaves out: it `require`s `../dist/index.cjs` and
    // snapshots against `examples/stripe-api.ts`, which is not vendored (see `extraDirs`).
    testGlob: '*.test.ts',
    internalDir: 'src',
    // The tarball carries each module the suite reaches under `src/` as `dist/<same>.mjs`, and
    // the transform suites import those for their default export.
    publishedInternalDir: 'dist',
    publishedInternalExtension: '.mjs',
    imports: [{ upstream: '../src/index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['packages/openapi-typescript/src/index.ts'],
    // `cli.test.ts` and `yaml.test.ts` spawn `./bin/cli.js` from the package's directory. The
    // control links the incumbent's own; a target run writes a module that loads the target,
    // which is no executable, so those cases fail until the drop-in ships a CLI there.
    entries: [{ at: 'packages/openapi-typescript/bin/cli.js', control: 'bin/cli.js', target: '' }],
    // Four files of upstream's `examples/`, 24 kB: the document and the committed output that
    // seven cases read. The other 69 MB of that directory is not vendored; see `excludes`.
    extraDirs: [
      'packages/openapi-typescript/examples/simple-example.yaml',
      'packages/openapi-typescript/examples/simple-example.ts',
      'packages/openapi-typescript/examples/enum-root-types.yaml',
      'packages/openapi-typescript/examples/enum-root-types.ts',
    ],
    suiteDeps: [
      // The incumbent itself, for the control, at the release the suite comes from.
      'openapi-typescript@7.13.0',
      // Its peer, which the suite also imports by name to build the AST nodes it passes in;
      // one copy beside both, at the version upstream's lockfile resolves.
      'typescript@5.9.3',
      // `test-helpers.ts` builds every transform context with its `createConfig`.
      '@redocly/openapi-core@1.34.6',
      // `cli.test.ts` and `yaml.test.ts` spawn `./bin/cli.js` with execa, and one case strips
      // the colour from what it printed.
      'execa@9.6.1',
      'strip-ansi@7.2.0',
    ],
    // Upstream's own `vitest.config.ts`, less `globals`, which the generated config always sets —
    // and one setting that is the harness's, not upstream's. vitest 5 keeps transformed modules
    // on disk between runs (`fsModuleCache`, on by default, under the workspace root), and a
    // cached test file carries the path each import resolved to. A control run resolves
    // `../../src/lib/utils.js` through its link to the incumbent's compiled file, so the target
    // run that followed loaded openapi-typescript's own module from the cache: the stub read
    // 161 / 203 on the informational line, with no such export in it (measured 2026-11-13).
    vitestConfig: { environment: 'node', clearMocks: true, fsModuleCache: false },
    // ---------------------------------------------------------------------------------
    // Seventeen cases, subtracted from both runs, for two reasons and no others.
    //
    // **Fifteen read a document this repository does not vendor.** Each converts one of
    // upstream's large examples (GitHub's API, Stripe's, DigitalOcean's, Octokit's GHES diff)
    // and compares the output with a committed `.ts` of 0.5 to 6 MB. The directory is 69 MB;
    // the four small files the other example cases need are in `extraDirs`. Left in, each
    // fails against openapi-typescript itself on `ENOENT` before any snapshot is compared.
    // A table-driven title is matched as a substring, because the vendor record holds only the
    // titles written as literals; every line a substring reaches is listed in its reason.
    //
    // **Two fetch a document from raw.githubusercontent.com**, so they grade the network.
    // ---------------------------------------------------------------------------------
    excludes: [
      {
        match: 'test/cli.test.ts > CLI > snapshot > GitHub API',
        why: `5 cases: \`GitHub API\`, \`(immutable)\`, \`(types + immutable)\`, \`(root types)\` and \`(next)\`. ${BIG_EXAMPLE}: \`examples/github-api.yaml\` (8.5 MB) or \`github-api-next.yaml\` (8.5 MB) through \`./bin/cli.js\`, against outputs of 5.5 to 6.1 MB each.`,
      },
      { match: 'test/cli.test.ts > CLI > snapshot > Octokit GHES 3.6 Diff to API', why: `1 case. ${BIG_EXAMPLE}: \`examples/octokit-ghes-3.6-diff-to-api.json\` (0.9 MB) through \`./bin/cli.js\`.` },
      { match: 'test/cli.test.ts > CLI > snapshot > Stripe API', why: `1 case. ${BIG_EXAMPLE}: \`examples/stripe-api.yaml\` (5.5 MB) through \`./bin/cli.js\`.` },
      { match: 'test/cli.test.ts > CLI > snapshot > DigitalOcean', why: `1 case. ${BIG_EXAMPLE}: \`examples/digital-ocean-api/\`, 2,034 files, through \`./bin/cli.js\`.` },
      { match: 'test/cli.test.ts > CLI > stdin', exact: true, why: `1 case. ${BIG_EXAMPLE}: \`examples/stripe-api.yaml\` (5.5 MB), piped to \`./bin/cli.js\` on stdin.` },
      {
        match: 'test/cli.test.ts > CLI > flags > --properties-required-by-default',
        exact: true,
        why: `1 case. ${BIG_EXAMPLE}: \`examples/github-api.yaml\` (8.5 MB) against \`github-api-required.ts\` (5.5 MB). The flag itself stays graded through the library by \`index.test.ts\`.`,
      },
      {
        match: 'test/node-api.test.ts > Node.js API > snapshot > GitHub',
        why: `2 cases: \`snapshot > GitHub\` and \`snapshot > GitHub (next)\`. ${BIG_EXAMPLE}: \`examples/github-api.yaml\` and \`github-api-next.yaml\` (8.5 MB each) through \`openapiTS()\`.`,
      },
      { match: 'test/node-api.test.ts > Node.js API > snapshot > Octokit GHES 3.6 Diff to API', why: `1 case. ${BIG_EXAMPLE}: \`examples/octokit-ghes-3.6-diff-to-api.json\` (0.9 MB) through \`openapiTS()\`.` },
      { match: 'test/node-api.test.ts > Node.js API > snapshot > Stripe', why: `1 case. ${BIG_EXAMPLE}: \`examples/stripe-api.yaml\` (5.5 MB) through \`openapiTS()\`.` },
      { match: 'test/node-api.test.ts > Node.js API > snapshot > DigitalOcean', why: `1 case. ${BIG_EXAMPLE}: \`examples/digital-ocean-api/\`, 2,034 files, through \`openapiTS()\`.` },
      {
        match: 'test/node-api.test.ts > Node.js API > input > string > URL',
        why: '1 case. It hands `openapiTS()` an `https://raw.githubusercontent.com/Redocly/redocly-cli/…` address as a string, so it grades whether this machine reaches GitHub. The same document is vendored as `examples/simple-example.yaml` and graded offline by `input > URL > local`.',
      },
      {
        match: 'test/node-api.test.ts > Node.js API > input > URL > remote',
        why: '1 case. The same remote document as `input > string > URL`, handed over as a `URL`: a grade that reads the network. `input > URL > local` grades a `URL` input from the vendored copy.',
      },
    ],
    runner: 'vitest',
    target: 'apicontract/openapi-typescript',
    // Vendored and measured, not claimed. `active` needs a baseline fragment, and a row with one
    // must be in `burgee migrate`'s `DROP_INS` (`migrate-drop-ins-lock.test.ts`) and on the
    // published compatibility page: both would name `apicontract`, which is private and
    // unpublished, as a path a program can take today.
    status: 'planned',
    note: "Vendored at 7.13.0 and measured 2026-11-18, not claimed: `apicontract/openapi-typescript` is in an unpublished package. Control 61 / 61 against openapi-typescript 7.13.0 (informational line 203 / 203), with 17 cases subtracted from both runs: 15 read a document from upstream's 69 MB `examples/`, which is not vendored, and 2 fetch one from raw.githubusercontent.com. The drop-in read 0 / 61 as a stub, 37 / 61 on 2026-11-13, and reads 43 / 61 on 2026-11-18 (informational line 14 / 203: the transforms are not yet shimmed module by module). The 18 it fails: 9 spawn `./bin/cli.js` (7 in `cli.test.ts` and both of `yaml.test.ts`), which a target run cannot yet point at an executable; 7 pass the `transform`, `postTransform` or `transformProperty` options, which hand TypeScript compiler nodes across and which the compiler-free generator refuses by design; 1 (`$defs are respected`) expects a local `$ref` that lands on another `$ref` to be followed to its end; and 1 (`Generates path parameters`) expects a `$ref`'d path item's sibling `parameters` to override the referenced ones.",
  },
];

// Stryker restore all
export const active = (): Host[] => HOSTS.filter((h) => h.status === 'active');

/**
 * C1 — each façade's claim at a major **other than the current one**, graded by that major's
 * own suite.
 *
 * `HOSTS` pins one release per incumbent, and a pin is one major: `burgee/commander` was
 * graded against commander 15's suite and against nothing a commander 14 program was written
 * to. A drop-in that says which majors it serves has to be graded at each of them, or the
 * range is an argument rather than a measurement — the same rule the rest of this file keeps.
 *
 * A separate list and not rows of `HOSTS`, because `HOSTS` is read as *one row per incumbent*
 * by the compat page, the benchmark bands, `burgee migrate`'s drop-in list and a dozen locks;
 * a second commander row there would be a second commander everywhere. Here each row is a
 * full `Host` — its own key, vendor directory and baseline fragment under `baseline/majors/`
 * — whose `majorOf` names the host it is an older release of, and whose `pinnedVersion` is
 * the last release of that major. The incumbent is installed beside the suite through
 * `suiteDeps`, so the control is the real older package and never the workspace's hoisted
 * current one.
 *
 * `npm run compat -- --majors` grades exactly these; `--majors --control` grades the
 * incumbents. `packages/burgee/src/compat.ts`'s `SUPPORTED_MAJORS` is the published half of
 * the claim, and `scripts/supported-majors-lock.test.ts` holds the two together.
 */
export const PREVIOUS_MAJORS: Host[] = [
  {
    name: 'commander-14',
    npmName: 'commander',
    majorOf: 'commander',
    repo: 'https://github.com/tj/commander.js',
    testDir: 'tests',
    // jest's own default `testMatch`, which is what commander 14's `jest.config.js` leaves in
    // force: `.test.js` and the one `.test.ts`. 15 moved to node:test and to three extensions.
    testGlob: '*.test.{js,ts}',
    // Every other file writes `require('../')`, which reaches the vendored root's `main` —
    // the shim — the way rc's and yargs' CJS fixtures already do. One file names the file.
    imports: [{ upstream: '../index.js', subpath: '', reexportDefault: false }],
    surfaceFiles: ['typings/index.d.ts', 'index.js'],
    // jest 30 upstream. The oracle runs a jest suite under vitest with jest's globals mapped
    // (`run.ts`, `jestGlobals`), as it runs cli-table3's and lilconfig's.
    runner: 'vitest',
    pinnedVersion: '14.0.3',
    suiteDeps: ['commander@14.0.3'],
    // `previous-majors` R1: 14's entry, which `burgee migrate` writes for a project on 14. It is
    // `burgee/commander` with 14's excess-arguments message, so the row grades the same front-end.
    target: 'burgee/commander/v14',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-10-12: level and claimed — `burgee/commander/v14` 1331 / 1331 against a control of 1331 / 1331 (`previous-majors` R1, R2), so `SUPPORTED_MAJORS.commander` is `[14, 15]`.** The subpath is `burgee/commander` with one method of `Command` overridden: the excess-arguments message stops at the count, as 14.0.3 prints it, and `.command()` makes subcommands of the same class so a subcommand's message is 14's too. A program on 15 imports `burgee/commander` and bundles none of it. Against `burgee/commander` itself the suite still reads 1329 / 1331, the two cases below. The paragraph below is the row before the subpath. **Measured 2026-09-24: 1329 / 1331 against a control of 1331 / 1331 — not level, so 14 is graded and not claimed** (`SUPPORTED_MAJORS.commander` is `[15]`). The two that fail are one change between the majors, named from the raw TAP: `command.exitOverride.test.js > .exitOverride and error details > when specify excess argument then throw CommanderError` and `… > when specify command with excess argument then throw CommanderError`. Commander 15 names the surplus argument in the message — `error: too many arguments. Expected 0 arguments but got 1: excess.` — and 14 stops at `got 1.`; the façade speaks 15. The control reached 1331 only once the runner stopped handing a jest suite vitest's own worker flags (`jestGlobals`, `process.execArgv`): ten `executableSubcommand.search` cases assert the spawned argv, and before that fix they failed against commander 14 itself.",
  },
  {
    name: 'yargs-17',
    npmName: 'yargs',
    majorOf: 'yargs',
    repo: 'https://github.com/yargs/yargs',
    testDir: 'test',
    // 17's suite is CommonJS (`c8 mocha ./test/*.cjs`); 18 moved it to `.mjs`.
    testGlob: '*.cjs',
    // Every file in it requires the CommonJS build, and that build is the *singleton*:
    // `require('yargs')` in 17 is `Argv`, callable and already bound to `process.argv`. An
    // ESM shim would hand the suite `index.mjs` — the factory — and grade the wrong entry of
    // the incumbent, so the shim is CommonJS and the control really is `require('yargs')`.
    shim: 'cjs',
    imports: [
      // Not unwrapped: the singleton carries every instance method, `.default(key, value)`
      // among them, so `loaded.default ?? loaded` handed the suite a method bound to
      // `process.argv` — mocha's — and every `yargs([...])` parsed mocha's own command line.
      // `require()` of the façade already returns the callable (its `'module.exports'` export).
      { upstream: '../index.cjs', subpath: '', reexportDefault: false },
      // `yargs/yargs`, 17's non-singleton factory and the form its README teaches for
      // CommonJS, with its three statics. Not the singleton: `helpers.cjs` counts its keys. A
      // program on 17 that names it is migrated to `burgee/yargs/v17/yargs`, so that is graded.
      // Stryker disable next-line all: graded in another process: the compat ratchet's `--majors` and `--majors --control` runs read this row against `baseline/majors/yargs-17.json` (793 of 794), and a mutant here moves one of those counts — except `upstream`, which only a re-vendor reads, and `reexportDefault`, which is equivalent because neither module has a `default` to unwrap
      { upstream: '../yargs.cjs', subpath: '', reexportDefault: true, control: 'yargs/yargs', target: 'burgee/yargs/v17/yargs' },
      // `burgee/yargs/parser` on 17 as on 18: `migrate` writes it for `yargs-parser` on either.
      // Stryker disable next-line all: graded in another process: the compat ratchet's `--majors` and `--majors --control` runs read this row against `baseline/majors/yargs-17.json` (793 of 794), and a mutant here moves one of those counts — except `upstream`, which only a re-vendor reads
      { upstream: 'yargs-parser', subpath: '/parser', reexportDefault: true, control: 'yargs-parser', target: 'burgee/yargs/parser' },
    ],
    // `../build/index.cjs`, the compiled bundle 17 exports its helpers from (`argsert`,
    // `YError`, `parseCommand`). 18 reaches the same classes through `build/lib/`.
    // Stryker disable next-line StringLiteral: read when the suite is re-vendored (`vendor.ts` finds `../build/` imports by it) and when an internal shim is written, which the compat ratchet's `--majors` runs grade
    internalDir: 'build',
    // The helpers the suite reads off 17's bundle, from the entry's own namespace on a target run.
    // Without it the shim re-exported what `require('burgee/yargs/v17')` returns, the singleton,
    // so `parser.cjs` read `Parser` and `usage.cjs` read `YError` off an instance.
    // Stryker disable all: graded in another process: the compat ratchet's `--majors` and `--majors --control` runs read this row against `baseline/majors/yargs-17.json` (793 of 794), and a mutant here moves one of those counts, or the informational internals line (23 / 23)
    targetInternals: {
      'build/index.cjs': {
        file: 'dist/yargs/v17.js',
        names: { argsert: 'argsert', isPromise: 'isPromise', objFilter: 'objFilter', Parser: 'Parser', parseCommand: 'parseCommand', YError: 'YError' },
      },
    },
    // Stryker restore all
    runner: 'mocha',
    // `fixtures/`, `esm/` and `deno/` are copied too and hold no `*.cjs`, so the walk grades
    // nothing in them and there is nothing to declare: 17's ESM suite (`test:esm` upstream)
    // and its Deno suite are `.mjs` and `.ts`, never run by this mocha.
    ungradedDirs: [
      {
        dir: 'helpers',
        why: '`utils.cjs`, the output-capture helper the top-level tests require. A helper, never a test.',
      },
    ],
    preamble: 'before.cjs',
    timeoutMs: 12_000,
    extraDirs: ['locales'],
    surfaceFiles: ['lib/yargs-factory.ts', 'lib/typings/yargs-parser-types.ts', 'helpers/index.js'],
    pinnedVersion: '17.7.3',
    // Upstream's devDependencies the suite requires by name, at the newest release inside the
    // range 17.7.3 declares — chai 4 is CommonJS where the workspace's 6 is not, and mocha 9 is
    // what the suite was written against. The incumbent itself, for the control.
    suiteDeps: [
      'yargs@17.7.3',
      // Named so it is the top-level copy. mocha 9 brings yargs-parser 20 through its own
      // yargs 16, npm hoisted that one, and yargs 17's 21 went nested under it — so the
      // suite's `require('yargs-parser')` and the incumbent's were two packages, and
      // `yargs.Parser.should.equal(Parser)` failed against yargs itself.
      'yargs-parser@21.1.1',
      'chai@4.5.0',
      'chalk@4.1.2',
      'cpr@3.0.1',
      'cross-spawn@7.0.6',
      'hashish@0.0.4',
      'mocha@9.2.2',
      'rimraf@3.0.2',
      'which@2.0.2',
      'yargs-test-extends@1.0.1',
    ],
    controlFailures: {
      count: 1,
      // Stryker disable next-line StringLiteral: a subtraction's written reason, which the compatibility page publishes and `scripts/compat-page-subtractions.test.ts` holds the page to, outside this package's suite
      why: "`helpers > applyExtends > exposes applyExtends helper` extends `./package.json` from the cwd and asserts its `name` is `yargs`. The cwd is the vendored root, whose manifest is deliberately `@vendored/yargs-17-suite` (`rootPackage()` — upstream's name would let Node's self-reference resolve `yargs` to a file that is not here). The current-major row's two allowed failures are the same lookup reading the same file.",
    },
    // Stryker disable next-line StringLiteral: graded in another process: the compat ratchet's `--majors` and `--majors --control` runs read this row against `baseline/majors/yargs-17.json` (793 of 794), and a mutant here moves one of those counts
    target: 'burgee/yargs/v17',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**2026-10-19: level and claimed — `burgee/yargs/v17` 793 / 794 against a control of 793 / 794 (`previous-majors` R3–R5), so `SUPPORTED_MAJORS.yargs` is `[17, 18]`.** The one miss is the control's own, above. Four things, each found by the suite and none by reading the changelog. **The singleton (R4):** `require('burgee/yargs/v17')` reaches `dist/yargs/v17.cjs`, CommonJS on purpose: every `beforeEach` busts the require cache and requires the entry again to get an instance over the `process.argv` it has just set, and an ES module is evaluated once per process whatever the cache says — an ESM singleton kept the first `process.argv` and the last instance a test built, and read 772. **`yargs/yargs` is not the singleton:** `helpers.cjs` counts the keys of `require('yargs/yargs')` and wants three, so 17's factory-with-statics is its own entry, `burgee/yargs/v17/yargs`, and the second import names it (`HostImport.target`); `yargs-parser` names `burgee/yargs/parser`, which a program on either major is migrated to. **The string table (R3):** 18's constructor sets `en_US` on every instance and 17's leaves the table alone, and 17's table is made per load of its build, so a locale one test updated (`OPTIONS!`) is not the next file's, and the constructor's `en_US` is not 17's `en`; fourteen cases. **`commandDir()` (R3):** 17 walks with `require-directory` — depth first, `include` and `exclude` against the path, `visit` handed the module itself (18's prototype-less copy has no `.should`) — and names a command module that names no command by finding it in `require.cache` (`whichModule`). Plus `YARGS_MIN_NODE_VERSION`, which 17's CommonJS entry reads at load. All of it is in `burgee/yargs/v17`'s own modules (`yargs/v17-factory.ts`, `yargs/v17.cts`); `burgee/yargs` gains one optional `CommandInstance` on its platform shim, and `burgee/yargs` still grades 816 / 816. `targetInternals` serves `../build/index.cjs` from `dist/yargs/v17.js`'s namespace, in CommonJS at that path, so `parser.cjs` reads `Parser` and `usage.cjs` reads `YError` from the entry rather than off an instance; the internals line is 23 / 23 with it. The paragraph below is the row before the entry. **Measured 2026-09-24: 191 / 794, 24.1%, against a control of 793 / 794 — 17 is graded and not claimed** (`SUPPORTED_MAJORS.yargs` is `[18]`). It is one decision of 18's, not 603 gaps: **17's `require('yargs')` is a singleton** — an instance already bound to `process.argv`, with every method on the required object — and 18 removed it, so the façade, which speaks 18, hands a `require()` caller the factory. Every file but three opens with `yargs.getInternalMethods().reset()` or `require('../../').help(…)` on that object, so the `beforeEach` of `Command`, `Completion`, `usage tests` and `validation tests` throws `yargs.getInternalMethods is not a function` and mocha abandons the rest of each block: **274 of the 794 register at all**, and the 520 that never run are counted against the row, not dropped. Of the 83 that register and fail, the named groups are the same cause seen from the inside: the 14 `integration tests` spawn fixtures that call `require('../../').help('help')`; `helpers` wants 17's `yargs/yargs` statics (`applyExtends`, `Parser`, `hideBin`) on the factory, where 18 moved them to `yargs/helpers`; `should expose yargs-parser as Parser` reads `Parser` off 17's build bundle; and the `yargs dsl tests` failures (`$0` from the bin name, electron argv, `locale`, `env`, `terminalWidth`, the minimum-Node check) each drive the singleton or its module-scope state. Three harness fixes were needed before the control read 793 and none moved an assertion: the mocha 9 CLI path (`mochaCli`), a top-level `yargs-parser@21.1.1` in `suiteDeps`, and a CommonJS shim that evicts the incumbent only when the suite busted the shim (`cjsLoad`) with the internal `build/index.cjs` a link to the incumbent's own on a control run (`linksInternal`).",
  },
  {
    // string-width 8, kept graded when the current row moved to 9.0.0, because 8 is the major
    // `SUPPORTED_MAJORS` claimed until then and a claim does not lapse by a bump. 8 is also
    // what slice-ansi 10, wrap-ansi 10, cli-truncate 6, widest-line 6, boxen 9 and ink 8 still
    // resolve, and `linegauge/v8` — 8.3.0's rules, the measurement `slice` and `wrap` use — is
    // the entry graded here. The suite is the one the current row graded until 2026-11-13,
    // re-vendored at the same tag, and the incumbent is installed beside it so the control is 8.3.0
    // itself whatever the root resolves (D-20261113-string-width-9).
    // Stryker disable all: graded in another process: the compat ratchet's `--majors` and `--majors --control` runs read this row against `baseline/majors/string-width-8.json` (233 of 233), and a mutant here moves one of those counts
    name: 'string-width-8',
    npmName: 'string-width',
    majorOf: 'string-width',
    repo: 'https://github.com/sindresorhus/string-width',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    pinnedVersion: '8.3.0',
    suiteDeps: ['string-width@8.3.0'],
    target: 'linegauge/v8',
    status: 'active',
    note: '**Measured 2026-11-13: 233 / 233 against a control of 233 / 233, level and claimed** (`SUPPORTED_MAJORS["string-width"]` is `[8, 9]`). `linegauge/v8` is the measurement the current row graded 233 / 233 until 9.0.0, unchanged; the root moved to 9.0.0\'s rules.',
  },
  // Stryker restore all
  {
    // slice-ansi 7, kept graded when the current row moved to 9 (burgee#317), because 7 is
    // the major `SUPPORTED_MAJORS` claimed until then and a claim does not lapse by a bump:
    // it is either graded level here or withdrawn. The suite is the one the current row
    // graded until 2026-09-27, re-vendored at the same tag, and the incumbent is installed
    // beside it so the control is 7.1.2 itself and not the workspace's 9.
    name: 'slice-ansi-7',
    npmName: 'slice-ansi',
    majorOf: 'slice-ansi',
    repo: 'https://github.com/chalk/slice-ansi',
    testDir: '.',
    testGlob: 'test.js',
    imports: [{ upstream: './index.js', subpath: '', reexportDefault: true }],
    surfaceFiles: ['index.d.ts', 'index.js'],
    runner: 'ava',
    pinnedVersion: '7.1.2',
    suiteDeps: ['slice-ansi@7.1.2', 'random-item@4.0.1'],
    target: 'linegauge/slice',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Measured 2026-09-27: 14 / 15 against a control of 15 / 15 — 7 is graded and not claimed** (`SUPPORTED_MAJORS['slice-ansi']` is `[9]`). The one that fails is `supports unicode surrogate pairs`, and it is the same assertion as 9's with the opposite answer: 7's suite wants `slice('a🈀BC', 0, 2)` to be `a🈀` — the wide `U+1F200` included although it runs one column past the end — and 9's wants `a`. `linegauge/slice` rounds inward, as 9 does and as `truncate` needs, so it cannot pass both majors' version of that case, and it passes 9's. Until 2026-09-27 this suite *was* the current row and read 15 / 15, the rounding then being outward. `slice links` is still `test.failing()` in 7 and still passes here, counted as `exceeded`.",
  },
  {
    name: 'dotenv-17',
    npmName: 'dotenv',
    majorOf: 'dotenv',
    repo: 'https://github.com/motdotla/dotenv',
    testDir: 'tests',
    testGlob: 'test-*.js',
    imports: [{ upstream: '../lib/main', subpath: '/dotenv', reexportDefault: true, control: 'dotenv' }],
    // 17's fixtures, `.env.vault` among them, and the root `config.js` its `test-config-cli.js`
    // preloads.
    extraDirs: ['config.js', 'tests/.env', 'tests/.env-multiline', 'tests/.env.local', 'tests/.env.multiline', 'tests/.env.vault'],
    surfaceFiles: ['lib/main.d.ts', 'lib/main.js'],
    // The root `config.js` requires `./lib/main`, which no test imports by that path, so the walk
    // does not shim it; 17 ships the file itself, so the control links to it.
    entries: [{ at: 'lib/main.js', control: 'lib/main.js', target: '/dotenv', names: DOTENV_NAMES }],
    runner: 'tap',
    pinnedVersion: '17.4.2',
    suiteDeps: ['dotenv@17.4.2', 'tap@19.2.0', 'sinon@14.0.2', 'decache@4.6.2'],
    target: 'seniority',
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Measured 2026-10-06: 107 / 141 against a control of 141 / 141 — 17 is graded and not claimed** (`SUPPORTED_MAJORS.dotenv` is `[18]`, the current major). Since the façade speaks 18 the 34 are 18's own changes: 23 vault and `decrypt` cases and 2 tips, all deleted in 18; 6 that expect `config()`'s line on `console.log`, which 18 writes to `console.error`; and 3 in `test-config-cli.js`, whose preload requires 17's deleted `lib/cli-options` and `lib/env-options`. Before that, at 106: The 35 are the ones the current row's history names for 17.4.2: the vault and `DOTENV_KEY` cases and the dotenvx tips, which seniority declines, and the cases that load 17's private `lib/*` modules. The control needs one `entries` file, `lib/main.js`, because the root `config.js` requires `./lib/main` and no test imports it by that path. This was the current row until 18.0.5 was vendored; its history is the `dotenv` row's note.",
  },
  {
    name: 'ink-6',
    npmName: 'ink',
    majorOf: 'ink',
    repo: 'https://github.com/vadimdemedes/ink',
    testDir: 'test',
    testGlob: '*.{ts,tsx}',
    internalDir: 'src',
    publishedInternalDir: 'build',
    imports: [{ upstream: '../src/index.js', subpath: '', reexportDefault: false }],
    extraDirs: ['tsconfig.json'],
    ungradedDirs: [
      {
        dir: 'helpers',
        why: "Seven modules the tests import — `render-to-string.ts`, `create-stdout.ts`, `create-stdin.ts`, `test-renderer.ts`, `force-colors.ts`, and `run.ts` and `term.ts`, which spawn a fixture under `node-pty`. Upstream's own `ava.files` excludes the directory (`!test/helpers/**/*`); none of them declares a case.",
      },
      {
        dir: 'fixtures',
        why: "Twenty-eight TSX programs `run.ts` and `term.ts` spawn in a pseudo-terminal (`node --import=tsx fixtures/<name>.tsx`) for the cases that need a real TTY: `exit`, raw mode, `useInput` keystrokes, erase and `<Static>` in a short viewport. Upstream's `ava.files` excludes them (`!test/fixtures/**/*`); each renders an app and exits, and grades nothing on its own.",
      },
    ],
    avaConfig: {
      workerThreads: false,
      serial: true,
      files: ['test/**/*', '!test/helpers/**/*', '!test/fixtures/**/*'],
      extensions: { ts: 'module', tsx: 'module' },
      nodeArguments: ['--import=tsx'],
    },
    env: { FORCE_COLOR: 'true', CI: 'false' },
    pinnedVersion: '6.8.0',
    suiteDeps: [
      'ink@6.8.0',
      'ava@5.3.1',
      'tsx@4.23.15',
      '@sindresorhus/tsconfig@7.0.0',
      'react@19.3.0',
      'node-pty@1.2.0-beta.15',
      'sinon@21.1.2',
      '@sinonjs/fake-timers@15.4.0',
      'delay@7.0.0',
      'strip-ansi@7.2.0',
      'chalk@5.6.2',
      'ansi-escapes@7.3.0',
      'boxen@8.0.1',
      'slice-ansi@8.0.0',
      'patch-console@2.0.0',
      'is-in-ci@2.0.0',
      'indent-string@5.0.0',
      'cli-boxes@3.0.0',
    ],
    surfaceFiles: ['src/index.ts'],
    runner: 'ava',
    excludes: [
      { match: "background › Box background with hex color", exact: true, why: "The suite raises colour on **its own** chalk singleton (`helpers/force-colors.ts`, `chalk.level = 3` before each case), which ink shares because ink colours through that same module. controlroom/ink colours through roundel, whose level is roundel's policy read from the environment and is nobody's singleton: under the oracle's `FORCE_COLOR=true` it is 1 on a laptop and 3 on GitHub Actions (supports-color's CI table, which roundel's policy reproduces), so the same case passed on one runner and failed on the other. Excluded so both runners publish one number; the drop-in's colour is graded by every other colour case in the suite, at the level the environment gives both implementations (D-20261005-controlroom-ink-drop-in)." },
      { match: "background › Box background with rgb color", exact: true, why: "The suite raises colour on **its own** chalk singleton (`helpers/force-colors.ts`, `chalk.level = 3` before each case), which ink shares because ink colours through that same module. controlroom/ink colours through roundel, whose level is roundel's policy read from the environment and is nobody's singleton: under the oracle's `FORCE_COLOR=true` it is 1 on a laptop and 3 on GitHub Actions (supports-color's CI table, which roundel's policy reproduces), so the same case passed on one runner and failed on the other. Excluded so both runners publish one number; the drop-in's colour is graded by every other colour case in the suite, at the level the environment gives both implementations (D-20261005-controlroom-ink-drop-in)." },
      { match: "background › Box background with ansi256 color", exact: true, why: "The suite raises colour on **its own** chalk singleton (`helpers/force-colors.ts`, `chalk.level = 3` before each case), which ink shares because ink colours through that same module. controlroom/ink colours through roundel, whose level is roundel's policy read from the environment and is nobody's singleton: under the oracle's `FORCE_COLOR=true` it is 1 on a laptop and 3 on GitHub Actions (supports-color's CI table, which roundel's policy reproduces), so the same case passed on one runner and failed on the other. Excluded so both runners publish one number; the drop-in's colour is graded by every other colour case in the suite, at the level the environment gives both implementations (D-20261005-controlroom-ink-drop-in)." },
      { match: "background › Box background fills with hex color", exact: true, why: "The suite raises colour on **its own** chalk singleton (`helpers/force-colors.ts`, `chalk.level = 3` before each case), which ink shares because ink colours through that same module. controlroom/ink colours through roundel, whose level is roundel's policy read from the environment and is nobody's singleton: under the oracle's `FORCE_COLOR=true` it is 1 on a laptop and 3 on GitHub Actions (supports-color's CI table, which roundel's policy reproduces), so the same case passed on one runner and failed on the other. Excluded so both runners publish one number; the drop-in's colour is graded by every other colour case in the suite, at the level the environment gives both implementations (D-20261005-controlroom-ink-drop-in)." },
      { match: "background › Box background fills with rgb color", exact: true, why: "The suite raises colour on **its own** chalk singleton (`helpers/force-colors.ts`, `chalk.level = 3` before each case), which ink shares because ink colours through that same module. controlroom/ink colours through roundel, whose level is roundel's policy read from the environment and is nobody's singleton: under the oracle's `FORCE_COLOR=true` it is 1 on a laptop and 3 on GitHub Actions (supports-color's CI table, which roundel's policy reproduces), so the same case passed on one runner and failed on the other. Excluded so both runners publish one number; the drop-in's colour is graded by every other colour case in the suite, at the level the environment gives both implementations (D-20261005-controlroom-ink-drop-in)." },
      { match: "background › Box background fills with ansi256 color", exact: true, why: "The suite raises colour on **its own** chalk singleton (`helpers/force-colors.ts`, `chalk.level = 3` before each case), which ink shares because ink colours through that same module. controlroom/ink colours through roundel, whose level is roundel's policy read from the environment and is nobody's singleton: under the oracle's `FORCE_COLOR=true` it is 1 on a laptop and 3 on GitHub Actions (supports-color's CI table, which roundel's policy reproduces), so the same case passed on one runner and failed on the other. Excluded so both runners publish one number; the drop-in's colour is graded by every other colour case in the suite, at the level the environment gives both implementations (D-20261005-controlroom-ink-drop-in)." },
      { match: "background › Box background with hex color - concurrent", exact: true, why: "The suite raises colour on **its own** chalk singleton (`helpers/force-colors.ts`, `chalk.level = 3` before each case), which ink shares because ink colours through that same module. controlroom/ink colours through roundel, whose level is roundel's policy read from the environment and is nobody's singleton: under the oracle's `FORCE_COLOR=true` it is 1 on a laptop and 3 on GitHub Actions (supports-color's CI table, which roundel's policy reproduces), so the same case passed on one runner and failed on the other. Excluded so both runners publish one number; the drop-in's colour is graded by every other colour case in the suite, at the level the environment gives both implementations (D-20261005-controlroom-ink-drop-in)." },
      { match: "text › text with ansi256 color", exact: true, why: "chalk 5, which ink 6.8 uses, emits `ansi256()` unchanged at level 1 (`\\u001B[38;5;194m`); chalk 6, which `roundel/chalk` is graded against, downsamples it to the nearest of the sixteen colours at level 1 (`chalk.js` asserts `new Chalk({level: 1}).ansi256(196)` is `\\u001B[91m`). The drop-in colours through roundel, so at level 1 it follows chalk 6. The case passes wherever the level is 2 or more (GitHub Actions) and fails on a laptop at level 1, so it is excluded rather than left to read differently per runner (D-20261005-controlroom-ink-drop-in)." },
      { match: "text › text with ansi256 background color", exact: true, why: "chalk 5, which ink 6.8 uses, emits `ansi256()` unchanged at level 1 (`\\u001B[38;5;194m`); chalk 6, which `roundel/chalk` is graded against, downsamples it to the nearest of the sixteen colours at level 1 (`chalk.js` asserts `new Chalk({level: 1}).ansi256(196)` is `\\u001B[91m`). The drop-in colours through roundel, so at level 1 it follows chalk 6. The case passes wherever the level is 2 or more (GitHub Actions) and fails on a laptop at level 1, so it is excluded rather than left to read differently per runner (D-20261005-controlroom-ink-drop-in)." },
    ],
    // R11 built `controlroom/ink`, and the change that built it moved this row from the root,
    // as D-006 and D-007 asked and as `caique` moved to `caique/inquirer`.
    target: 'controlroom/ink',
    peers: ['react', 'react-reconciler'],
    targetInternals: {
      'src/write-synchronized.js': { file: 'dist/ink/terminal.js', names: { bsu: 'bsu', esu: 'esu' } },
      'src/parse-keypress.js': { file: 'dist/ink/keypress.js', names: { default: 'parseKeypress' } },
    },
    status: 'active',
    // Stryker disable next-line StringLiteral: an active row's note is its maintainers' log and nothing reads it — `Host.note` is rendered only for a row that is not active (compat-page), so emptying it changes no grade, page or output.
    note: "**Measured 2026-10-06: 540 / 584 against a control of 584 / 584 — 6 is graded and not claimed** (`SUPPORTED_MAJORS.ink` is `[8]`). This is the suite the `ink` row graded until 8.0.0 was vendored, re-vendored here byte for byte at v6.8.0 with the same harness, exclusions and internals. `controlroom/ink` follows ink 8 where the two majors disagree, so 44 cases of 6's suite assert what 8 changed: the cursor and frame protocol (`cursor.tsx` 7, `render.tsx` erase and throttle cases 9, `terminal-resize.tsx` 4), the kitty protocol negotiated through the input stream and Delete read as Backspace (`kitty-keyboard.tsx` 10, `hooks-use-input*.tsx` 3), the error overview's stack, focus that `disableFocus` clears, raw mode released a microtask later, and `<Static>`'s final render. Each is ink 8's behaviour, pinned by ink 8's own suite in the row above.",
  },
];

/** Every host the oracle grades: the current majors, then the previous ones (C1). */
export const gradable = (): Host[] => [...active(), ...PREVIOUS_MAJORS];

/** A host by key, current major or previous. */
export const hostNamed = (name: string): Host | undefined => [...HOSTS, ...PREVIOUS_MAJORS].find((h) => h.name === name);
