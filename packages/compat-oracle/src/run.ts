/**
 * Runs a host's own vendored suite against whatever `COMPAT_TARGET` names, and
 * reports the rate.
 *
 * The suite is the host's, unedited apart from the import specifiers the vendor step
 * rewrites. That is the whole point: a compatibility claim graded by tests we wrote
 * would be graded by our reading of the host's behaviour, which is the thing under test.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { testFiles } from './discover.js';
import { type Exclusion, exclusionsHere, type Host, type HostEntry, type HostImport } from './hosts.js';
import { execFile, spawnSync } from './spawn.js';
import { declarationName, type TsdFailure, type TsdReport, tsdTap } from './tsd.js';
import { type TwistRun, twistTap } from './twist.js';
import { type UvuRun, uvuTap } from './uvu.js';
import { readSuiteDeps, shimName, splitSpec } from './vendor.js';

export interface Grade {
  /**
   * R7 — the passing count of every attempt, when the first one fell and the row was graded
   * again (`repeatAndAgree`). Present only on a row that was re-run, so its absence means the
   * first attempt stood; a list whose last entry recovered is a flake, named rather than silent.
   */
  attempts?: number[];
  host: string;
  target: string;
  files: number;
  /** Tests that registered in this run. Lower than `reference` while files fail to import. */
  tests: number;
  passed: number;
  failed: number;
  /** Tests that skipped themselves in this environment (an OS-only case); reported, never counted. */
  skipped: number;
  /**
   * Cases the incumbent's own suite marks `failing` — it cannot do them and says so — which
   * the target then **passes**. Counted as passes, and named, because a silent reclassification
   * is how a grader starts flattering itself.
   */
  exceeded?: number;
  /**
   * The suite's size when graded against the real host — the honest denominator. A file
   * that throws on import registers as one test instead of its twenty, so measuring
   * against `tests` would flatter a partial implementation badly.
   */
  reference: number;
  rate: number;
  /** The suite could not be run at all — a broken oracle, and it fails CI. */
  error?: string;
  /** The suite reached a known outcome that needs a word, e.g. the target is not built yet. */
  note?: string;
  /**
   * Files that test only the host's internal file layout: run and counted, never part of
   * the gate. Passing them would mean copying the host, not being compatible with it.
   */
  internals?: { files: number; tests: number; passed: number };
  /**
   * How the row was graded, when it was not graded case by case.
   *
   * Absent is the normal thing: a TAP dialect with one line per case, so `passed` is a count
   * of assertions somebody wrote. `'exit-code'` means the suite prints nothing a parser can
   * read (rc's three scripts are bare `assert` calls and `console.log`), so the whole suite
   * is one bit — it ran and exited 0, or it did not. That is a **weaker** measurement than
   * every other row's, and it is recorded rather than inferred so the row says so on its
   * face and `report.ts` can refuse a row that quietly becomes one.
   */
  mode?: 'exit-code';
}

const BYTES_PER_KIB = 1024;
const KIB_PER_MIB = 1024;
/** A fully-failing 1,300-test suite emits a few MB of TAP diagnostic; 64 MiB is ample. */
const MAX_OUTPUT_MIB = 64;
const MAX_OUTPUT_BYTES = MAX_OUTPUT_MIB * KIB_PER_MIB * BYTES_PER_KIB;
/** How much of a spawn failure's message to keep in the grade. */
const ERROR_EXCERPT = 200;
/** mocha's own default, used when a host declares none. */
const DEFAULT_TIMEOUT_MS = 2000;
const SUITE_TIMEOUT_MS = 300_000;
/** A suite-local `npm install` of a handful of small packages; generous, and bounded. */
const INSTALL_TIMEOUT_MS = 300_000;

// Static, because the three labels are ours and a runtime RegExp invites the question
// of where its pattern came from.
const TAP_TESTS = /^# tests (\d+)$/m;
/** vitest's `tap-flat`: a plan and one line per test, and no summary lines at all. */
const TAP_PLAN = /^1\.\.(\d+)$/m;
/** Anchored at column zero: a nested TAP body indents its own `ok` lines. */
const FLAT_OK = /^ok \d+/;
const FLAT_NOT_OK = /^not ok \d+/;
const FLAT_SKIP = /#\s*SKIP/i;
const TAP_PASS = /^# pass (\d+)$/m;
const TAP_FAIL = /^# fail (\d+)$/m;
/**
 * node:test's summary line is `# skipped n`, ava's `# skip n` (and only when n > 0); mocha
 * has none and marks each pending test with a directive instead.
 */
const TAP_SKIPPED = /^# skip(?:ped)? (\d+)$/m;
const TAP_OK = /^\s*ok \d+/;
/**
 * ava's wording for a `test.failing()` case whose assertions all passed. It reports that as
 * `not ok`, because from the incumbent's side an unexpected pass means a stale annotation to
 * clean up — but the statement it makes is about *its own* expectation, not about the code
 * under test. `slice-ansi` marks `slice links` failing (it cannot round-trip an `OSC 8`
 * hyperlink); linegauge can, so the assertion succeeds and the suite calls it a failure.
 *
 * Counting that against us pinned the row at 14/15 on the strength of a case we do better.
 *
 * It cannot misfire on a control run: there the incumbent really does fail the case, the
 * `test.failing` succeeds as annotated, and ava prints a plain `ok` with no diagnostic.
 */
const AVA_UNEXPECTED_PASS = /Test was expected to fail, but succeeded/g;
/** node:test's todo summary line; supertap, ava's reporter, prints none. */
const TAP_TODO = /^# todo \d+$/m;
/** A case line carrying the TODO directive, as supertap prints a `test.todo()`. */
const AVA_TODO = /^not ok \d+ .*# TODO$/;

function count(pattern: RegExp, output: string): number {
  const found = pattern.exec(output);
  // Every pattern passed here has one capture group, so a match always carries it.
  return found === null ? 0 : Number(found[1]);
}

/**
 * Parsed from `--test-reporter=tap` (node), `--reporter tap` (mocha) or `--tap` (ava); all
 * three print the same three summary lines. Chosen over the default reporters because TAP
 * is the stable machine-readable one.
 */
export function parseNodeTest(output: string): { tests: number; passed: number; failed: number; skipped: number; exceeded: number } {
  // Two ways a skip shows up, and they mean different things about the totals.
  //
  // A runner that PRINTS a skip summary counted the skip in `# tests` and left it out of
  // `# pass` — measured on node:test 24.18.0 (`# tests 3 / # pass 2 / # skipped 1`) and
  // stated by supertap for ava. There the subtraction belongs on `tests` alone.
  //
  // mocha prints no such line: the skip is visible only as an inline `# SKIP`, and its
  // summary has already left it out of BOTH totals — measured (`ok 3 … # SKIP -` with
  // `# tests 2 / # pass 2`). Subtracting there took it off a count that never held it,
  // which is how yargs came to report 804 passing out of 803 run: an impossible number,
  // and wrong in the direction that flatters.
  const summarySkips = TAP_SKIPPED.test(output) ? count(TAP_SKIPPED, output) : 0;
  const inlineSkips = output.split('\n').filter((l) => TAP_OK.test(l) && l.includes('# SKIP')).length;
  const skipped = summarySkips || inlineSkips;
  const exceeded = [...output.matchAll(AVA_UNEXPECTED_PASS)].length;
  // A `test.todo()` is a title with no body — upstream saying a case is not written yet. ava's
  // reporter (supertap) prints it `not ok … # TODO` and adds it to `# fail` while leaving it out
  // of `# tests`, so ink's one todo (`useStderr - write to stderr`) read as a failure of ink
  // itself. It is neither a pass nor a failure of anything. node:test prints its own `# todo`
  // summary and keeps todos out of `# fail` already, so the subtraction is for the dialect
  // without that line only.
  const todos = TAP_TODO.test(output) ? 0 : output.split('\n').filter((l) => AVA_TODO.test(l)).length;
  return {
    tests: count(TAP_TESTS, output) - summarySkips,
    passed: count(TAP_PASS, output) + exceeded,
    failed: count(TAP_FAIL, output) - exceeded - todos,
    skipped,
    exceeded,
  };
}

/**
 * The other TAP dialect. node:test and mocha both print `# tests / # pass / # fail`;
 * vitest's `tap-flat` prints a plan line and one `ok`/`not ok` per test and stops, so the
 * counts have to be read off the lines themselves. (`--reporter=tap` is nested, which is
 * worse: the counts are then per file rather than per test.)
 */
/** A flat TAP case line's title: `not ok 3 - stderr # SKIP` is `stderr`. */
const titleOf = (line: string): string | undefined => /^(?:not )?ok \d+ - (.*?)(?: # .*)?$/.exec(line)?.[1];
const excludedBy = (line: string, e: Exclusion): boolean => (e.exact === true ? titleOf(line) === e.match : line.includes(e.match));

export function parseFlatTap(output: string, excludes: Exclusion[] = []): { tests: number; passed: number; failed: number; skipped: number } {
  const lines = output.split('\n').filter((l) => !excludes.some((e) => excludedBy(l, e)));
  const ok = lines.filter((l) => FLAT_OK.test(l));
  const skipped = ok.filter((l) => FLAT_SKIP.test(l)).length;
  const passed = ok.length - skipped;
  const failed = lines.filter((l) => FLAT_NOT_OK.test(l)).length;
  // A test that skipped itself passed for no one and fails no one: reported, never counted.
  return { tests: passed + failed, passed, failed, skipped };
}

/**
 * Declared exclusions that matched no case in this run. An exclusion is a *subtraction from
 * the published number*, so one that quietly stops applying — a title reworded upstream, a
 * file renamed — must be as loud as one that quietly starts. Reported as an error, never as
 * a silent zero.
 */
export function unmatchedExclusions(output: string, excludes: Exclusion[]): string[] {
  const cases = output.split('\n').filter((l) => FLAT_OK.test(l) || FLAT_NOT_OK.test(l));
  return excludes.filter((e) => !cases.some((l) => excludedBy(l, e))).map((e) => e.match);
}

type Summary = Pick<Grade, 'files' | 'tests' | 'passed' | 'failed' | 'skipped' | 'exceeded' | 'reference' | 'rate' | 'error'>;

/**
 * A counted summary less the declared exclusions. The summary is counts, not names, so an
 * exclusion is subtracted by the case lines it matches — ava prints one per case (A27). A run
 * with no case lines has nothing to exclude *by*, and an exclusion that silently does nothing
 * is worse than a refusal.
 */
function summaryExcluding(output: string, files: number, reference: number, { excludes, requireMatch }: { excludes: Exclusion[]; requireMatch: boolean | undefined }): Summary {
  const cases = output.split('\n').filter((l) => FLAT_OK.test(l) || FLAT_NOT_OK.test(l));
  const broken = (error: string): Summary => ({ files, tests: 0, passed: 0, failed: 0, skipped: 0, reference, rate: 0, error });
  if (cases.length === 0) return broken(`${excludes.length} exclusion(s) declared, but this runner's TAP carries no per-case names to exclude by`);
  const missed = requireMatch === true ? unmatchedExclusions(output, excludes) : [];
  if (missed.length > 0) return broken(`exclusion matched no case: ${missed.join(', ')}`);
  const out = cases.filter((l) => excludes.some((e) => excludedBy(l, e)));
  const passedOut = out.filter((l) => FLAT_OK.test(l) && !FLAT_SKIP.test(l)).length;
  const failedOut = out.filter((l) => FLAT_NOT_OK.test(l)).length;
  const counted = parseNodeTest(output);
  return rate(files, { ...counted, tests: counted.tests - passedOut - failedOut, passed: counted.passed - passedOut, failed: counted.failed - failedOut }, reference);
}

/**
 * Turn a runner's stdout into a grade. Pure, so the one case that has silently read as
 * "0 passing" three separate times — output present but no `# tests` summary, because a
 * test called process.exit() and killed the runner — is an *error*, and is tested as one.
 */
/**
 * How the gate treats declared exclusions on this run. `requireMatch` is the control's
 * bar: it is the run that fixes the reference, so an exclusion that no longer matches
 * anything has to be loud there.
 */
export interface Gate {
  excludes?: Exclusion[];
  requireMatch?: boolean;
}

export function summarize(output: string, files: number, reference: number, gate: Gate = {}): Summary {
  const excludes = gate.excludes ?? [];
  const broken = (error: string): Summary => ({ files, tests: 0, passed: 0, failed: 0, skipped: 0, reference, rate: 0, error });
  // Summary lines win where they exist: node:test prints a plan *and* a summary, and the
  // summary is the runner's own count rather than one inferred from its lines.
  if (TAP_TESTS.test(output)) {
    if (excludes.length === 0) return rate(files, parseNodeTest(output), reference);
    return summaryExcluding(output, files, reference, { excludes, requireMatch: gate.requireMatch });
  }
  // A plan and no summary is vitest's dialect. Without either, the runner was killed
  // mid-run — and its `ok` lines must not be counted, or a suite that died at test 72
  // reports 72 passing and clears the gate. That has read as a grade once already.
  if (TAP_PLAN.test(output)) {
    // Only the control has to *find* every exclusion. It is the run that fixes the
    // reference, so a title reworded upstream must be loud there. A target run legitimately
    // registers nothing from a file whose import failed — an implementation that does not
    // exist yet is not a stale exclusion — but the exclusions still apply to whatever it
    // did register, or a target would collect the nine cases that pass for everyone.
    const missed = gate.requireMatch === true ? unmatchedExclusions(output, excludes) : [];
    if (missed.length > 0) return broken(`exclusion matched no case: ${missed.join(', ')}`);
    return rate(files, parseFlatTap(output, excludes), reference);
  }
  return broken('suite exited before its summary (process.exit() inside a test?)');
}

/**
 * The grade for a suite that has no reporter to ask: one bit for the whole run.
 *
 * rc's `npm test` is `node test/test.js`, a file of bare `assert` calls that prints its
 * config objects and nothing else. There is no case name to count, so counting is not
 * available and pretending otherwise would put a fabricated denominator on a published
 * page. `tests: 1` is the honest size of what was measured: the suite ran against this
 * target and exited 0, or it did not.
 *
 * `failures` names the files that exited non-zero, so a red row still says which script.
 */
export function summarizeExitCodes(failures: string[], files: number, reference: number): Summary & { mode: 'exit-code' } {
  const passed = failures.length === 0 ? 1 : 0;
  return { mode: 'exit-code', ...rate(files, { tests: 1, passed, failed: 1 - passed, skipped: 0 }, reference) };
}

function rate(files: number, counts: { tests: number; passed: number; failed: number; skipped: number; exceeded?: number }, reference: number): Summary {
  // The reference is the control's total; a run that registers *more* (a file that used to
  // fail to import now loads) proves the reference stale, and the larger count is the
  // honest denominator until the baseline is re-measured. A rate above 1 is never a score.
  const denominator = Math.max(reference, counts.tests);
  // Spread away when zero, rather than set to `undefined`: a row with nothing to report keeps
  // the baseline fragment it already had, byte for byte.
  const { exceeded, ...rest } = counts;
  return { files, ...rest, ...(exceeded ? { exceeded } : {}), reference, rate: denominator === 0 ? 0 : counts.passed / denominator };
}

const require = createRequire(import.meta.url);

/** Where a run says what it is doing, when anyone is listening. */
export type Write = (s: string) => void;
const silent: Write = () => undefined;

/**
 * A CommonJS resolver anchored at a directory, for packages installed beside a suite.
 *
 * Anchored *inside* its `node_modules`, where Node looks first anyway, because that is the
 * one place its self-reference rule does not reach: package-scope lookup stops at a
 * `node_modules` segment. A vendored root that takes the incumbent's own name
 * (`Host.selfExports`) would otherwise answer `resolve('dotenv')` with itself — the
 * generated entries — and the control would be linked to a shim of itself.
 */
const resolverAt = (dir: string): NodeJS.Require => createRequire(join(dir, 'node_modules', 'resolve.cjs'));

/** Whether a path resolves as a CommonJS module — extensionless specifiers included. */
function resolvesFileFrom(path: string, from: string): boolean {
  try {
    resolverAt(from).resolve(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * What `--control` grades against: the incumbent's real package. Equal to the host's key
 * for every host whose key *is* its npm name, and to `npmName` for the scoped ones whose
 * key had to be flattened to be a directory name and a baseline filename.
 */
export const controlName = (host: Host): string => host.npmName ?? host.name;

/**
 * The directory the suite's relative paths are written against — the sub-package's own
 * root in a monorepo, the vendored root everywhere else.
 */
const packageDirOf = (host: Host, hostDir: string): string => join(hostDir, host.packageDir ?? '');

/**
 * A target that does not exist yet grades as 0 of the reference, not as a broken oracle:
 * burgee/yargs is an honest 0 until wave 4 builds it and must not fail CI. Resolved as
 * ESM on purpose — burgee's exports map declares an `import` condition, so CJS
 * `require.resolve` reports a package that exists as missing.
 */
function missingTarget(host: Host, target: string): string | undefined {
  if (target === controlName(host)) return undefined;
  // An aliasing host's imports name the library it grades, which is the same on both runs;
  // what the target replaces is the alias, so the target itself is the one entry to find.
  const wanted = host.alias === undefined ? host.imports.map((e) => targetOf(e, target)) : [target];
  return wanted.find((spec) => {
    try {
      import.meta.resolve(spec);
      return false;
    } catch {
      return true;
    }
  });
}

/** What a target run re-exports for one import: its own `target`, or `<target><subpath>`. */
export const targetOf = (entry: HostImport, target: string): string => entry.target ?? `${target}${entry.subpath}`;

/** The source of one generated public shim. */
function shimSource(entry: HostImport, host: Host, target: string): string {
  const header = `// generated per run — COMPAT_TARGET=${target}`;
  // An aliasing host grades a library built on the incumbent, so the shim hands the suite that
  // library on both runs; the target arrives underneath it, through `aliasHook`.
  const own = target === controlName(host) || host.alias !== undefined;
  const from = own ? (entry.control ?? `${controlName(host)}${entry.subpath}`) : targetOf(entry, target);
  // A CommonJS shim hands the suite whatever `require()` of the implementation returns — the
  // `require` condition, where an ESM shim takes `import`. For a dual package that is a
  // different build: signal-exit's suite is written against `dist/cjs`, whose behaviour
  // differs from `dist/mjs` in exactly what `no-process.js` checks.
  //
  // It also evicts the implementation from the require cache when the suite busts the shim —
  // see `cjsLoad`, which both kinds of CommonJS shim share.
  if (host.shim === 'cjs') {
    // `reexportDefault` means the suite calls the module itself — node-which's `which(cmd)`.
    // `require()` of an ES module returns its namespace, so the default is unwrapped; a CJS
    // incumbent has none and is handed over whole, which is what it already was.
    const exported = entry.reexportDefault ? 'loaded?.default ?? loaded' : 'loaded';
    return `${header}\n${cjsLoad(from)}\nmodule.exports = ${exported};\n`;
  }
  // A suite that re-imports with a query string (`HostImport.fresh`): the module beneath is
  // imported by URL with this shim's own query, so a fresh shim is a fresh implementation.
  if (entry.fresh !== undefined) {
    const named = entry.fresh.map((name) => `export const ${name} = loaded.${name};\n`).join('');
    const own = entry.reexportDefault ? 'export default loaded.default;\n' : '';
    return `${header}\nconst loaded = await import(import.meta.resolve('${from}') + new URL(import.meta.url).search);\n${own}${named}`;
  }
  // `export *` never carries a default; yargs' entry has one and its tests use it.
  //
  // It does carry `'module.exports'` — the name `require()` of an ES module returns whole —
  // when the module under test exports it, and only then. This shim used to add it itself,
  // for every host with a default, on the target run as much as the control: a CJS fixture's
  // `require('../../')` got the callable from the shim, so `require('bellpull/cross-spawn')`
  // handing a real caller a namespace was never graded (2026-09-23). yargs' entry exports the
  // name, and so does each family drop-in whose incumbent's `require()` returns its default;
  // `scripts/drop-in-require-shape-lock.test.ts` checks that from outside the oracle.
  let withDefault = entry.reexportDefault ? `export { default } from '${from}';\n` : '';
  // A named export standing as the default (`HostImport.defaultExport`): the same name on
  // both runs, read off whichever module this run grades.
  if (entry.defaultExport !== undefined) withDefault = `export { ${entry.defaultExport} as default } from '${from}';\n`;
  return `${header}\nexport * from '${from}';\n${withDefault}`;
}

/**
 * The load half of a public CommonJS shim (`shim: 'cjs'`): resolve the implementation, evict
 * it when the suite has busted this shim, require it.
 *
 * A suite that busts the cache — `delete require.cache[require.resolve('../../')]` in
 * signal-exit's `process-gone.js`, yargs 17's `clearRequireCache()` — busts the path it names,
 * which is now the shim; without the eviction the re-required shim hands back the cached
 * implementation and the test measures the harness.
 *
 * **On a re-evaluation only, never the first.** A first evaluation stands where the suite's
 * first `require()` stood, and that returned whatever was cached — the instance the rest of
 * the process already holds. Evicting there too handed yargs 17's `parser.cjs` a second
 * `yargs-parser` beside the one the incumbent had loaded, and `yargs.Parser.should.equal(Parser)`
 * failed against yargs itself. The shim counts its own evaluations in a process-wide set, so
 * only the reload a suite asked for by busting the shim reaches the implementation.
 */
export function cjsLoad(from: string): string {
  return [
    `const target = require.resolve(${JSON.stringify(from)});`,
    "const seen = (globalThis[Symbol.for('compat-oracle.shim-loads')] ??= new Set());",
    'if (seen.has(__filename)) delete require.cache[target];',
    'seen.add(__filename);',
    'const loaded = require(target);',
  ].join('\n');
}

/**
 * One generated shim per import the suite uses, written statically beside the tests: the
 * suites do `import * as host from '../shim.js'` and read named exports, which a dynamic
 * `await import(target)` cannot provide. Writing them per run is what lets one vendored
 * suite grade any implementation.
 */
function writeShims(host: Host, hostDir: string, target: string, packageType: string): void {
  // The vendored package's own type decides the extension, and the vendor step wrote the
  // rewritten specifiers against the same rule — so the two always name one file.
  host.imports.forEach((entry, i) => {
    const shim = shimName(i, packageType, host.shim);
    writeFileSync(join(hostDir, shim), shimSource(entry, host, target));
    // A type suite imports the shim and reads its *declarations*: TypeScript resolves
    // `../shim.js` to `shim.d.ts` beside it, so the same `export *` is written there too and the
    // assertions are checked against whichever package this run grades.
    if (host.runner === 'tsd') writeFileSync(join(hostDir, declarationName(shim)), shimSource(entry, host, target));
  });
}

/**
 * The installed package's directory: its main entry, then up to the nearest package.json.
 *
 * `from` says where to resolve it: the workspace by default, and the vendored root for a
 * suite whose dependencies are installed beside it. A monorepo incumbent is installed
 * under `vendor/<host>/node_modules`, which the workspace's own resolver never reaches.
 */
function packageRoot(name: string, from?: string): string {
  const entry = from === undefined ? fileURLToPath(import.meta.resolve(name)) : resolverAt(from).resolve(name);
  let dir = dirname(entry);
  while (!existsSync(join(dir, 'package.json'))) dir = dirname(dir);
  return dir;
}

interface Source {
  internalFiles?: string[];
  internals?: string[];
}

/**
 * The suite's imports of the host's internal modules are left byte-identical; instead a
 * shim is written at that very path under the vendored root. The control gets the installed
 * host's own file by absolute path (its exports map blocks a deep import by name). A target
 * gets the target's main entry — the test wants the class, not the host's file layout — so
 * `import { Option } from '../lib/option.js'` resolves to our Option, and a test that then
 * fails is a real divergence rather than a whole file thrown away.
 */
/**
 * What one internal shim re-exports.
 *
 * A target run gets the target's main entry. A control run gets the installed host's own
 * file by absolute path — *when the package ships it*. A package that publishes only
 * `dist` does not, and re-exporting a path that does not exist fails the whole file to
 * load: clack's control read 124 / 578 with two of its files never registering. There the
 * control falls back to the package by name, which is the same thing the target run gets —
 * `@clack/prompts` re-exports both `autocomplete` and `S_BAR`.
 */
export function internalShimFrom(host: Host, { target, installed, rel }: { target: string; installed: string | undefined; rel: string }): string {
  if (installed === undefined) return target;
  // Resolved, not `existsSync`d. The suite writes these specifiers the way CommonJS reads
  // them — cli-table3's tests import `../src/cell`, and the file is `src/cell.js` — so a
  // plain existence check says "not shipped" for four files that are shipped, and sent all
  // 104 of its internal cases to the wrong module.
  const shipped = [rel, publishedAs(host, rel)].map((p) => join(installed, p)).find((at) => resolvesFileFrom(at, installed));
  return shipped ?? controlName(host);
}

/**
 * The path the published package carries an internal module at: `src/x.js` is `build/x.js`
 * for a host that declares `publishedInternalDir: 'build'`, and unchanged for every other.
 * A host that also declares `publishedInternalExtension: '.mjs'` ships it as `dist/x.mjs`.
 */
function publishedAs(host: Host, rel: string): string {
  const own = `${host.internalDir ?? 'lib'}/`;
  if (host.publishedInternalDir === undefined || !rel.startsWith(own)) return rel;
  const moved = `${host.publishedInternalDir}/${rel.slice(own.length)}`;
  return host.publishedInternalExtension === undefined ? moved : moved.replace(/\.js$/, host.publishedInternalExtension);
}

function writeInternalShims(host: Host, { hostDir, target, internals, packageType }: { hostDir: string; target: string; internals: string[]; packageType: string }): void {
  // A suite with its own dependencies has the incumbent under `vendor/<host>/node_modules`,
  // which the workspace's own resolver never reaches; everything else is a workspace package.
  const resolveFrom = host.suiteDeps === undefined ? undefined : hostDir;
  // Resolved only once there is a shim to point at the host's own file. It used to be
  // resolved before that check, so a host whose suite imports no internals still had to have
  // the incumbent installed — and when it was not, the oracle threw MODULE_NOT_FOUND out of
  // the middle of `grade()` and killed the whole run instead of reporting one graded error.
  const installed = internals.length > 0 && target === controlName(host) ? packageRoot(controlName(host), resolveFrom) : undefined;
  // Anchored at the sub-package, not the vendored root: `../src/common.js` from
  // `packages/prompts/test/` names `packages/prompts/src/common.js`.
  const anchor = packageDirOf(host, hostDir);
  for (const rel of internals) {
    const at = join(anchor, rel);
    mkdirSync(dirname(at), { recursive: true });
    const from = internalShimFrom(host, { target, installed, rel });
    // Only when the shim points at the target package: a control's `from` is the host's own
    // file, which already exports what the suite expects.
    const named = from === target ? host.internalExports?.[rel] : undefined;
    // The path's own extension outranks the package's type: yargs 17 is `type: module` and its
    // suite requires `../build/index.cjs`, which Node parses as CommonJS whatever the manifest
    // says — an `export *` written there is a syntax error that fails every file reaching it.
    const language = rel.endsWith('.cjs') ? 'commonjs' : packageType;
    // Unlinked first, never written through: on a control run of a `shim: 'cjs'` host this
    // path is a symlink into the installed incumbent, and `writeFileSync` on it would replace
    // the incumbent's own file with a shim that requires itself.
    rmSync(at, { force: true });
    if (linksInternal(host, { from, at })) continue;
    // A target run of a host that names the target's own module for this path (`targetInternals`).
    const own = from === target ? host.targetInternals?.[rel] : undefined;
    const body = own === undefined ? internalShimBody(from, language, named) : targetInternalBody(packageRoot(target), own, language);
    writeFileSync(at, `// generated per run — COMPAT_TARGET=${target}\n${body}`);
  }
}

/**
 * The shim at an internal path a target run fills from the target's own module
 * (`Host.targetInternals`): each name the suite imports, re-exported from the file by absolute
 * URL — an exports map blocks a deep import by name, as it does the control's.
 */
export function targetInternalBody(root: string, { file, names }: { file: string; names: Record<string, string> }, language?: string): string {
  if (language === 'commonjs') {
    const list = Object.entries(names).map(([as, name]) => `${as}: loaded.${name}`);
    return `const loaded = require(${JSON.stringify(join(root, file))});\nmodule.exports = { ${list.join(', ')} };\n`;
  }
  const list = Object.entries(names).map(([as, name]) => (as === name ? name : `${name} as ${as}`));
  return `export { ${list.join(', ')} } from '${pathToFileURL(join(root, file)).href}';\n`;
}

/**
 * The target-run body of one {@link HostEntry}: upstream's `index.js` with the two modules it
 * names pointed at the target.
 *
 * In the language the path is parsed as, which is the internal shims' rule: `.cjs` is CommonJS,
 * anything else follows the vendored root's `type`. dotenv's entries are `.cjs` and `.js` under
 * a CommonJS root and are `require`d, spawned or preloaded. cli-cursor's suite spawns
 * `node index.js` under a `type: module` root, where a `require` is not defined — so there the
 * entry re-exports the target as an ES module, and `names` and `runs`, which describe a CommonJS
 * main module, do not apply.
 */
export function entryBody(target: string, entry: HostEntry, packageType = 'commonjs'): string {
  const specifier = JSON.stringify(`${target}${entry.target}`);
  if (!entry.at.endsWith('.cjs') && packageType === 'module') {
    return [`// generated per run — COMPAT_TARGET=${target}`, `import * as loaded from ${specifier};`, `export * from ${specifier};`, 'export default loaded.default ?? loaded;', ''].join('\n');
  }
  const lines = [`// generated per run — COMPAT_TARGET=${target}`, `const loaded = require(${specifier});`, 'module.exports = loaded?.default ?? loaded;'];
  for (const name of entry.names ?? []) lines.push(`module.exports.${name} = module.exports.${name};`);
  if (entry.runs !== undefined) lines.push(`if (require.main === module) require(${JSON.stringify(`${target}${entry.runs}`)}).run(process.argv.slice(2));`);
  return `${lines.join('\n')}\n`;
}

/**
 * Write every {@link Host.entries} file for this run. On a control run each is a **link** to
 * the installed incumbent's own file — a shim that `require`d it would be the main module
 * instead of it, and `dist/index.cjs` runs its CLI only when it is `require.main`. Where the
 * platform refuses the link it falls back to a `require`, which serves every entry but that.
 */
function writeEntries(host: Host, { hostDir, target, packageType }: { hostDir: string; target: string; packageType: string }): void {
  const entries = host.entries ?? [];
  if (entries.length === 0) return;
  const besideSuite = host.suiteDeps === undefined ? undefined : hostDir;
  const installed = target === controlName(host) ? packageRoot(controlName(host), besideSuite) : undefined;
  for (const entry of entries) {
    const at = join(hostDir, entry.at);
    mkdirSync(dirname(at), { recursive: true });
    rmSync(at, { force: true });
    if (installed === undefined) {
      writeFileSync(at, entryBody(target, entry, packageType));
      continue;
    }
    const file = join(installed, entry.control);
    try {
      symlinkSync(file, at);
    } catch {
      writeFileSync(at, `// generated per run — COMPAT_TARGET=${target}\nmodule.exports = require(${JSON.stringify(file)});\n`);
    }
  }
}

/**
 * The symlinks a host declares in `links`, made beside the vendored suite before it runs. A link
 * already there is replaced, so a run never reads one an earlier run left pointing elsewhere.
 */
export function writeLinks(host: Host, hostDir: string): void {
  for (const [path, target] of Object.entries(host.links ?? {})) {
    const at = join(hostDir, path);
    mkdirSync(dirname(at), { recursive: true });
    // `unlinkSync`, not `rmSync`: a link to a directory reads as that directory to `rmSync`,
    // which refuses it ("Path is a directory") on every run after the first.
    if (lstatSync(at, { throwIfNoEntry: false }) !== undefined) unlinkSync(at);
    symlinkSync(target, at);
  }
}

/**
 * On a control run of a host whose suite busts `require.cache` (`shim: 'cjs'`), the internal
 * path is a **symlink to the incumbent's own file** rather than a shim that requires it.
 *
 * A shim is a second module standing in front of the first, and a suite that busts the cache
 * busts the one it names. yargs 17's `clearRequireCache()` deletes `../index.cjs` and
 * `../build/index.cjs` and then requires only the first, expecting it to load a fresh build:
 * the build's module scope holds the minimum-Node check and the detected locale. With a shim
 * at `build/index.cjs` the delete removed the shim and left the real build cached, and two
 * cases failed against yargs itself. Node's CommonJS loader keys its cache by real path, so
 * through a link `require.resolve('../build/index.cjs')` *is* the incumbent's build, and the
 * suite's own `delete` does exactly what it does upstream — the same instance `index.cjs`
 * holds, evicted by the same line.
 *
 * Returns false, and the caller writes the ordinary shim, on a target run, for a file the
 * package does not ship, and where the platform refuses the link (Windows without the
 * privilege), where the control is informational anyway.
 */
function linksInternal(host: Host, { from, at }: { from: string; at: string }): boolean {
  // `from` is an absolute path exactly when `internalShimFrom` found the file the package ships,
  // which it looks for on a control run only — so this is the target-run test as well.
  // A host whose internals are published compiled (`publishedInternalDir`) is linked for the
  // other reason that field gives: an ESM `export *` drops the `default` the suite imports.
  if ((host.shim !== 'cjs' && host.publishedInternalDir === undefined) || !isAbsolute(from)) return false;
  // Cannot throw: `internalShimFrom` already resolved this same absolute path, and an absolute
  // specifier resolves the same from any anchor.
  const file = resolverAt(dirname(from)).resolve(from);
  try {
    symlinkSync(file, at);
    return true;
  } catch {
    return false;
  }
}

/**
 * The shim's *language* has to match how the test loads it, not just its extension.
 *
 * An internal shim is written at the exact path the test reaches for — `../src/cell`, with
 * no extension — so Node's CommonJS resolver finds it and, having no extension to go on,
 * loads it as CommonJS. An `export * from` there is a syntax error, which is what
 * cli-table3's four internal files hit. A CJS host gets a CJS shim; `.default ?? loaded`
 * unwraps an ES module target while leaving a CommonJS one alone.
 */
export function internalShimBody(from: string, packageType: string, named?: string): string {
  if (named !== undefined) {
    // The named form has to be CommonJS whatever the host is, for the same reason the
    // unnamed one does: the shim is written at an extension-less path and Node reads it as
    // CommonJS. `export { X as default }` there is a syntax error.
    return `const loaded = require('${from}');\nmodule.exports = (loaded?.default ?? loaded)?.${named} ?? (loaded ?? {})['${named}'];\n`;
  }
  if (packageType === 'module') return `export * from '${from}';\n`;
  return `const loaded = require('${from}');\nmodule.exports = loaded?.default ?? loaded;\n`;
}

/**
 * vitest's bin, found through its `package.json` — the only path its exports map admits.
 * `require.resolve('vitest/vitest.mjs')` is the obvious spelling and throws.
 */
function vitestBin(): string {
  return join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
}

/**
 * The child, run as `node -e TSD_SCRIPT <anchor> <file>…` with the vendored root as its cwd.
 *
 * `<anchor>` is where `tsd` resolves from — the vendored root, whose pinned `suiteDeps` put it in
 * `node_modules` there. Its `exports` map admits only the entry, so the two internals it needs
 * (`lib/parser.js` for tsd's own definition of an assertion, `lib/config.js` for the compiler
 * options tsd builds its program with) are reached by path beside that entry. `@tsd/typescript`
 * is resolved from tsd itself, so the assertions are found by the same compiler that checks them.
 *
 * It lives here rather than in `tsd.ts` because it is a program this file spawns, and naming the
 * process is the job of the file that owns the spawn (`process-reference-lock`). CommonJS, because tsd is; written as source here and handed over with `-e`, so a run leaves no
 * generated file behind to ignore. A tsd that throws is reported on stdout as `{ error }`, which
 * the parent turns into a graded error rather than a score — the child sets no exit code of its
 * own (E1: a literal exit code says nothing about which half of the contract it means).
 */
export const TSD_SCRIPT = `
const { createRequire } = require('node:module');
const { dirname, join, resolve } = require('node:path');
const { readFileSync } = require('node:fs');
const [anchor, ...files] = process.argv.slice(1);
const cwd = process.cwd();
(async () => {
  const main = createRequire(join(anchor, 'node_modules', 'resolve.cjs')).resolve('tsd');
  const lib = join(dirname(main), 'lib');
  const tsd = require(main).default;
  const ts = createRequire(main)('@tsd/typescript');
  const { extractAssertions } = require(join(lib, 'parser.js'));
  const config = require(join(lib, 'config.js')).default;
  const diagnostics = await tsd({ cwd, testFiles: files });
  const options = config(JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')), cwd).compilerOptions;
  const graded = new Set(files.map((f) => resolve(cwd, f)));
  const program = ts.createProgram([...graded], options);
  const assertions = [];
  for (const [name, nodes] of extractAssertions(program)) {
    for (const node of nodes) {
      const file = node.getSourceFile();
      if (!graded.has(resolve(file.fileName))) continue;
      const at = (pos) => file.getLineAndCharacterOfPosition(pos).line + 1;
      assertions.push({ fileName: resolve(file.fileName), name, line: at(node.getStart()), endLine: at(node.getEnd()) });
    }
  }
  process.stdout.write(JSON.stringify({ assertions, diagnostics: diagnostics.map((d) => ({ ...d, fileName: resolve(d.fileName) })) }));
})().catch((error) => {
  process.stdout.write(JSON.stringify({ error: String(error.message) }));
});
`;

/** The runner invocation. mocha and ava resolve through the module system: workspaces hoist .bin. */
function command(host: Host, hostDir: string, dir: string, paths: string[]): { bin: string; args: string[] } {
  if (host.runner === 'vitest') {
    // `--root` so vitest reads the config written beside the suite rather than this repo's
    // own, and `tap-flat` because the default `tap` reporter nests — which counts files,
    // not tests. The files come through that config, not as arguments: vitest's positional
    // arguments are substring *filters* over its `include`, so a file the include misses
    // cannot be named back in. cli-table3's are `*-test.js`, which the default include
    // does miss.
    // `--root` is the sub-package's own directory, which is the root upstream's suite was
    // written against — the vendored root for every single-package host, so unchanged for
    // the eight that came before. It was `dirname(dir)`, which is that same directory for a
    // one-level `testDir` and `vendor/<host>/packages` for a monorepo: a root above nothing,
    // with no config in it, and not where vitest looks for a `__mocks__` directory.
    return { bin: process.execPath, args: [vitestBin(), 'run', '--root', packageDirOf(host, hostDir), '--reporter=tap-flat'] };
  }
  if (host.runner === 'tsd') {
    // tsd has no reporter to ask for, so the child prints the assertions and diagnostics as JSON
    // and `runSuite` turns them into TAP (`tsd.ts`). The files go relative to the vendored root,
    // posix, because tsd hands them to a glob with that root as its cwd.
    const files = paths.map((p) => relative(hostDir, p).split(sep).join('/'));
    return { bin: process.execPath, args: ['-e', TSD_SCRIPT, hostDir, ...files] };
  }
  if (host.runner === 'node:test') {
    // The loader goes ahead of `--test`, where upstream's own `npm test` puts it (ink 8:
    // `node --import=tsx --test --test-concurrency=1`); node hands every file process it starts
    // the same `--import`. Neither is set for a host that declares neither.
    const concurrency = host.testConcurrency === undefined ? [] : [`--test-concurrency=${host.testConcurrency}`];
    // node:test has no per-test timeout unless asked (execa 10.1.0: `--test-timeout=240000`).
    const timeout = host.timeoutMs === undefined ? [] : [`--test-timeout=${host.timeoutMs}`];
    return { bin: process.execPath, args: [...tsLoaderArgs(host), '--test', '--test-reporter=tap', ...concurrency, ...timeout, ...paths] };
  }
  // ava takes the paths as a filter over its own `files` globs, under which a `_`-prefixed
  // file is a helper, never a test: chalk's two spawned fixtures are vendored beside the
  // tests (their import is rewritten like any other) and ava leaves them to the tests
  // that spawn them. `--tap` is its TAP reporter; the summary lines are node's.
  //
  // Resolved from the vendored root when the host pins its own — the same rule
  // `writeInternalShims` already applies to the incumbent. Without it the run launches
  // whatever the workspace hoisted, and a suite written for another major loads it: this
  // repo hoists **ava 8.0.1**, meow's suite is written for the **6.4.1** its `suiteDeps`
  // installs under `vendor/meow/node_modules`, and ava 8 against those files prints
  // `1..0 / # tests 0 / # fail 32`. The vendored 6.4.1 against the same files prints
  // `# tests 148 / # pass 144`. A runner resolved from the wrong tree reports a suite that
  // does not exist, and it reports it as failures rather than as an error.
  if (host.runner === 'ava') return { bin: process.execPath, args: [avaCli(packageRoot('ava', runnerFrom(host, hostDir))), '--tap', ...paths] };
  const preamble = host.preamble === undefined ? [] : ['--require', join(dir, host.preamble)];
  const timeout = String(host.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  return {
    bin: process.execPath,
    args: [mochaCli(packageRoot('mocha', runnerFrom(host, hostDir))), '--reporter', 'tap', '--timeout', timeout, ...preamble, ...paths],
  };
}

/**
 * Where to resolve the runner from: the vendored root for a host that pins its own suite
 * dependencies, the workspace otherwise. `suiteDeps` exists precisely so a suite runs
 * against the versions it was written for, and the runner is one of them.
 */
function runnerFrom(host: Host, hostDir: string): string | undefined {
  return host.suiteDeps === undefined ? undefined : hostDir;
}

/**
 * ava's CLI entry, which is not one filename across its majors: 8 ships
 * `entrypoints/cli.js` and 6 ships `entrypoints/cli.mjs`. Its exports map admits neither by
 * name, so this looks rather than resolves. Hardcoding `cli.js` made a 6.x host die with
 * `MODULE_NOT_FOUND` before a single test ran, and `grade()` read that as a suite of zero.
 */
function avaCli(root: string): string {
  const entry = join(root, 'entrypoints', 'cli.js');
  return existsSync(entry) ? entry : join(root, 'entrypoints', 'cli.mjs');
}

/**
 * mocha's CLI entry, which is the same kind of moving target: 10 and later ship
 * `bin/mocha.js`, 9 ships `bin/mocha` with no extension. yargs 17's suite pins mocha 9
 * (`suiteDeps`), and the hardcoded `mocha.js` died with `MODULE_NOT_FOUND` before one case
 * ran — the row read as an oracle that could not grade it rather than as a number.
 */
export function mochaCli(root: string): string {
  const entry = join(root, 'bin', 'mocha.js');
  return existsSync(entry) ? entry : join(root, 'bin', 'mocha');
}

/**
 * vitest reads its file list from a config, so the run writes one — the exact files,
 * relative to the root, and `globals: true` because a jest suite calls `describe`, `it`
 * and `expect` without importing them. Generated per run beside the shims, and gitignored
 * for the same reason they are.
 */
/**
 * A jest suite run under vitest still expects jest's globals. vitest's `globals: true`
 * supplies `describe`, `it` and `expect`; it does not supply `jest` itself, and cli-table3's
 * suite reaches for `jest.fn`, `jest.mock` and `jest.requireActual`.
 *
 * This is harness, not leniency: the three are mapped to vitest's own equivalents and no
 * assertion is touched. Without them a file fails to load, which reads as a compatibility
 * failure when it is a runner mismatch — the whole class of error the oracle exists to keep
 * out of the number.
 */
export const jestGlobals = (): string => `// generated per run
import { createRequire, isBuiltin, syncBuiltinESMExports } from 'node:module';
import { vi } from 'vitest';

// Anchored here, at the vendored root, which is where a bare id resolves from. A *relative*
// id in \`requireActual\` is written from the test file and cannot be anchored from a
// wrapper that does not know its caller — a file using one fails to load, loudly, and is
// reported on the informational line rather than silently mis-resolved. Anchoring at the
// test directory instead was tried and is worse: cell-test.js then loads and reports 94
// failures that are the wrapper's, not cli-table3's, which is the exact class of error this
// oracle exists to keep out of the number.
const require = createRequire(import.meta.url);

// A jest.mock of a Node builtin, done the way jest's effect reaches a CommonJS suite. jest
// hoists \`jest.mock('fs', factory)\` above the file's own \`require('fs')\` and hands *every*
// require of it — the test's and the library's — the factory's object. vitest's mocking never
// sees \`require()\`, so lilconfig's control failed ten cases that read spy call lists from a
// binding that was the real module (A12). A builtin is one shared object per process, so the
// factory's values are written onto it, nested objects (\`fs.promises\`) member by member, and
// \`syncBuiltinESMExports()\` carries them to ESM importers. Each vitest file has its own
// worker, so the patch lives exactly as long as jest's file-scoped mock would.
const builtinPatch = (real, mocked) => {
  for (const key of Object.keys(mocked)) {
    const value = mocked[key];
    if (value === real[key]) continue;
    const nested = value !== null && typeof value === 'object' && real[key] !== null && typeof real[key] === 'object';
    if (nested) builtinPatch(real[key], value);
    else Object.defineProperty(real, key, { value, writable: true, configurable: true, enumerable: true });
  }
};
const mockModule = (id, factory, ...rest) => {
  const bare = String(id).replace(/^node:/, '');
  if (factory === undefined || !isBuiltin(bare)) return vi.doMock(id, factory, ...rest);
  builtinPatch(require(bare), factory());
  syncBuiltinESMExports();
};

globalThis.jest = {
  fn: (...args) => vi.fn(...args),
  // \`vi.mock\` is hoisted by vitest's transform and refuses to be called from inside a
  // wrapper; \`vi.doMock\` is its runtime form, which is what a \`jest.mock\` call reached at
  // run time actually means. These suites call it before the require it affects. A builtin
  // with a factory is patched in place instead — see \`mockModule\`.
  mock: mockModule,
  requireActual: (id) => require(id),
  // The three cross-spawn's suite reaches for. \`setTimeout\` is jest's *per-file* timeout
  // knob, which is \`vi.setConfig({ testTimeout })\` here — a suite that calls it at module
  // scope and then awaits four subprocesses per case needs it, and without the mapping the
  // file dies on \`jest is not defined\` before a single case registers.
  setTimeout: (ms) => vi.setConfig({ testTimeout: ms, hookTimeout: ms }),
  spyOn: (...args) => vi.spyOn(...args),
  restoreAllMocks: () => vi.restoreAllMocks(),
  // lilconfig's suite calls this in a top-level \`beforeEach\`, so an unmapped name is not one
  // failing case — it is a \`TypeError\` in the hook that runs before every case, and the
  // control read **0 / 84** against lilconfig's own package until this line existed. Same
  // rule as the rest: vitest's own equivalent, and no assertion touched.
  clearAllMocks: () => vi.clearAllMocks(),
};

// jest forks its workers with the runner's own \`execArgv\`, which is empty: the oracle starts
// the runner with no flags. vitest forks its with four of its own — \`--experimental-import-
// meta-resolve\`, \`--require …/suppress-warnings.cjs\` and two \`--conditions\` pairs — and a
// library that spawns \`node\` with \`process.execArgv\` passes them on. commander does exactly
// that for an executable subcommand, and commander 14's suite asserts the spawn's argv: ten
// cases failed against commander 14 itself, on four flags neither jest nor a user's shell
// would ever have put there. Reset here, before any suite module loads, to what jest hands a
// test — the runner's, which is none.
process.execArgv = [];
`;

/**
 * jest's hoist, done where a vitest run can do it: every `jest.mock(…)` statement that starts
 * a line is moved to the top of the file, as babel-plugin-jest-hoist moves it above the
 * file's own requires. lilconfig reads `fs.promises.readFile` once, at load, so a mock that
 * ran after `require(lilconfig)` was never the function it called — two cases failed against
 * lilconfig's own package for the harness's reason (A12). jest's contract makes the move
 * safe: a factory may reference only globals and `mock`-prefixed names. `vi.mock` is left
 * alone, since vitest hoists it itself. Emitted into the generated config as source, so it
 * must reach nothing but `closeOf`, which is emitted beside it.
 */
export function hoistJestMocks(source: string): string {
  const blocks: string[] = [];
  let rest = source;
  for (let at = rest.search(/^jest\.mock\(/m); at !== -1; at = rest.search(/^jest\.mock\(/m)) {
    const end = closeOf(rest, at);
    if (end === -1) break;
    blocks.push(rest.slice(at, end));
    rest = rest.slice(0, at) + rest.slice(end);
  }
  return blocks.length === 0 ? source : `${blocks.join('\n')}\n${rest}`;
}

/** Just past the `)` closing the call opened at `at` (and its `;`), skipping string literals; -1 if unclosed. */
function closeOf(text: string, at: number): number {
  const token = /(['"`])(?:\\.|(?!\1)[^\\])*\1|[()]/g;
  token.lastIndex = at;
  let depth = 0;
  for (let m = token.exec(text); m !== null; m = token.exec(text)) {
    depth += m[0] === '(' ? 1 : 0;
    if (m[0] === ')' && --depth === 0) return text[token.lastIndex] === ';' ? token.lastIndex + 1 : token.lastIndex;
  }
  return -1;
}

function writeVitestConfig(host: Host, hostDir: string, files: string[]): void {
  const root = packageDirOf(host, hostDir);
  const include = files.map((f) => JSON.stringify(relative(root, join(hostDir, host.testDir, f)).split(sep).join('/')));
  writeFileSync(join(root, 'vitest.setup.mjs'), jestGlobals());
  // Whatever the host's own vitest config declares that the suite depends on, carried
  // across verbatim. clack's declares `snapshotSerializers: ['vitest-ansi-serializer']`,
  // and without it every `toMatchSnapshot` compares raw escape sequences against a
  // committed *rendering* — 450 of clack's own 578 cases failed against clack itself for
  // that one missing line. This is harness, not leniency: it is upstream's own setting,
  // named in `hosts.ts`, and it touches no assertion.
  const extra = Object.entries(host.vitestConfig ?? {})
    .map(([key, value]) => `, ${key}: ${JSON.stringify(value)}`)
    .join('');
  const hoist = `{ name: 'jest-hoist', enforce: 'pre', transform: (code, id) => (/\\/node_modules\\//.test(id) ? null : hoistJestMocks(code)) }`;
  writeFileSync(join(root, 'vitest.config.mjs'), `// generated per run\n${closeOf.toString()}\n${hoistJestMocks.toString()}\nexport default { plugins: [${hoist}], test: { include: [${include.join(', ')}], globals: true, setupFiles: ['./vitest.setup.mjs']${extra} } };\n`);
}

/**
 * The ambient colour signals, removed before a suite runs.
 *
 * On 2026-09-14 `chalk` graded 57/58 on one machine and 58/58 on another. The difference was
 * the operator's shell: `level › disable colors if they are not supported` spawns a child
 * with `execaNode`, the child inherited `FORCE_COLOR=1` and `COLORTERM=truecolor`, and the
 * fixture emitted colour. A published pass rate that this repository ratchets on was reading
 * whoever ran it.
 *
 * Deleted, not overridden — `NO_COLOR=1` would be the same mistake pointing the other way.
 * These suites *test* colour detection and set what they need per case (`force-color.js` sets
 * `FORCE_COLOR` itself); forcing a value would break the cases that assert the opposite. A
 * host may still declare one through `host.env`, which is applied after this and is a
 * decision written down in `hosts.ts` rather than a property of a laptop.
 */
const AMBIENT_COLOUR = ['FORCE_COLOR', 'NO_COLOR', 'COLORTERM', 'TERM'] as const;

function neutralEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of AMBIENT_COLOUR) delete env[key];
  return env;
}

/** The resolve hook a target run of an aliasing host writes beside its suite (`Host.alias`). */
export const ALIAS_HOOK = 'alias-hook.mjs';

/** Whether this run loads the hook: a target run of a host that aliases, migrates a sibling, or whose target brings peers. */
const hooking = (host: Host, target: string): boolean => target !== controlName(host) && (host.alias !== undefined || host.migrated !== undefined || host.peers !== undefined);

/**
 * The hook's source: every resolution of a key of `redirects` — the suite's own import, the
 * library's, a testing helper's from inside `node_modules` — lands on its URL, and everything
 * else resolves as it would have. `registerHooks` is the in-thread, synchronous form, so
 * `require()` and `import` both pass through it, in the runner and in every process it starts,
 * because the hook is loaded through `NODE_OPTIONS`, which a child inherits.
 *
 * For `Host.alias` this is the oracle performing what `controlroom/spec.md` R17 asks a user to
 * do with an alias or `overrides`: the library is installed unmodified and only the incumbent
 * under it moves. For `Host.migrated` it is what `burgee migrate` does to the program's other
 * imports.
 */
export function aliasHook(redirects: Record<string, string>, target: string): string {
  return [
    `// generated per run — COMPAT_TARGET=${target}`,
    "import { registerHooks } from 'node:module';",
    `const redirects = ${JSON.stringify(redirects)};`,
    'registerHooks({ resolve: (specifier, context, next) => (Object.hasOwn(redirects, specifier) ? { url: redirects[specifier], shortCircuit: true } : next(specifier, context)) });',
    '',
  ].join('\n');
}

/**
 * The hook's source for a host whose target brings optional peers (`Host.peers`): the
 * redirects, as `aliasHook` writes them, and every resolution of a peer — or a subpath of one —
 * made from inside the target package (`inside`) resolved as if from the vendored root
 * (`from`) instead, so the target and the suite share one React.
 */
export function peerHook({ redirects, peers, inside, from, target }: { redirects: Record<string, string>; peers: readonly string[]; inside: string; from: string; target: string }): string {
  return [
    `// generated per run — COMPAT_TARGET=${target}`,
    "import { registerHooks } from 'node:module';",
    `const redirects = ${JSON.stringify(redirects)};`,
    `const peers = ${JSON.stringify(peers)};`,
    `const inside = ${JSON.stringify(inside)};`,
    `const from = ${JSON.stringify(from)};`,
    'const peer = (specifier) => peers.some((name) => specifier === name || specifier.startsWith(`${name}/`));',
    'registerHooks({',
    '  resolve: (specifier, context, next) =>',
    '    Object.hasOwn(redirects, specifier) ? { url: redirects[specifier], shortCircuit: true } : peer(specifier) && context.parentURL?.startsWith(inside) === true ? next(specifier, { ...context, parentURL: from }) : next(specifier, context),',
    '});',
    '',
  ].join('\n');
}

/** What a target run's hook redirects: the alias to the target, and each migrated sibling to its drop-in. */
function redirectsFor(host: Host, target: string): Record<string, string> {
  const pairs: [string, string][] = Object.entries(host.migrated ?? {}).map(([specifier, dropIn]) => [specifier, import.meta.resolve(dropIn)]);
  if (host.alias !== undefined) pairs.unshift([host.alias, import.meta.resolve(target)]);
  return Object.fromEntries(pairs);
}

/** Writes the hook for a target run that aliases, migrates or moves peers, and removes a previous run's otherwise. */
function writeAliasHook(host: Host, hostDir: string, target: string): void {
  const at = join(hostDir, ALIAS_HOOK);
  rmSync(at, { force: true });
  if (!hooking(host, target)) return;
  const redirects = redirectsFor(host, target);
  if (host.peers === undefined) {
    writeFileSync(at, aliasHook(redirects, target));
    return;
  }
  const inside = `${pathToFileURL(packageRoot(target)).href}/`;
  writeFileSync(at, peerHook({ redirects, peers: host.peers, inside, from: pathToFileURL(join(hostDir, 'package.json')).href, target }));
}

/**
 * The environment every runner is started with: the ambient colour removed, the host's own
 * on top, the target named, and — on a run that aliases — the hook loaded into every process.
 */
function suiteEnv(host: Host, hostDir: string, target: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...neutralEnv(), ...host.env, COMPAT_TARGET: target };
  if (hooking(host, target)) env['NODE_OPTIONS'] = `${env['NODE_OPTIONS'] ?? ''} --import=${pathToFileURL(join(hostDir, ALIAS_HOOK)).href}`.trim();
  return env;
}

/**
 * Runs each graded file with node and reports which exited non-zero. No reporter, no
 * parser: the file's own `assert` calls throw, node exits 1, and that is the measurement.
 *
 * A file that could not be *started* — node missing, the path gone — is an error rather
 * than a failure, the same distinction `runSuite` draws, because "the oracle is broken"
 * and "the target is wrong" must never share a number.
 */
function runExitCodes(host: Host, hostDir: string, files: string[], target: string): { failures: string[] } | { error: string } {
  const dir = join(hostDir, host.testDir);
  const failures: string[] = [];
  for (const file of files) {
    try {
      execFile(process.execPath, [join(dir, file)], {
        encoding: 'utf8',
        cwd: hostDir,
        env: suiteEnv(host, hostDir, target),
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: SUITE_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
      });
    } catch (cause) {
      const failure = cause as { status?: number | null; stderr?: string; message: string };
      // `status` is a number exactly when the process ran and chose its exit code.
      if (typeof failure.status !== 'number') return { error: `${file}: ${failure.message.slice(0, ERROR_EXCERPT)}` };
      failures.push(file);
    }
  }
  return { failures };
}

/**
 * `--import <loader>` for a host whose suite is half TypeScript, or nothing.
 *
 * Resolved through the module system rather than written as a path: `tsx`'s own `.` export
 * is its loader entry, and a literal `node_modules/tsx/dist/loader.mjs` would be a guess
 * about a hoist that is allowed to move. The result is a `file://` URL, which is what
 * `--import` takes.
 *
 * Exported so `run.test.ts` can hold the two properties that matter — nothing is preloaded
 * for a host that declares no loader, so the eleven `tap`-less rows and `dotenv` keep
 * spawning exactly what they spawned before.
 */
export function tsLoaderArgs(host: Host): string[] {
  if (host.tsLoader === undefined) return [];
  // `--no-warnings` is upstream's own first `node-arg` and is here for the same reason: a
  // suite whose files are TypeScript under a `type`-less package emits one
  // MODULE_TYPELESS_PACKAGE_JSON warning per file on stderr. It is noise either way — the
  // grade reads stdout — but a reader of a failing run should not have to scroll past it.
  return ['--no-warnings', '--import', import.meta.resolve(host.tsLoader)];
}

/**
 * The `tap` dialect: **one spawn per file, outputs concatenated.**
 *
 * node-tap needs no reporter flag and no runner binary. A `tap` test file *is* a program:
 * `node tests/test-parse.js` prints `TAP version 14`, one `ok`/`not ok` per assertion at
 * column zero, and a `1..47` plan — which is the dialect `parseFlatTap` already counts.
 * What was missing was never the parser, only this: `command()` returns one invocation and
 * this runner needs `files.length` of them, so a host declaring `tap` fell through to
 * mocha's arm and would have been graded as zero.
 *
 * `node --test` is **not** this arm: measured, it collapses a 47-case file to one `ok`.
 *
 * Concatenation is safe for the counts — `parseFlatTap` reads lines, not the numbers on
 * them, so seven restarting `ok 1` sequences add up correctly — and the hazard it does carry
 * is the one the reference already covers. A file that dies before printing its plan
 * contributes fewer cases than it holds, and `controlShortfall` refuses a control that
 * registers less than its reference while `rate()` keeps dividing a target by that same
 * reference. A file that prints *nothing at all* never reaches either check, so it is an
 * error here and named.
 */
function runTapFiles(host: Host, hostDir: string, files: string[], target: string): { output: string } | { error: string } {
  const dir = join(hostDir, host.testDir);
  const parts: string[] = [];
  const preload = tsLoaderArgs(host);
  for (const file of files) {
    // A tap file that fails exits non-zero *having already printed its TAP*, so stdout is
    // the measurement in both branches and only an empty one is a broken run.
    let stdout: string;
    try {
      stdout = execFile(process.execPath, [...preload, join(dir, file)], {
        encoding: 'utf8',
        cwd: hostDir,
        env: suiteEnv(host, hostDir, target),
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: SUITE_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
      });
    } catch (cause) {
      const failure = cause as { stdout?: string; stderr?: string; message: string };
      stdout = failure.stdout ?? '';
      if (stdout === '') {
        const reason =
          (failure.stderr ?? '')
            .split('\n')
            .map((l) => l.trim())
            .find((l) => l !== '' && !l.startsWith('at ')) ?? failure.message;
        return { error: `${file}: ${reason}`.slice(0, ERROR_EXCERPT) };
      }
    }
    parts.push(stdout);
  }
  return { output: parts.join('\n') };
}

/**
 * Why a type suite is refused before it runs, or `undefined` when it may run.
 *
 * **Its own `tsconfig.json`.** tsd finds one with `findConfigFile`, which walks *up* from the
 * vendored root — into this package's `tsconfig.json`, whose options are not the suite's.
 * Upstream's is vendored through `extraDirs`.
 *
 * **Its own tsd, pinned in `suiteDeps`.** Resolving tsd any other way walks up too, and measured
 * 2026-10-11 it found an extraneous copy no manifest declares, at the workspace root — the
 * stray-store hole `unsatisfiedPins` closes for every other suite dependency. A pin is
 * installed beside the suite at that exact version, so the child resolves it from the vendored
 * root and nowhere else.
 */
function tsdRefusal(host: Host, hostDir: string): string | undefined {
  if (!(host.suiteDeps ?? []).some((spec) => splitSpec(spec)[0] === 'tsd')) return 'a tsd suite pins its own tsd in `suiteDeps`; without the pin it would run whichever tsd a walk up the directory tree finds';
  if (!existsSync(join(hostDir, 'tsconfig.json'))) return "no tsconfig.json at the vendored root: tsd would search upward and compile the suite under this repository's options — vendor upstream's through `extraDirs`";
  return undefined;
}

/**
 * The `twist` dialect (`twist.ts`): **one spawn per file**, twist's own CLI, and its printed counts
 * read off stderr — never its exit code, which is 0 for a run of failures.
 *
 * Per file, so a file twist cannot load costs that file and not the suite: twist imports every
 * file before it checks one, and a single failed import exits the whole run 1 with nothing
 * counted. The CLI is the one pinned beside the suite (`suiteDeps`), as tsd's is, and a host that
 * does not pin it is refused rather than run against whichever twist a walk up the tree finds.
 */
function runTwistFiles(host: Host, hostDir: string, files: string[], target: string): { output: string } | { error: string } {
  if (host.suiteDeps?.some((spec) => splitSpec(spec)[0] === 'twist') !== true) return { error: 'a twist suite pins its own twist in `suiteDeps`; without the pin it would run whichever twist a walk up the directory tree finds' };
  const cli = join(packageRoot('twist', hostDir), 'bin', 'twist.js');
  const dir = join(hostDir, host.testDir);
  const runs: TwistRun[] = files.map((file) => {
    // cwd is the vendored root, and the path is relative to it, as each path upstream's glob hands twist is.
    const spawned = spawnSync(process.execPath, [cli, relative(hostDir, join(dir, file))], {
      encoding: 'utf8',
      cwd: hostDir,
      env: suiteEnv(host, hostDir, target),
      timeout: host.suiteTimeoutMs ?? SUITE_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    return { file, status: spawned.status, stderr: spawned.stderr };
  });
  return twistTap(runs);
}

/** Every character a pattern reads as syntax, escaped so a file name matches itself. */
const REGEX_SPECIAL = /[.*+?^$()|[\]{}\\]/g;

/**
 * The `uvu` dialect (`uvu.ts`): **one spawn per file**, the suite's own pinned uvu CLI handed the
 * test directory and a pattern that matches that one file, and its printed summary read off
 * stdout — a file uvu cannot load costs that file and not the suite, as `runTwistFiles` keeps it.
 *
 * A host that declares `tsLoader` gets it through `--import`, ahead of the CLI, where upstream's
 * `-r esm` put `esm` (`Host.tsLoader`). The CLI is the one pinned beside the suite (`suiteDeps`),
 * and a host that does not pin it is refused.
 */
function runUvuFiles(host: Host, hostDir: string, files: string[], target: string): { output: string } | { error: string } {
  if (host.suiteDeps?.some((spec) => splitSpec(spec)[0] === 'uvu') !== true) return { error: 'a uvu suite pins its own uvu in `suiteDeps`; without the pin it would run whichever uvu a walk up the directory tree finds' };
  const cli = join(packageRoot('uvu', hostDir), 'bin.js');
  const loader = tsLoaderArgs(host);
  const runs: UvuRun[] = files.map((file) => {
    // uvu reads its second argument as a pattern over paths relative to the first: this file, exactly.
    const spawned = spawnSync(process.execPath, [...loader, cli, host.testDir, `^${file.replace(REGEX_SPECIAL, '\\$&')}$`], {
      encoding: 'utf8',
      cwd: hostDir,
      env: suiteEnv(host, hostDir, target),
      timeout: host.suiteTimeoutMs ?? SUITE_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    return { file, status: spawned.status, stdout: spawned.stdout, stderr: spawned.stderr };
  });
  return uvuTap(runs);
}

/** Runs the suite from its vendored root; a failing suite still prints its summary. */
/** The host as this run grades it: `controlConcurrency` is for the real package only. */
const atTarget = (host: Host, target: string): Host => (target === controlName(host) && host.controlConcurrency !== undefined ? { ...host, testConcurrency: host.controlConcurrency } : host);

function runSuite(host: Host, hostDir: string, files: string[], target: string): { output: string } | { error: string } {
  if (host.runner === 'tap') return runTapFiles(host, hostDir, files, target);
  if (host.runner === 'twist') return runTwistFiles(host, hostDir, files, target);
  if (host.runner === 'uvu') return runUvuFiles(host, hostDir, files, target);
  const refused = host.runner === 'tsd' ? tsdRefusal(host, hostDir) : undefined;
  if (refused !== undefined) return { error: refused };
  const dir = join(hostDir, host.testDir);
  if (host.runner === 'vitest') writeVitestConfig(host, hostDir, files);
  const { bin, args } = command(atTarget(host, target), hostDir, dir, files.map((f) => join(dir, f)));
  try {
    // cwd is the vendored root: suites use cwd-relative paths into their own tree.
    const output = execFile(bin, args, {
      encoding: 'utf8',
      cwd: hostDir,
      env: suiteEnv(host, hostDir, target),
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: host.suiteTimeoutMs ?? SUITE_TIMEOUT_MS,
      // A mostly-failing suite emits more TAP diagnostic than the 1 MB default holds, and
      // the overflow drops the summary lines the count lives in. Seen at 1.16 MB.
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    // The child prints JSON whether tsd reported or threw (`TsdFailure`); a child that never
    // got that far leaves stdout empty, which is the error below.
    if (host.runner !== 'tsd') return { output };
    const report = JSON.parse(output) as TsdReport | TsdFailure;
    return 'error' in report ? { error: report.error.slice(0, ERROR_EXCERPT) } : { output: tsdTap(report, hostDir) };
  } catch (cause) {
    const failure = cause as { stdout?: string; stderr?: string; message: string };
    if (failure.stdout !== undefined && failure.stdout !== '') return { output: failure.stdout };
    // The suite never started. The reason is on stderr; the message is only the command.
    const reason =
      (failure.stderr ?? '')
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l !== '' && !l.startsWith('at ')) ?? failure.message;
    return { error: reason.slice(0, ERROR_EXCERPT) };
  }
}

/**
 * `COMPAT_TAP_DIR=<dir>` keeps each run's raw TAP as `<dir>/<host>.<target>.<kind>.tap`, so a
 * count that moved can be read back to the test names that moved it. Off by default: the
 * grade is the counts, and a 1,300-test TAP is megabytes.
 */
function keepTap(host: Host, target: string, kind: 'public' | 'internal', run: { output: string } | { error: string }): void {
  const dir = process.env['COMPAT_TAP_DIR'];
  if (dir === undefined || dir === '' || !('output' in run)) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${host.name}.${target.replaceAll('/', '_')}.${kind}.tap`), run.output);
}

/**
 * Where a declared package resolves from for this suite, and at what version — the file
 * Node would load, not the name the manifest writes.
 *
 * Read off the resolved `package.json` rather than inferred from the manifest, because the
 * whole point is that resolution can succeed and still hand the suite the wrong thing.
 */
function installedCopy(name: string, dir: string): { at: string; version: string | undefined } | undefined {
  // Found by walking Node's own lookup path, not by resolving `<name>/package.json`: a package
  // whose `exports` leaves its manifest out refuses that specifier. tsd's `exports` is the one
  // string "./dist/index.js", so every tsd pin read as missing and `installSuiteDeps` ran npm on
  // every call, however many times the pin had been installed.
  const lookup = resolverAt(dir).resolve.paths(name);
  // A builtin's name: Node never looks for it in node_modules, so there is no copy to read.
  if (lookup === null) return undefined;
  for (const modules of lookup) {
    const manifest = join(modules, name, 'package.json');
    if (!existsSync(manifest)) continue;
    // The nearest manifest is the one Node loads, so an unreadable one ends the walk: a valid
    // copy further out would only describe a package this suite never gets.
    try {
      // A real path, as `require.resolve` would have answered: `unsatisfiedPins` compares it to one.
      const at = realpathSync(manifest);
      return { at, version: (JSON.parse(readFileSync(at, 'utf8')) as { version?: string }).version };
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * An exact pin — `10.0.1`, never `^10.0.1`. The distinction decides which half of a
 * vendored manifest may be held to a literal version.
 *
 * `suiteDeps` writes exact pins and means them: the suite is graded against one release and
 * any other release is a different measurement (`hosts.ts` records the caret that moved
 * clack's control from 576 to 40). `vendorDeps` writes ranges and means something else —
 * "the workspace hoist supplies this, and `vendored-suite.test.ts` proves it resolves" — so
 * holding one of those to a literal version would fire an install for a package doing
 * exactly what it was declared to do.
 */
const EXACT_PIN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;

/** A path with its symlinks resolved, or the path itself when it does not exist yet. */
function realpath(at: string): string {
  try {
    return realpathSync(at);
  } catch {
    return at;
  }
}

/**
 * Declared packages the vendored directory does not have, at the version it declared, in the
 * place it declared it.
 *
 * **Resolving the name is not the check, and treating it as one cost cosmiconfig its row.**
 * The install was skipped the moment the name resolved from `vendor/<host>/` — and that
 * resolution walks *up*, out of the vendored directory and out of the repository. Two
 * different wrong answers arrived through that one door, both measured:
 *
 *   - the workspace's own `node_modules`, where this repository hoists `cosmiconfig` at
 *     9.0.2 (through `@commitlint/load`) and `parent-module` at 1.0.1 against the 10.0.1 /
 *     3.2.0 that suite pins. The install never ran, the 10.0.1 suite was graded against
 *     9.0.2, and the control read 234 / 241 against an allowance of one;
 *   - a store outside the repository altogether. Measured 2026-09-16 while activating `rc`:
 *     `rc` is in no manifest and in no lockfile here, and the control graded **1 / 1** on a
 *     checkout with nothing installed beside the suite, because `require.resolve` found
 *     `/Users/<operator>/node_modules/rc` — 572 packages in a home directory, one of them at
 *     exactly the pinned version. That is the `cli-table` defect this oracle already carries
 *     a lock for (`vendored-suite.test.ts`), reached this time through the install check.
 *
 * So a pin is satisfied only by a copy **under `<dir>/node_modules/`** at that exact version.
 * A range is not: `vendorDeps` says "the workspace hoist supplies this" and `vendored-suite`'s
 * resolution test is what holds it, so requiring one of those beside the suite would fire an
 * install for a package doing exactly what it was declared to do.
 *
 * Exported because the judgement is here and not in the `npm install` around it: absent,
 * present at the wrong version, and present in the wrong place are one hole, and a test can
 * only hold that if one function answers for all three.
 */
export function unsatisfiedPins(declared: Record<string, string>, dir: string): string[] {
  // Compared as real paths, because only one side of this is one already. `require.resolve`
  // returns a realpath, and on macOS the other side routinely is not: `/var` is a symlink to
  // `/private/var`, so a prefix test against the spelling handed in answers "somewhere else"
  // for a package sitting exactly where it was installed.
  const beside = `${realpath(join(dir, 'node_modules'))}${sep}`;
  return Object.entries(declared)
    .filter(([name, want]) => {
      const have = installedCopy(name, dir);
      if (have === undefined) return true;
      if (!EXACT_PIN.test(want)) return false;
      return have.version !== want || !have.at.startsWith(beside);
    })
    .map(([name, want]) => `${name}@${want}`);
}

/** Written into a vendored `node_modules` after an install: the `depsBefore` its tree was resolved as of. */
export const DEPS_MARKER = '.oracle-deps-before';

/** `.source.json`'s `depsBefore`, which every vendored suite with dependencies records (`vendored-suite.test.ts`). */
function recordedCutoff(host: Host, hostDir: string): string {
  const at = join(hostDir, '.source.json');
  const cutoff = existsSync(at) ? (JSON.parse(readFileSync(at, 'utf8')) as { depsBefore?: string }).depsBefore : undefined;
  if (cutoff === undefined) throw new Error(`vendor/${host.name}/.source.json records no depsBefore, so its suite dependencies would resolve as of today: re-vendor the host`);
  return cutoff;
}

/**
 * Install what a vendored suite declares, into the vendored directory and nowhere else, **as of
 * the release it was vendored at**.
 *
 * `--before` is the determinism. A pin holds only the package it names: @inquirer/prompts 8.7.3
 * depends on its siblings by `^` range, so on 2026-10-19 at 21:42 UTC, when inquirer published
 * the next batch, every clean checkout installed the new siblings under the old pin, and the
 * required control read 212 / 213 on `main` with nothing changed here
 * (D-20261020-oracle-suite-deps-floated). Resolved as of `depsBefore`, the tree is the one the
 * row was measured on, whatever upstream publishes later.
 *
 * Skipped when every declared package is present at its pin and the tree beside it was resolved
 * as of this cutoff, so a normal run does no network at all. A suite declaring only ranges
 * (`vendorDeps`) installs only what the hoist does not supply, as before, and as of the cutoff. A tree installed as of another
 * date, or of none, is removed and installed again, because npm keeps any installed copy that
 * still satisfies its range. A host that commits its `node_modules` (`keep`) is the exception:
 * its tree is already fixed, and re-dating it would rewrite tracked files.
 *
 * `--no-package-lock` because the lockfile that matters is the workspace's and this is not
 * part of it, and the versions are already pinned exactly in `hosts.ts`.
 */
export function installSuiteDeps(host: Host, hostDir: string, write: Write = silent): void {
  const declared = readSuiteDeps(hostDir);
  if (Object.keys(declared).length === 0) return;
  const before = recordedCutoff(host, hostDir);
  const modules = join(hostDir, 'node_modules');
  const marker = join(modules, DEPS_MARKER);
  // Only an exact pin is installed beside the suite. A range (`vendorDeps`) is the workspace
  // hoist's to supply, so a suite that declares only ranges has no tree of its own to re-date;
  // nor does one whose tree is committed (`keep`), which is fixed already and is tracked files.
  const ownsATree = Object.values(declared).some((want) => EXACT_PIN.test(want)) && host.keep?.includes('node_modules') !== true;
  const stale = ownsATree && (existsSync(marker) ? readFileSync(marker, 'utf8') : undefined) !== before;
  const wrong = unsatisfiedPins(declared, hostDir);
  if (wrong.length === 0 && !stale) return;
  write(`  installing ${host.name}'s suite dependencies into vendor/${host.name}/node_modules as of ${before}: ${[...wrong, ...(stale ? ['the tree beside them'] : [])].join(', ')}\n`);
  if (stale) rmSync(modules, { recursive: true, force: true });
  execFile('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', `--before=${before}`, '--prefix', hostDir], { stdio: ['ignore', 'ignore', 'inherit'], timeout: INSTALL_TIMEOUT_MS });
  mkdirSync(modules, { recursive: true });
  writeFileSync(marker, before);
}

export function grade(host: Host, vendorDir: string, target: string, reference = 0): Grade {
  const hostDir = join(vendorDir, host.name);
  const dir = join(hostDir, host.testDir);
  const base: Grade = { host: host.name, target, files: 0, tests: 0, passed: 0, failed: 0, skipped: 0, reference, rate: 0 };

  if (!existsSync(dir)) return { ...base, error: 'not vendored: run `npm run compat -- --vendor`' };
  const sourcePath = join(hostDir, '.source.json');
  const source: Source = existsSync(sourcePath) ? (JSON.parse(readFileSync(sourcePath, 'utf8')) as Source) : {};
  const internalFiles = new Set(source.internalFiles ?? []);
  // Recursive, and shared with the vendor step and the fingerprint so the three cannot
  // disagree about what the suite is. Nothing else is filtered here: ava is handed the
  // paths and applies its own conventions to them.
  const all = testFiles(dir, host);
  const files = all.filter((f) => !internalFiles.has(f));
  const internal = all.filter((f) => internalFiles.has(f));
  if (files.length === 0) return { ...base, error: 'no test files vendored' };

  const missing = missingTarget(host, target);
  if (missing !== undefined) return { ...base, note: `target not built yet: ${missing}` };

  const { type: packageType = 'commonjs' } = JSON.parse(readFileSync(join(hostDir, 'package.json'), 'utf8')) as { type?: string };
  installSuiteDeps(host, hostDir);
  writeShims(host, hostDir, target, packageType);
  writeInternalShims(host, { hostDir, target, internals: source.internals ?? [], packageType });
  writeAliasHook(host, hostDir, target);
  writeEntries(host, { hostDir, target, packageType });
  writeLinks(host, hostDir);

  if (host.runner === 'exit-code') {
    const outcome = runExitCodes(host, hostDir, files, target);
    if ('error' in outcome) return { ...base, files: files.length, error: outcome.error };
    return { ...base, ...summarizeExitCodes(outcome.failures, files.length, reference) };
  }

  const run = runSuite(host, hostDir, files, target);
  keepTap(host, target, 'public', run);
  if ('error' in run) return { ...base, files: files.length, error: run.error };
  // Less any exclusion whose case this machine never registers (`Exclusion.registers`): there it
  // subtracts nothing, and the control must not be asked to find a case the suite never wrote.
  const graded: Grade = { ...base, ...summarize(run.output, files.length, reference, { excludes: exclusionsHere(host.excludes ?? []), requireMatch: target === controlName(host) }) };

  if (internal.length > 0) {
    const extra = runSuite(host, hostDir, internal, target);
    keepTap(host, target, 'internal', extra);
    // The same dialect dispatch the gated run uses. `parseNodeTest` alone read vitest's
    // flat TAP as `tests: -1`, because a plan with no `# tests` summary gives it nothing to
    // count — the informational line then reported a negative total.
    const counts = 'error' in extra ? { tests: 0, passed: 0 } : summarize(extra.output, internal.length, 0);
    graded.internals = { files: internal.length, tests: counts.tests, passed: counts.passed };
  }
  return graded;
}

export interface Baseline {
  [host: string]: {
    reference: number;
    passed: number;
    rate: number;
    /**
     * Declared for a row graded as one pass/fail bit rather than case by case — see
     * `Grade.mode`. It is the *declaration* that makes the coarse row honest, so
     * `report.ts` refuses any run that grades a row this way without one: a row that
     * quietly stops counting cases has quietly stopped measuring anything, and its rate
     * would still read 100%.
     */
    mode?: 'exit-code';
    /**
     * The measurement is recorded and deliberately unpublished: this host's `status` is
     * still `planned` and the note beside it says why. `benchmarks/bands.ts` reads this
     * directory to decide which hosts get a band, and without this flag it named two the
     * oracle never grades — which took the whole compat axis down to zero published rows.
     */
    planned?: boolean;
    /**
     * The row publishes a ceiling, not a drop-in: `hosts.ts` declares `ceiling` beside it with
     * the reason, and `baseline-scope.test.ts` holds the two in step. Here because burgee's
     * `compat-baseline-lock` reads this directory as text and cannot see `hosts.ts` (D-160).
     */
    ceiling?: boolean;
  };
}

/**
 * The baseline, from a directory of one file per host — or from a single file, which is
 * what it used to be.
 *
 * One file per host is not tidiness. Wave 2 adds twelve suites from six package lanes
 * working at once, and one shared dict means six branches editing one object: a merge
 * conflict on every landing, for entries that have nothing to do with each other. A
 * directory gives each lane its own file and the merge is textual.
 */
export function readBaseline(path: string): Baseline {
  // Read, then learn from the failure what the path was: checking first is a race (CWE-367).
  try {
    // Stryker disable next-line StringLiteral: without an encoding readFileSync returns a Buffer, and JSON.parse reads a Buffer as UTF-8 text, so the result is the same
    return JSON.parse(readFileSync(path, 'utf8')) as Baseline;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return {};
    if (code !== 'EISDIR') throw error;
  }
  // Built through `fromEntries` rather than assigned key by key: the key is a filename, and
  // assigning a filename into an object literal is how `__proto__.json` would become a
  // prototype write. `fromEntries` has no such path.
  return Object.fromEntries(
    readdirSync(path)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((file) => [file.slice(0, -'.json'.length), JSON.parse(readFileSync(join(path, file), 'utf8')) as Baseline[string]]),
  );
}

/** C5 — the rate ratchets. Falling below the recorded baseline fails. */
export function regressed(grade: Grade, baseline: Baseline, unseen = 0): boolean {
  const was = baseline[grade.host];
  // `unseen`: passes this platform cannot register (`absentPassing`), declared per host.
  return was !== undefined && grade.passed + unseen < was.passed;
}
