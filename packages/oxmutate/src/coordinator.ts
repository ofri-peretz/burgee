/**
 * One mutation run, end to end:
 *
 *   instrument (native, parallel) → dry run ×2 (coverage, timings, nondeterministic tests)
 *   → incremental reuse → plan → warm units on a work-stealing server pool, under a watchdog
 *   → isolated re-runs (static mutants, canary-flagged files, unfinished work, flaky verdicts)
 *   → verdicts
 *
 * Every decision that can make a verdict wrong is guarded and counted in `stats`, so a run says
 * what it had to correct, not just what it concluded.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { ambientRuntime, run as spawn } from 'bellpull';

import { checkSurvivors } from './checker.js';
import type { Unit } from './child.js';
import { runCommandMutants } from './command-runner.js';
import { IGNORE_STATIC_REASON, STATIC_BUDGET_REASON, VITE_CONFIGS, disables, type Options } from './config.js';
import { INSIDE } from './container.js';
import { afterLoneRun, crashedRun, crashReason } from './crash.js';
import { rangeDisables } from './directives.js';
import { guardDisk, isClean, type DiskChange } from './diskguard.js';
import { dryFix, emptyDryRun, firstError } from './dry-failure.js';
import { agrees, entriesOf, keepable, merge, type DryCache, type DryEntry, type DryResult } from './dry-reuse.js';
import { globToRegExp, matchFiles } from './files.js';
import { flakyCandidates } from './flaky.js';
import { freshIsCheaper, staticFreshIsCheaper } from './fresh-first.js';
import type { FrozenOracle } from './frozen.js';
import { createGovernor } from './governor.js';
import { changedLines, nothingSelected, parseMutateSpec, shardOf, touches, withinRange, type MutateRange } from './lanes.js';
import { cgroupLimit, ceilingOf, memoryAvailable } from './memory.js';
import { native, type NativeMutant } from './native.js';
import { startProgress } from './progress.js';
import { withoutSuspects } from './records.js';
import { VERSION } from './reports.js';
import { FILE_KEY, env, stderr } from './runtime.js';
import { createPool, type UnitOutcome } from './scheduler.js';
import { summarizeSpec, tracesFor, type SpecSummary } from './spec-oracle.js';
import { SPEC_TRACES_ENV } from './spec.js';
import { removeWorkDir } from './work-dir.js';

export type Status = 'Killed' | 'Survived' | 'Timeout' | 'NoCoverage' | 'RuntimeError' | 'CompileError' | 'Ignored';

export interface MutantResult extends NativeMutant {
  file: string;
  status: Status;
  statusReason?: string | undefined;
  coveredBy: string[];
  /** A spec oracle's replay tests that reach this mutant (spec-oracle.ts); not in `coveredBy`. */
  specCoveredBy?: string[] | undefined;
  /** The spec oracle's verdict, beside the tests' `status`. */
  spec?: { oracle: string; status: 'Killed' | 'Survived' | 'Unknown'; killedBy?: string[] | undefined } | undefined;
  killedBy?: string[] | undefined;
  testsCompleted?: number | undefined;
  static?: boolean | undefined;
  /** The verdict changed between re-runs: the covering tests are nondeterministic. */
  flaky?: boolean | undefined;
  /** Reused from the incremental cache, not run. */
  reused?: boolean | undefined;
  /** Paths this mutant's run wrote outside the sandbox, found in its unit and put back (diskguard.ts). */
  wrote?: string[] | undefined;
}

export interface TestInfo {
  id: string;
  file: string;
  name: string;
  ms: number;
}

export interface RunStats {
  files: number;
  mutants: number;
  instrumentMs: number;
  dryRunMs: number;
  mutationMs: number;
  /** Static mutants decided in live workers (section 5b), between the warm and the isolated phases. */
  staticMs: number;
  /** Unarmed re-collections in that phase, the guard each live static verdict waits on (runner.ts). */
  staticRecollections: number;
  /** Groups of static mutants armed together (`static.group`), and how many had to be split. */
  staticGroupRuns: number;
  staticGroupSplits: number;
  /** Group survivors run again alone, and those that failed alone: kills a group hid, reported Killed. */
  staticAuditSampled: number;
  staticAuditDisagreed: number;
  isolatedMs: number;
  wallMs: number;
  testExecutions: number;
  /** Warm units, send to outcome, summed over servers: what `mutationMs` is in server time. */
  warmUnitMs: number;
  /** Each test file in the dry run: its own load time (collection and setup), its tests and their summed time, ms. */
  dryFiles?: Record<string, { loadMs: number; tests: number; testMs: number }> | undefined;
  /** Warm units by test file: the mutants they decided, how many units, the unit time (summed over workers) and the time inside armed runs. The data the fresh-or-warm rule is read against. */
  warmByFile?: Record<string, { mutants: number; units: number; ms: number; armedMs: number }> | undefined;
  /** Isolated runs of the first stage: the mutants, the unit time (summed over workers) and the time the Vitest files themselves ran, so the rest is worker start-up. */
  /** Mutants sent to a fresh worker before any warm run, because it costs less there (fresh-first.ts). */
  freshChosen?: number | undefined;
  /** Static mutants sent to a fresh worker before any live run, because it costs less there (fresh-first.ts). */
  staticFresh?: number | undefined;
  freshFirst?: { mutants: number; unitMs: number; runMs: number } | undefined;
  /** Isolated first-stage runs of mutants that run in one test file, by that file: the runs and the time the Vitest file ran, ms. */
  freshByFile?: Record<string, { runs: number; ms: number }> | undefined;
  /** Of `warmUnitMs`, the time inside armed test runs. The rest is starting workers, collecting files, canaries and hooks. */
  warmArmedMs: number;
  /** Isolated runs by what sent the mutant there: the parts of `isolatedRuns`. */
  isolatedByCause: { static: number; stopped: number; unfinished: number; rerun: number; crashed: number; confirm: number; flaky: number };
  /** Survivors confirmed in a live worker (6b, confirm.qnt `LIVE`); those it handed back are in `isolatedByCause.confirm`. */
  confirmLive: number;
  /** Survivors confirmed on cold modules only because a memo could have hidden them: one covering test, which the warm run armed after other runs in the same module instance. */
  staleSurvivors: number;
  watchdogKills: number;
  /** How long each run the warm phase's watchdog stopped had gone, in ms: a stop is at the limit of the test it was running. */
  warmStopsMs: number[];
  /** Of `watchdogKills`, the stops whose worker was idle, waiting (heartbeat.ts). In an isolated run each is a Timeout as it stands. */
  idleStalls: number;
  crashes: number;
  canaryFiles: number;
  /** Of the verdicts the incremental cache would have reused, how many were run afresh to check it, and how many disagreed on detected or not. */
  auditSampled: number;
  auditDisagreed: number;
  /** Contexts restarted because a mutant left state behind (the per-execution canary fired). */
  pollutionRestarts: number;
  /** Of those events, the ones the worker recovered from itself (recover.qnt): registry reset, file collected again, no new worker. */
  pollutionRecovered: number;
  /** Why the restarts happened: each `polluted` record's refusal (runner.ts `recover`), counted by its first words. */
  pollutionRefused: Record<string, number>;
  /** The first full refusal of each kind, to read what a bucket was. */
  pollutionRefusedFirst: Record<string, string>;
  /** Units after which the project on disk had changed (diskguard.ts): put back, and their verdicts and those of the units running beside them re-run. */
  diskWrites: number;
  /**
   * `static.readers: 'report'` (roadmap 2.4): over the static mutants, the tests of every file that
   * loads each one's module (what the static phase runs), and the tests of only the files that read
   * its value. A mutant whose value is untracked, or read while a module loaded, counts its loaders.
   */
  /** Static mutants a live worker handed back to the fresh-worker path, by the reason it gave and the keys it named. */
  staticFallbacks?: Record<string, number> | undefined;
  /** The isolated phase, stage by stage: how many mutants, how long, and the most units running at once. A `rerun` or `recheck` stage runs inside its stage's drain; `at` is when its first run was queued, in ms after that drain began. */
  isolatedStages?: { stage: IsolatedStage; mutants: number; ms: number; peak: number; at?: number }[] | undefined;
  /** Live confirmation (6b) by test file: the mutants it ran there, in how many units, the unit time (summed over workers), and the unarmed re-collections. */
  liveConfirmByFile?: Record<string, { mutants: number; units: number; ms: number; recollections: number }> | undefined;
  staticReaders?: { mutants: number; loaderTests: number; readerTests: number; fellBack: number; dryRunMs: number; auditSampled?: number; auditDisagreed?: number } | undefined;
  /** `incremental` (roadmap 3.3): test files whose dry-run results were kept, run anyway to check them, and of those, how many disagreed (and made the whole dry run run again). */
  dryReuse?: { kept: number; audited: number; disagreed: number } | undefined;
  /** The first few paths those writes touched, so a suite's own scratch in a tracked folder can be told from a mutant's write. */
  diskWritePaths: string[];
  /** Survivors of the warm run that a whole-file re-run killed (cross-test effects). */
  survivorsOverturned: number;
  /** Watchdog timeouts that finished when re-run with 3x the budget: the machine was slow, not the mutant. */
  timeoutsOverturned: number;
  /** Survivors the type checker refused (checker.ts): CompileError, out of the score. */
  compileErrors: number;
  isolatedRuns: number;
  reused: number;
  flakyTests: number;
  flakyMutants: number;
  units: number;
  serversSpawned: number;
  /** Servers closed for sitting idle past `resources.workerIdleTimeout`: memory given back before the run ended. */
  serversReleased: number;
  /** Servers recycled after a unit for holding more than `workerMemoryCeiling`: memory given back while the run went on. */
  serversRecycled: number;
  /** The most memory one server held after a unit, its test processes included, in bytes. */
  workerRssPeak: number;
  /** `resources.workerMemoryLimit`, resolved to bytes per server; undefined when off. */
  workerMemoryCeiling?: number | undefined;
  /** Warm runs past their budget, blocked rather than looping, given their 3x in place instead of a kill. */
  watchdogGraced: number;
  /** Milliseconds unit starts were held because the machine was past `resources.maxLoad` (`R18`). */
  heldByLoadMs: number;
  /** Mutants whose Timeout their worker called itself, the wait able to end by nothing (quiescence.ts): no watchdog wait, no respawn. */
  deadlocks: number;
}

export interface RunResult {
  root: string;
  options: Options;
  sources: Record<string, string>;
  mutants: MutantResult[];
  tests: TestInfo[];
  stats: RunStats;
  score: { detected: number; undetected: number; total: number; mutationScore: number; covered: number };
  /** Each spec oracle's F metrics (spec-oracle.ts). */
  spec?: SpecSummary[] | undefined;
  /** The frozen oracle's comparison, when `frozenOracle` was set (frozen.ts). */
  frozen?: FrozenOracle | undefined;
  /** Set when the run stopped after the dry run (`dryRunOnly`): no verdicts, no reports. */
  dryRunOnly?: boolean | undefined;
}

export class InstrumentFault extends Error {}

/** One mutant's verdict from its isolated runs. */
interface Verdict {
  status: Status;
  /** A Timeout from an idle stop: the test waited past its budget on an idle worker (heartbeat.ts). */
  idle?: boolean | undefined;
  /** An idle Timeout the worker called itself, its wait able to end by nothing (quiescence.ts). Never re-run, as an idle stop. */
  deadlock?: boolean | undefined;
  killedBy?: string[] | undefined;
  /** A Killed whose failing tests all failed by their own timeout: re-run once before it is believed. */
  slow?: boolean | undefined;
  /** A Timeout from two such runs. */
  slowTwice?: boolean | undefined;
  /** A RuntimeError because this mutant's own run took the worker down (not a verdict the run never produced). */
  crashed?: boolean | undefined;
  /** How that worker's process ended (scheduler.ts `exitReason`). */
  exit?: string | undefined;
  /** Tests that ran across its files: Stryker's `testsCompleted`. */
  testsCompleted?: number | undefined;
}

interface ChildRecord {
  type: 'dry' | 'mutant' | 'polluted' | 'recovered' | 'isolated' | 'static-fallback' | 'recollection' | 'static-group' | 'static-audit';
  /** `static-group`: whether the group's run passed (all survive this file) or was split. */
  passed?: boolean;
  /** `static-audit`: a group survivor run again alone failed: the group hid a kill. */
  disagreed?: boolean;
  id?: string;
  /** `isolated`: the run stopped on the mutant's hit-count limit: a runaway, scored Timeout. */
  timeout?: boolean;
  /** `static-fallback`: static mutants a live worker handed back to the fresh-worker path. */
  ids?: string[];
  reason?: string;
  keys?: string[];
  test?: string;
  status?: 'Killed' | 'Survived' | 'Timeout';
  file?: string;
  killed?: boolean;
  failed?: string[];
  /** `isolated`: every test that failed did so by its own timeout: on a loaded machine, a slow test and not a kill. */
  slow?: boolean;
  /** `mutant`: how long this execution took. `isolated`: the Vitest files' own run time in the worker, without its start. */
  ms?: number;
  /** `mutant`, `isolated`: a Timeout the worker called itself: its wait could never end (quiescence.ts). */
  deadlock?: boolean;
  /** `mutant`: the record came from a spec oracle's replay test. */
  spec?: boolean;
  /** `dry`: per test file, the project files its run evaluated (its module graph, outside node_modules). */
  modules?: Record<string, string[]>;
  /** `isolated`: tests that ran (passed or failed) in this file run. */
  ran?: number;
  /** `polluted`: why the worker could not recover in place (runner.ts `recover`); absent when none was tried. */
  refused?: string;
  /**
   * `polluted`, `recovered`: mutants run after the first since the last clean canary; their verdicts are
   * dropped. A `recovered` record drops only the verdicts written before it: the worker runs them again after.
   */
  suspects?: string[];
  tests?: (TestInfo & { state: string; error?: string })[];
  coverage?: { static: Record<string, number>; perTest: Record<string, Record<string, number>> };
  /** `dry` with `trackReads`: the tracked static values each test (or each file's collection) read. */
  reads?: { static: Record<string, number>; perTest: Record<string, Record<string, number>> };
  fileErrors?: { file: string; error: string }[];
  /** `dry`: each test file's own load time, collection plus setup (runner.ts). */
  loadMs?: Record<string, number>;
  /** `dry`: suites whose own hook failed, so Vitest skipped their tests (runner.ts). */
  hookErrors?: { file: string; suite: string; error: string }[];
  /** `dry`: unhandled rejections and uncaught errors the unmutated suite raised (runner.ts). */
  unhandled?: number;
  /** `dry`: test files whose tests run once per collection (runner.ts `runOnce`). */
  runOnce?: string[];
}

function readRecords(file: string): ChildRecord[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as ChildRecord);
}

const sha = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);

/** The lockfiles a project's dependencies are pinned by, nearest first. */
const LOCKFILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];

/** The nearest lockfile's hash, from `root` up: a dependency's code decides verdicts too, and it never enters the module graph. */
function lockfileHash(root: string): string {
  const found = LOCKFILES.map((f) => path.join(root, f)).find((f) => existsSync(f));
  if (found) return sha(readFileSync(found, 'utf8'));
  // Up to the filesystem root, where a directory is its own parent.
  const above = path.dirname(root);
  return above === root ? 'none' : lockfileHash(above);
}

/** The options a verdict depends on: a reused verdict was reached under the same ones. */
const verdictOptions = (o: Options): unknown => ({
  timeoutMS: o.timeoutMS,
  timeoutFactor: o.timeoutFactor,
  excludedMutations: [...o.excludedMutations].sort(),
  ignoreStatic: o.ignoreStatic,
  staticGroup: o.staticGroup,
  staticBudgetMs: o.staticBudgetMs,
  strykerCompat: o.strykerCompat,
  testOverrides: o.testOverrides,
  vitestConfig: o.vitestConfig && existsSync(o.vitestConfig) ? sha(readFileSync(o.vitestConfig, 'utf8')) : null,
});

/**
 * Work units of at most this many (mutant, test) executions: small enough to steal, large enough
 * that each unit's fresh worker, which imports the test file's whole graph, is paid for few units.
 * At 120, module loading was most of the CPU on burgee/controlroom (React/Ink in every worker); 400
 * cut units 172 -> 93 and wall 44 -> 39 s (paratext 39 -> 35 s), and 1000 gained nothing more
 * (2026-10-30). Smaller stays better for a pollution restart, which re-runs the rest of a unit.
 */
/** The stages of the isolated phase: static fallbacks and stragglers, watchdog re-runs, survivor confirmations and their re-checks, flaky re-runs. */
/** `runIsolated`: which verdicts get a 3x run straight away, and where those runs' verdicts go. */
interface Chase {
  when: (id: string, v: Verdict) => boolean;
  into: Map<string, Verdict>;
}
export type IsolatedStage = 'first' | 'rerun' | 'live-confirm' | 'confirm' | 'recheck' | 'flaky';
const UNIT_PAIRS = 400;
/** Characters of a static fallback's reason kept as a counter key in the report. */
const FALLBACK_WHY_CHARS = 160;

/** `static.readers: 'on'`: the survivors run again in every loading file, one in twenty, as `static.group`'s audit picks (runner.ts). */
const READERS_AUDIT_EVERY = 20;
const auditedReader = (id: string): boolean => env['OXMUTATE_STATIC_AUDIT'] === 'all' || [...id].reduce((sum, c) => sum + (c.codePointAt(0) ?? 0), 0) % READERS_AUDIT_EVERY === 0;
/** Killed and Timeout are both detected: the audit compares what the score counts. */
const detected = (s: Status | undefined): boolean => s === 'Killed' || s === 'Timeout';

/** The share of reusable cached verdicts each run decides afresh, to check the cache (load-robust.md, L5). */
const AUDIT_SHARE = 0.05;

/** A Timeout whose worker found its wait could never end (quiescence.ts). */
const DEADLOCK_REASON = 'its test deadlocked: nothing left in the worker could resume it (a hang, called in under a second)';

/** Why an isolated run's Timeout is one: its worker called a deadlock, a stop read idle, or two stops. */
function timeoutReason(v: Verdict): string {
  if (v.deadlock) return DEADLOCK_REASON;
  if (v.idle) return 'its test waited past the budget with the worker idle: a hang, not a slow test';
  if (v.slowTwice) return "its tests failed only by their own timeout, in two runs";
  return 'stopped by the watchdog twice, the second time with 3x the budget';
}

/** A Killed that every failing test reached only by its own timeout: re-run once before it is believed. */
const slowKill = (v: Verdict | undefined): boolean => v?.status === 'Killed' && v.slow === true;
/** A confirmation the watchdog stopped (not an idle stop, which is final) or that was killed only by a test's own timeout: it gets one more run. */
const stoppedConfirm = (v: Verdict | undefined): boolean => (v?.status === 'Timeout' && !v.idle) || slowKill(v);

/** A source position strictly before another. */
const before = (x: MutantResult['start'], y: MutantResult['start']): boolean => x.line < y.line || (x.line === y.line && x.column < y.column);
/** Whether two mutants of one file touch the same source text: one inside the other, or overlapping. */
function overlap(a: MutantResult, b: MutantResult): boolean {
  return a.file === b.file && before(a.start, b.end) && before(b.start, a.end);
}

/**
 * The mutators whose mutants may share a group: each changes one value and removes nothing. A mutant
 * that empties a structure (`[]`, `{}`, a block, a flipped flag) can switch off the very test another
 * mutant fails: on compat-oracle's `hosts.ts`, emptying the list of ungraded directories hid the
 * emptied reason those directories carry, Killed alone and Survived in a group of 25 (2026-11-13,
 * sc8-profile.md §8). Those run alone.
 */
const GROUPABLE: ReadonlySet<string> = new Set(['StringLiteral', 'NumericLiteral', 'Regex']);

/**
 * Mutants as groups of at most `size`. Only value mutants are grouped (GROUPABLE), and no two in a
 * group touch the same source text. First fit, in the order given; every other mutant is a group of
 * one.
 */
export function disjointGroups(mutants: readonly MutantResult[], size: number): string[][] {
  const groups: MutantResult[][] = [];
  for (const m of mutants) {
    const home = GROUPABLE.has(m.mutatorName) ? groups.find((g) => g.length < size && GROUPABLE.has(g[0]?.mutatorName ?? '') && !g.some((other) => overlap(m, other))) : undefined;
    if (home) home.push(m);
    else groups.push([m]);
  }
  return groups.map((g) => g.map((m) => m.id));
}

/** How many times its isolated budget a busy stop gets on its re-run. */
const RERUN_SLACK = 3;

/**
 * No single test execution is waited on past this (owner, 2026-11-04: "we should not wait longer than
 * that"). Every watchdog budget is capped at it per test the run executes, the 3x re-run of a busy stop
 * included. A hang is mostly called by its worker in about half a second (quiescence.ts); the cap
 * bounds the waits it cannot judge.
 */
export const MAX_TEST_MS = 5000;
const MS_PER_MINUTE = 60_000;
const PERCENT = 100;

/** Every test that reaches a mutant: the score's, then a spec oracle's replay tests. */
const allCovering = (m: MutantResult): string[] => [...m.coveredBy, ...(m.specCoveredBy ?? [])];
const percent = (n: number, of: number): number => (of ? (PERCENT * n) / of : PERCENT);

/** Stryker's score: detected over everything valid and not ignored; `covered` leaves out no-coverage. */
function scoreOf(mutants: MutantResult[]): RunResult['score'] {
  const scored = mutants.filter((m) => !['Ignored', 'CompileError', 'RuntimeError'].includes(m.status));
  const detected = scored.filter((m) => m.status === 'Killed' || m.status === 'Timeout').length;
  const noCoverage = scored.filter((m) => m.status === 'NoCoverage').length;
  return { detected, undetected: scored.length - detected, total: scored.length, mutationScore: percent(detected, scored.length), covered: percent(detected, scored.length - noCoverage) };
}

/** The mutants a test's coverage record reaches, as one comparable key. */
const keys = (cov: Record<string, number> | undefined): string => Object.keys(cov ?? {}).sort().join(',');

export async function run(options: Options): Promise<RunResult> {
  const wall0 = performance.now();
  const { root } = options;
  const work = mkdtempSync(path.join(tmpdir(), 'oxmutate-'));
  const stats: RunStats = {
    files: 0, mutants: 0, instrumentMs: 0, dryRunMs: 0, mutationMs: 0, staticMs: 0, staticRecollections: 0, staticGroupRuns: 0, staticGroupSplits: 0, staticAuditSampled: 0, staticAuditDisagreed: 0, isolatedMs: 0, wallMs: 0, testExecutions: 0, warmUnitMs: 0, warmArmedMs: 0, isolatedByCause: { static: 0, stopped: 0, unfinished: 0, rerun: 0, crashed: 0, confirm: 0, flaky: 0 }, confirmLive: 0, staleSurvivors: 0,
    watchdogKills: 0, warmStopsMs: [], idleStalls: 0, deadlocks: 0, crashes: 0, canaryFiles: 0, pollutionRestarts: 0, pollutionRecovered: 0, pollutionRefused: {}, pollutionRefusedFirst: {}, diskWrites: 0, diskWritePaths: [], auditSampled: 0, auditDisagreed: 0, survivorsOverturned: 0, timeoutsOverturned: 0, compileErrors: 0, isolatedRuns: 0, reused: 0, flakyTests: 0, flakyMutants: 0, units: 0, serversSpawned: 0, serversReleased: 0, serversRecycled: 0, workerRssPeak: 0, watchdogGraced: 0, heldByLoadMs: 0,
  };
  let unitSeq = 0;
  const fileFor = (kind: string, ext: string): string => path.join(work, `${kind}-${String(unitSeq++)}.${ext}`);
  const pools: { close(): void; stats: { spawned: number; released: number; recycled: number; rssPeak: number } }[] = [];
  const progress = startProgress(options.reporters, stderr);
  try {
    progress.phase('instrumenting');
    // ── 1. Instrument ─────────────────────────────────────────────────────────────────────────
    // Stryker's `file:line-line` entries select files by their glob and mutants by their range.
    const specs = options.mutate.map(parseMutateSpec);
    const files = matchFiles(root, specs.map((x) => x.glob));
    const rangesFor = (file: string): MutateRange[] | undefined => {
      const here = specs.filter((x) => !x.glob.startsWith('!') && globToRegExp(x.glob).test(file));
      return here.some((x) => !x.range) ? undefined : here.flatMap((x) => (x.range ? [x.range] : []));
    };
    const sources: Record<string, string> = {};
    for (const f of files) sources[f] = readFileSync(path.join(root, f), 'utf8');
    const t0 = performance.now();
    const instrumented = native().instrumentFiles(files.map((f) => ({ path: f, source: sources[f] ?? '' })), { strykerCompat: options.strykerCompat, ignore: options.ignore });
    stats.instrumentMs = performance.now() - t0;
    const parseErrors = instrumented.filter((f) => f.error).map((f) => f.error);
    if (parseErrors.length) throw new InstrumentFault(`cannot parse ${String(parseErrors.length)} file(s): ${parseErrors.slice(0, 3).join('; ')}`);

    const changed = options.since ? await changedLines(root, options.since) : undefined;
    const mutants: MutantResult[] = [];
    /** Mutants the lane selected before `--shard` split them: a shard may own none of a small change. */
    let selected = 0;
    const trackedIds = new Set<string>();
    /** Source files holding a tracked static mutant (`static.readers`). */
    const trackedSources = new Set<string>();
    const codeMap: Record<string, string> = {};
    const directiveErrors: string[] = [];
    for (const f of instrumented) {
      const { disables: offs, errors } = disables(sources[f.path] ?? '', f.path);
      const ranged = rangeDisables(sources[f.path] ?? '', f.path);
      const ranges = rangesFor(f.path);
      directiveErrors.push(...errors, ...ranged.errors);
      let any = false;
      for (const m of f.mutants) {
        if (changed && !touches(changed, f.path, m.start.line, m.end.line)) continue;
        if (ranges && !ranges.some((r) => withinRange(r, m.start, m.end))) continue;
        selected++;
        if (options.shard && shardOf(m.id, options.shard.count) !== options.shard.index) continue;
        const off = offs.find((d) => d.line === m.start.line && (d.mutators === 'all' || d.mutators.includes(m.mutatorName)));
        const inRange = ranged.reasonFor(m.start.line, m.mutatorName);
        const excluded = options.excludedMutations.includes(m.mutatorName);
        if (m.tracked) {
          trackedIds.add(m.id);
          trackedSources.add(path.join(root, f.path));
        }
        const { tracked: _tracked, ...plain } = m;
        mutants.push({
          ...plain,
          file: f.path,
          coveredBy: [],
          status: off || inRange !== undefined || excluded || m.ignoredReason ? 'Ignored' : 'NoCoverage',
          statusReason: off?.reason ?? inRange ?? m.ignoredReason ?? (excluded ? `excluded mutator ${m.mutatorName}` : undefined),
        });
        any = true;
      }
      if (any && f.code) codeMap[path.join(root, f.path)] = f.code;
    }
    if (directiveErrors.length) throw new InstrumentFault(directiveErrors.join('\n'));
    stats.files = files.length;
    stats.mutants = mutants.length;
    // The frozen oracle's second run (`testOverrides`) selects the same mutants: said once.
    if (options.since && changed && selected === 0 && !options.testOverrides) stderr.write(nothingSelected(options.since, changed) ?? '');
    const mapFile = path.join(work, 'instrumented.json');
    // The frozen oracle's base-ref test files ride along in the same map (frozen.ts).
    writeFileSync(mapFile, JSON.stringify({ ...codeMap, ...options.testOverrides }));

    // ── 1b. The build, once, before anything runs (Stryker's `buildCommand`) ─────────────────
    if (options.buildCommand) {
      const [command = '', ...args] = options.buildCommand.trim().split(/\s+/);
      const built = await spawn(command, args, { cwd: root, runtime: ambientRuntime() });
      if (!built.ok) throw new InstrumentFault(`buildCommand \`${options.buildCommand}\` exited ${String(built.code)}: ${(built.stderr || built.stdout).trim().slice(-1500)}. fix: make the build pass on its own first`);
    }

    const envKey = sha(JSON.stringify({ oxmutate: VERSION, node: process.version, lock: lockfileHash(root), options: verdictOptions(options) }));

    // ── 1c. The command runner: any test command, one process per mutant (command-runner.ts) ──
    if (options.commandRunner) {
      const m0 = performance.now();
      try {
        const cache = options.incremental ? { file: options.incrementalFile, key: envKey } : undefined;
        const ran = await runCommandMutants({ root, command: options.commandRunner, codeMap, concurrency: options.concurrency, timeoutMS: options.timeoutMS, timeoutFactor: options.timeoutFactor, dryRunTimeoutMinutes: options.dryRunTimeoutMinutes, cache }, mutants);
        stats.dryRunMs = ran.dryMs;
        stats.testExecutions = ran.executions;
        stats.reused = mutants.filter((m) => m.reused).length;
      } catch (error) {
        throw new InstrumentFault(error instanceof Error ? error.message : String(error));
      }
      stats.mutationMs = performance.now() - m0;
      stats.wallMs = performance.now() - wall0;
      return { root, options, sources, mutants, tests: [], stats, score: scoreOf(mutants) };
    }

    // ── 2. Dry run, twice (the second only to find nondeterministic tests) ────────────────────
    const fileHashes = new Map<string, string>();
    const fileHash = (abs: string): string => {
      let h = fileHashes.get(abs);
      if (h === undefined) {
        h = existsSync(abs) ? sha(readFileSync(abs, 'utf8')) : 'missing';
        fileHashes.set(abs, h);
      }
      return h;
    };
    type Cached = { fp: string; status: Status; killedBy?: string[] | undefined; testsCompleted?: number | undefined };
    const stored = options.incremental && existsSync(options.incrementalFile) ? (JSON.parse(readFileSync(options.incrementalFile, 'utf8')) as { mutants?: Record<string, Cached>; dry?: DryCache }) : undefined;
    // Roadmap 3.3: a test file's dry run is kept under a key of everything it depends on: the verdict
    // key's environment, the Vitest config and package.json, and each module of its graph with its
    // content and the ids of the mutants instrumented in it this run. The test file is in its own
    // graph, so its content is in the key too (and a deleted one reads as missing).
    const idsIn = new Map<string, string[]>();
    for (const m of mutants) {
      const abs = path.join(root, m.file);
      (idsIn.get(abs) ?? idsIn.set(abs, []).get(abs))?.push(m.id);
    }
    const configKey = [...VITE_CONFIGS, 'package.json'].map((f) => path.join(root, f)).filter((f) => existsSync(f)).map((f) => `${f}=${fileHash(f)}`).join(':');
    const dryKeyOf = (_file: string, modules: readonly string[]): string => sha([envKey, configKey, ...[...modules].sort().map((f) => `${f}=${fileHash(f)}=${(idsIn.get(f) ?? []).join(',')}`)].join(':'));
    // Spec oracles' traces, generated once; servers inherit where they are (spec.ts reads it).
    const traceDirs: Record<string, string> = {};
    for (const oracle of options.specOracles) traceDirs[oracle.name] = await tracesFor(oracle, root, work);
    if (options.specOracles.length) env[SPEC_TRACES_ENV] = JSON.stringify(traceDirs);
    const inContainer = env['OXMUTATE_CONTAINER'] === 'inside';
    const dryPool = createPool({ root, vitestConfig: options.vitestConfig, workers: options.concurrency, instrumentedMap: mapFile, nodeArgs: options.testRunnerNodeArgs }, 1, { workDir: work, tag: 'dry', lifecycle: options.workers });
    pools.push(dryPool);
    // The last dry server's stderr: what Vitest said when it ran nothing.
    let serverSaid = '';
    const dryRun = async (trackReads = false, skip: readonly string[] = []): Promise<DryResult> => {
      const unit: Unit = { mode: 'dry', files: [], results: fileFor('dry', 'jsonl'), progress: fileFor('dry', 'progress'), ...(trackReads && { trackReads: true }), ...(skip.length > 0 && { skip: [...skip] }) };
      let failure: UnitOutcome | undefined;
      let overBudget = false;
      await dryPool.drain([unit], () => options.dryRunTimeoutMinutes * MS_PER_MINUTE, (_, o) => {
        serverSaid = o.stderr;
        if (o.crashed) failure = o;
        if (o.killedFor) overBudget = true;
        return [];
      });
      if (overBudget) throw new InstrumentFault(`the dry run took longer than dryRunTimeoutMinutes (${String(options.dryRunTimeoutMinutes)}). fix: raise dryRunTimeoutMinutes, or find the test that hangs with no mutant active`);
      const recs = readRecords(unit.results).filter((r) => r.type === 'dry');
      if (failure && recs.length === 0) throw new InstrumentFault(`the dry run did not complete: ${failure.stderr.slice(-1500)}`);
      const perTest: Record<string, Record<string, number>> = {};
      const stat: Record<string, number> = {};
      const reads = { static: {} as Record<string, number>, perTest: {} as Record<string, Record<string, number>> };
      for (const r of recs) {
        Object.assign(perTest, r.coverage?.perTest ?? {});
        for (const [k, v] of Object.entries(r.coverage?.static ?? {})) stat[k] = (stat[k] ?? 0) + v;
        Object.assign(reads.perTest, r.reads?.perTest ?? {});
        Object.assign(reads.static, r.reads?.static ?? {});
      }
      const fileErrors = recs.flatMap((r) => r.fileErrors ?? []);
      if (fileErrors.length) {
        throw new InstrumentFault(`${String(fileErrors.length)} test file(s) failed to load during the dry run, so their tests would be missing from every verdict: ${fileErrors.slice(0, 3).map((e) => `${path.relative(root, e.file)}: ${e.error}`).join('; ')}. fix: ${dryFix(fileErrors.map((e) => e.error), inContainer, 'make the files load first')}`);
      }
      const hookErrors = recs.flatMap((r) => r.hookErrors ?? []);
      if (hookErrors.length) {
        throw new InstrumentFault(`${String(hookErrors.length)} beforeAll/afterAll hook(s) failed with no mutant active, so the tests under them never ran and their mutants would be NoCoverage: ${hookErrors.slice(0, 3).map((e) => `${path.relative(root, e.file)}: ${e.error}`).join('; ')}. fix: make the hook pass in the dry run (raise hookTimeout, or fix the hook) first`);
      }
      // A mutant that raises one is Killed (runner.ts), so a suite that raises one unmutated would kill every mutant it covers.
      const unhandled = recs.reduce((n, r) => n + (r.unhandled ?? 0), 0);
      if (unhandled > 0) throw new InstrumentFault(`the suite raised ${String(unhandled)} unhandled error(s) with no mutant active, so no verdict can be trusted. fix: make \`vitest run\` pass with no "Unhandled Errors" first`);
      return { tests: recs.flatMap((r) => r.tests ?? []), perTest, static: stat, runOnce: recs.flatMap((r) => r.runOnce ?? []), loadMs: Object.assign({}, ...recs.map((r) => r.loadMs ?? {})) as Record<string, number>, modules: Object.assign({}, ...recs.map((r) => r.modules ?? {})) as Record<string, string[]>, reads };
    };
    progress.phase('dry run');
    const d0 = performance.now();
    // OXMUTATE_DRY_AUDIT: `all` audits every kept file, `none` none (tests that count kept files).
    const dryAudit = env['OXMUTATE_DRY_AUDIT'];
    let { kept, audited: dryAudited } = keepable(stored?.dry, dryKeyOf, () => dryAudit === 'all' || (dryAudit !== 'none' && Math.random() < AUDIT_SHARE));
    let fresh = await dryRun(false, Object.keys(kept));
    // Kept files are believed only while every audited one agrees, and while no hit escapes a file
    // (a setup file's, which no kept file can account for): otherwise the whole suite runs again.
    const disagreed = Object.entries(dryAudited).filter(([file, entry]) => !agrees(fresh, file, entry)).length;
    if (stored?.dry) {
      if (Object.keys(kept).length > 0 && (disagreed > 0 || Object.keys(fresh.static).length > 0)) {
        kept = {};
        fresh = await dryRun();
      }
      stats.dryReuse = { kept: Object.keys(kept).length, audited: Object.keys(dryAudited).length, disagreed };
    }
    const keptFiles = Object.keys(kept);
    const dry = merge(fresh, kept);
    stats.dryRunMs = performance.now() - d0;
    stats.dryFiles = {};
    for (const t of dry.tests) {
      const mine = (stats.dryFiles[t.file] ??= { loadMs: dry.loadMs?.[t.file] ?? 0, tests: 0, testMs: 0 });
      mine.tests++;
      mine.testMs += t.ms;
    }
    // `static.readers: 'report'`: the same suite once more with reads tracked, before the flaky check
    // takes the dry pool. Its verdicts are not used; a test that fails only here (a Proxy it did not
    // expect) makes every static mutant count its loaders.
    // Only when a source holding tracked mutants is loaded by more than one test file: with one
    // loader there is no file to leave out, and the second dry run would be pure cost.
    const loaders = (source: string): number => Object.values(dry.modules).filter((mods) => mods.includes(source)).length;
    const trackReads = options.staticReaders !== 'off' && [...trackedSources].some((source) => loaders(source) > 1);
    const r0 = performance.now();
    if (trackReads) progress.phase('dry run with reads tracked (static.readers)');
    // Kept files' reads, when every one has them; otherwise the tracked run covers the whole suite.
    const trackedRun = async (): Promise<DryResult> => (Object.values(kept).every((e: DryEntry) => e.reads !== undefined) ? merge(await dryRun(true, keptFiles), kept) : dryRun(true));
    const tracking = trackReads ? await trackedRun() : undefined;
    const readersDryRunMs = performance.now() - r0;
    const failing = dry.tests.filter((t) => t.state === 'fail');
    const errorsOf = failing.flatMap((t) => (t.error === undefined ? [] : [t.error]));
    if (failing.length) throw new InstrumentFault(`${String(failing.length)} test(s) fail with no mutant active, so no verdict can be trusted: ${failing.slice(0, 5).map((t) => t.name).join('; ')}.${firstError(errorsOf)} fix: ${dryFix(errorsOf, inContainer, 'make the suite pass first')}`);
    if (dry.tests.length === 0 && !options.allowEmpty) throw new InstrumentFault(emptyDryRun(serverSaid));

    // The second dry run only finds nondeterministic tests, which matter at step 7: it runs beside
    // the warm phase instead of before it (6 s of a 107 s burgee/controlroom run, 2026-10-27).
    const findFlakyTests = async (): Promise<Set<string>> => {
      const flaky = new Set<string>();
      if (options.flakyReruns > 0) {
        const second = await dryRun(false, keptFiles);
        const again = new Map(second.tests.map((t) => [t.id, t]));
        for (const t of dry.tests) {
          // A kept file's tests did not run again: their flakiness is the kept run's.
          if (kept[t.file]?.flaky.includes(t.id)) flaky.add(t.id);
          if (kept[t.file]) continue;
          const b = again.get(t.id);
          if (!b || b.state !== t.state || keys(dry.perTest[t.id]) !== keys(second.perTest[t.id])) flaky.add(t.id);
        }
      }
      dryPool.close();
      return flaky;
    };
    const flakyCheck = findFlakyTests();
    flakyCheck.catch(() => undefined); // awaited at step 7; a run that fails first must not also reject unhandled

    const testInfo = new Map(dry.tests.map((t) => [t.id, t]));
    const coveringTests = new Map<string, string[]>();
    const hits = new Map<string, number>();
    /** Static mutant → the test files whose collection (imports, beforeAll) reached it. */
    const staticFiles = new Map<string, Set<string>>();
    for (const [testId, perMutant] of Object.entries(dry.perTest)) {
      if (testId.startsWith(FILE_KEY)) {
        const file = testId.slice(FILE_KEY.length);
        for (const [id, n] of Object.entries(perMutant)) {
          (staticFiles.get(id) ?? staticFiles.set(id, new Set()).get(id))?.add(file);
          hits.set(id, (hits.get(id) ?? 0) + n);
        }
        continue;
      }
      for (const [id, n] of Object.entries(perMutant)) {
        if (!coveringTests.has(id)) coveringTests.set(id, []);
        coveringTests.get(id)?.push(testId);
        hits.set(id, (hits.get(id) ?? 0) + n);
      }
    }
    const staticIds = new Set([...Object.keys(dry.static), ...staticFiles.keys()]);
    // A spec oracle's replay tests, by test id → oracle name. They are not tests of the score:
    // their kills are reported as the spec's, on a track of their own.
    const specOf = new Map<string, string>();
    for (const oracle of options.specOracles) {
      const replay = new Set(matchFiles(root, oracle.replay).map((f) => path.join(root, f)));
      for (const t of dry.tests) if (replay.has(t.file)) specOf.set(t.id, oracle.name);
    }
    const specVerdict = (m: MutantResult, recs: ChildRecord[]): NonNullable<MutantResult['spec']> => {
      const oracle = specOf.get(m.specCoveredBy?.[0] ?? '') ?? '';
      const killers = recs.filter((r) => r.status === 'Killed' || r.status === 'Timeout');
      if (killers.length) return { oracle, status: 'Killed', killedBy: [...new Set(killers.map((r) => r.test ?? ''))] };
      return { oracle, status: recs.length >= (m.specCoveredBy?.length ?? 0) && !unfinished.has(m.id) ? 'Survived' : 'Unknown' };
    };
    const byCostOf = (a: string, b: string): number => (testInfo.get(a)?.ms ?? 0) - (testInfo.get(b)?.ms ?? 0);
    for (const m of mutants) {
      if (m.status === 'Ignored') continue;
      const covering = coveringTests.get(m.id) ?? [];
      m.coveredBy = covering.filter((t) => !specOf.has(t)).sort(byCostOf);
      const specCovering = covering.filter((t) => specOf.has(t)).sort(byCostOf);
      if (specCovering.length) m.specCoveredBy = specCovering;
      if (staticIds.has(m.id)) {
        m.static = true;
        if (options.ignoreStatic) {
          m.status = 'Ignored';
          m.statusReason = IGNORE_STATIC_REASON;
        }
      }
    }

    if (options.dryRunOnly) {
      stats.wallMs = performance.now() - wall0;
      const tests = dry.tests.map(({ id, file, name, ms }) => ({ id, file, name, ms }));
      return { root, options, sources, mutants, tests, stats, score: { detected: 0, undetected: 0, total: 0, mutationScore: 0, covered: 0 }, dryRunOnly: true };
    }

    // ── 3. Incremental reuse ──────────────────────────────────────────────────────────────────
    // A reused verdict must be one this run would reach: the mutated source, every test file that
    // runs it (a static mutant's are the files that load its module), every project file those tests
    // evaluated (their module graph from the dry run), and what decides a verdict besides the code
    // (oxmutate's version, Node's, the lockfile, the options). Before, only the source and the covering
    // test files counted, and a static mutant's fingerprint was its source alone.
    const fingerprint = (m: MutantResult): string => {
      const testFiles = new Set([...m.coveredBy.map((t) => testInfo.get(t)?.file ?? ''), ...(staticFiles.get(m.id) ?? [])]);
      const graph = new Set([...testFiles].flatMap((f) => dry.modules[f] ?? []).filter((f) => !testFiles.has(f) && f !== path.join(root, m.file)));
      return sha([envKey, sha(sources[m.file] ?? ''), ...[...testFiles].sort().map(fileHash), '|', ...[...graph].sort().map((f) => `${f}=${fileHash(f)}`)].join(':'));
    };
    /** Cached verdicts this run decided afresh to check the cache by, and what the cache said. */
    const audited = new Map<string, Status>();
    const cache: Record<string, Cached> = stored?.mutants ?? {};
    for (const m of mutants) {
      if (m.status === 'Ignored' || (!m.static && m.coveredBy.length === 0)) continue;
      const hit = cache[m.id];
      if (hit && hit.fp === fingerprint(m)) {
        // The audit: a share of the verdicts the cache would reuse run anyway, and must agree.
        if (Math.random() < AUDIT_SHARE) {
          audited.set(m.id, hit.status);
          continue;
        }
        m.status = hit.status;
        m.killedBy = hit.killedBy;
        m.testsCompleted = hit.testsCompleted;
        m.reused = true;
        stats.reused++;
      }
    }

    // ── 4. Warm units on the server pool ──────────────────────────────────────────────────────
    // Static mutants, hybrids included, never run warm: a module evaluated without the mutant
    // cannot stand in for one evaluated with it. Tried 2026-10-27: warm kills of hybrids gave 3
    // false kills on burgee/paratext (an import-time registration the tests then read).
    const toRun = mutants.filter((m) => !m.reused && m.status !== 'Ignored' && !m.static && allCovering(m).length > 0);
    const byId = new Map(mutants.map((m) => [m.id, m]));
    /** The switch-taken count past which a run is a runaway: 100x what the dry run saw, at least 1000. */
    const hitLimitOf = (id: string): number => Math.max(1000, (hits.get(id) ?? 1) * 100);
    const hitLimits = Object.fromEntries(toRun.map((m) => [m.id, hitLimitOf(m.id)]));
    const maxTestMs = (id: string): number => { const m = byId.get(id); return Math.max(0, ...(m ? allCovering(m) : []).map((t) => testInfo.get(t)?.ms ?? 0)); };
    // The watchdog is for runaways, which loop in fast code; a slow test under a loaded machine is
    // not one. 3x the covering test's dry-run time, not Stryker's 1.5x: at 1.5x, subprocess-heavy
    // burgee/paratext tests were stopped as false timeouts (2026-10-27).
    // The limit is the running test's own when the warm worker's mark names it (its dry-run time): a
    // mutant that hangs a 10 ms test is stopped in a fraction of a second, not after the budget of the
    // slowest test that covers it. The floor is `timeoutMS` plus 250 ms, as for any test.
    const warmBudget = (id: string, testMs: number | undefined = undefined): number => Math.min(MAX_TEST_MS, options.timeoutMS + Math.max(options.timeoutFactor, 3) * (testMs ?? maxTestMs(id)) + 250);
    /**
     * A blocked, not looping, warm run gets the 3x its re-run would get, in place: a kill there cost
     * a server start and that re-run (compat-oracle, 2026-11-15: 25 stops in 12 minutes, every one
     * busy at 0–6% CPU, its worker in `spawnSync`). Still within MAX_TEST_MS per test it runs.
     */
    const warmGrace = (id: string, testMs: number | undefined = undefined): number => {
      const m = byId.get(id);
      return Math.min(RERUN_SLACK * warmBudget(id, testMs), MAX_TEST_MS * Math.max(1, m ? allCovering(m).length : 1));
    };

    // Files a mutant's covering tests live in, cheapest first (by the covering tests' time there).
    const fileOrder = new Map<string, string[]>();
    for (const m of toRun) {
      const cost = new Map<string, number>();
      for (const t of allCovering(m)) {
        const info = testInfo.get(t);
        if (info) cost.set(info.file, (cost.get(info.file) ?? 0) + info.ms + 0.05);
      }
      fileOrder.set(m.id, [...cost].sort((a, b) => a[1] - b[1]).map(([f]) => f));
    }
    type Plan = Record<string, string[]>;
    /** Each planned test's dry-run time: a worker's deadlock confirm window scales with it (quiescence.ts). */
    const testMsOf = (plan: Plan): Record<string, number> => Object.fromEntries(Object.keys(plan).map((t) => [t, testInfo.get(t)?.ms ?? 0]));
    const planUnits = new Map<string, { file: string; plan: Plan; depth: number }>();
    const unfinished = new Set<string>();
    const makeUnit = (file: string, plan: Plan, depth = 0): Unit => {
      const unit: Unit = { mode: 'mutant', files: [file], results: fileFor('unit', 'jsonl'), progress: fileFor('unit', 'progress'), plan: fileFor('plan', 'json') };
      writeFileSync(unit.plan as string, JSON.stringify({ tests: plan, hitLimits, skip: [], specTests: [...specOf.keys()], runOnce: dry.runOnce, testMs: testMsOf(plan) }));
      planUnits.set(unit.results, { file, plan, depth });
      stats.units++;
      return unit;
    };
    /** Split a file's plan into units of about UNIT_PAIRS executions, by mutant. */
    const unitsFor = (file: string, plan: Plan): Unit[] => {
      const ids = [...new Set(Object.values(plan).flat())];
      const pairs = Object.values(plan).reduce((sum, l) => sum + l.length, 0);
      const parts = Math.max(1, Math.min(ids.length, Math.ceil(pairs / UNIT_PAIRS)));
      return Array.from({ length: parts }, (_, i) => {
        const mine = new Set(ids.filter((_, j) => j % parts === i));
        return makeUnit(file, Object.fromEntries(Object.entries(plan).map(([t, l]) => [t, l.filter((id) => mine.has(id))]).filter(([, l]) => (l as string[]).length > 0)));
      });
    };
    /** Units for these mutants, each planned only in the files `pick` selects for it. */
    const unitsForRound = (mutantsHere: MutantResult[], pick: (m: MutantResult) => string[]): Unit[] => {
      const perFile = new Map<string, Map<string, string[]>>();
      for (const m of mutantsHere) {
        const files = new Set(pick(m));
        for (const t of allCovering(m)) {
          const file = testInfo.get(t)?.file;
          if (!file || !files.has(file)) continue;
          if (!perFile.has(file)) perFile.set(file, new Map());
          const tests = perFile.get(file) as Map<string, string[]>;
          if (!tests.has(t)) tests.set(t, []);
          tests.get(t)?.push(m.id);
        }
      }
      const units = [...perFile].flatMap(([file, tests]) => unitsFor(file, Object.fromEntries(tests)));
      // Sizing and ordering units by dry-run time instead of pair count (longest first) was tried:
      // 30% more units and ~10% more CPU on burgee/controlroom, and no wall-clock gain that this
      // machine's load (average 21 to 76 across the A/B) could show (2026-10-27).
      const weight = (u: Unit): number => Object.values(planUnits.get(u.results)?.plan ?? {}).reduce((sum, l) => sum + l.length, 0);
      return units.sort((a, b) => weight(b) - weight(a));
    };

    const records: ChildRecord[] = [];
    // ── Writes outside the sandbox (diskguard.ts) ──
    // Units run side by side, so a write found when one unit ends may be any running unit's: every
    // unit in flight then is tainted, its verdicts dropped when it ends and its work re-queued in
    // halves. A unit down to one mutant that finds the write names that mutant.
    const disk = env['OXMUTATE_NO_DISKGUARD'] ? undefined : await guardDisk(root);
    const inFlight = new Set<string>();
    const tainted = new Set<string>();
    const writers = new Map<string, string[]>();
    const diskWrittenDuring = async (unit: Unit): Promise<Unit[] | undefined> => {
      const change: DiskChange | undefined = await disk?.check();
      const dirty = change !== undefined && !isClean(change);
      if (dirty) {
        stats.diskWrites++;
        for (const p of [...change.changed, ...change.added, ...change.removed]) if (stats.diskWritePaths.length < 5 && !stats.diskWritePaths.includes(p)) stats.diskWritePaths.push(p);
        if (!disk?.restore(change)) {
          throw new InstrumentFault(`a mutant wrote outside the sandbox and the project could not be put back: ${[...change.changed, ...change.added, ...change.removed].join(', ')}. fix: restore them (git checkout / git clean), and see which test writes into the project`);
        }
        for (const other of inFlight) tainted.add(other);
      }
      if (!dirty && !tainted.delete(unit.results)) return undefined;
      const entry = planUnits.get(unit.results);
      if (!entry) return [];
      const ids = [...new Set(Object.values(entry.plan).flat())];
      const paths = change ? [...change.changed, ...change.added, ...change.removed] : [];
      if (dirty && ids.length === 1) {
        // One mutant left in the unit that found the write: it is named with the paths. Alone on the
        // machine, it is the writer and its own verdict stands (its run began on a clean project);
        // with units beside it, the isolated path decides it again.
        const id = ids[0] as string;
        writers.set(id, paths);
        if (inFlight.size === 0) records.push(...readRecords(unit.results));
        else unfinished.add(id);
        return [];
      }
      if (entry.depth >= 40) {
        for (const id of ids) unfinished.add(id);
        return [];
      }
      if (ids.length < 2) return [makeUnit(entry.file, entry.plan, entry.depth + 1)];
      const half = new Set(ids.slice(0, Math.ceil(ids.length / 2)));
      const pick = (inHalf: boolean): Plan => Object.fromEntries(Object.entries(entry.plan).map(([t, l]) => [t, l.filter((id) => half.has(id) === inHalf)]).filter(([, l]) => (l as string[]).length > 0));
      return [makeUnit(entry.file, pick(true), entry.depth + 1), makeUnit(entry.file, pick(false), entry.depth + 1)];
    };
    const runaways = new Set<string>();
    /** Of them, the stops that read busy (heartbeat.ts): a loop or a slow test, not an idle wait. */
    const busyStops = new Set<string>();
    const crashedIds = new Set<string>();
    /** How each crashed mutant's worker ended. */
    const crashedBy = new Map<string, string>();
    /** Mutants whose warm worker went down: each runs once alone in a fresh worker before it is a RuntimeError (crash.ts). */
    const aloneIds = new Set<string>();
    // Dependencies inlined here too, so the static phase (5b) reuses these servers instead of starting its own.
    const governor = createGovernor(options.maxLoad);
    // The slots and the warm spare share the memory the run has (memory.ts): past its share after a unit, a server is recycled.
    // Inside the container oxmutate starts the run has a limit even without container.memory: the engine's VM, which an OOM kill takes whole.
    const memoryCeiling = ceilingOf(options.workerMemoryLimit, { servers: options.concurrency + (options.workers.warm ? 1 : 0), available: memoryAvailable(), limited: cgroupLimit() !== undefined || env[INSIDE] === 'inside' });
    stats.workerMemoryCeiling = memoryCeiling;
    const pool = createPool({ root, vitestConfig: options.vitestConfig, workers: 1, instrumentedMap: mapFile, nodeArgs: options.testRunnerNodeArgs, inlineDeps: true }, options.concurrency, { workDir: work, tag: 'mutant', lifecycle: { ...options.workers, memoryCeiling }, governor, lowPriority: options.lowPriority });
    pools.push(pool);
    /** Mutants decided on one verdict track: the tests', or a spec oracle's replay tests'. */
    const killedSoFar = (spec: boolean): Set<string> => new Set([...runaways, ...crashedIds, ...records.filter((r) => r.type === 'mutant' && r.status !== 'Survived' && Boolean(r.spec) === spec).map((r) => r.id ?? '')]);
    const afterUnit = async (unit: Unit, outcome: UnitOutcome): Promise<Unit[]> => {
      inFlight.delete(unit.results);
      stats.warmUnitMs += outcome.ms ?? 0;
      const wrote = await diskWrittenDuring(unit);
      if (wrote) return wrote;
      // Verdicts a failed canary cannot vouch for are dropped; their pairs are re-queued below.
      const raw = readRecords(unit.results);
      const unitFile = planUnits.get(unit.results)?.file;
      if (unitFile) {
        const mine = ((stats.warmByFile ??= {})[unitFile] ??= { mutants: 0, units: 0, ms: 0, armedMs: 0 });
        const armed = raw.filter((r) => r.type === 'mutant');
        mine.units++;
        mine.ms += outcome.ms ?? 0;
        mine.mutants += new Set(armed.map((r) => r.id)).size;
        mine.armedMs += armed.reduce((sum, r) => sum + (r.ms ?? 0), 0);
      }
      const suspect = new Set(raw.filter((r) => r.type === 'polluted').flatMap((r) => (r.suspects ?? []).map((id) => `${id}|${r.test ?? ''}`)));
      const recs = withoutSuspects(raw.filter((r) => !(r.type === 'mutant' && suspect.has(`${r.id ?? ''}|${r.test ?? ''}`))));
      stats.pollutionRecovered += recs.filter((r) => r.type === 'recovered').length;
      for (const r of recs.filter((x) => x.type === 'polluted')) {
        const full = r.refused ?? 'no recovery tried (a deadlock, or OXMUTATE_ISOLATE_POLLUTION=1)';
        const why = full.split(':')[0] as string;
        stats.pollutionRefused[why] = (stats.pollutionRefused[why] ?? 0) + 1;
        stats.pollutionRefusedFirst[why] ??= full;
      }
      records.push(...recs);
      const wasPolluted = recs.some((r) => r.type === 'polluted');
      if (wasPolluted) stats.pollutionRestarts++;
      if (!outcome.killedFor && !outcome.crashed && !wasPolluted) return [];
      const bad = outcome.killedFor ?? outcome.crashedFor;
      if (outcome.killedFor) {
        runaways.add(outcome.killedFor);
        if (outcome.stall !== 'idle') busyStops.add(outcome.killedFor);
      }
      else if (bad) {
        crashedIds.add(bad);
        if (outcome.exit !== undefined) crashedBy.set(bad, outcome.exit);
      }
      // The rest of the unit: pairs not yet run, mutants not yet decided, into a fresh context.
      const ran = new Set(recs.filter((r) => r.type === 'mutant').map((r) => `${r.id ?? ''}|${r.test ?? ''}`));
      const decided = { tests: killedSoFar(false), spec: killedSoFar(true) };
      const { file, plan, depth } = planUnits.get(unit.results) as { file: string; plan: Plan; depth: number };
      const rest: Plan = {};
      for (const [t, ids] of Object.entries(plan)) {
        const done = specOf.has(t) ? decided.spec : decided.tests;
        const left = ids.filter((id) => !done.has(id) && !ran.has(`${id}|${t}`));
        if (left.length) rest[t] = left;
      }
      if (Object.keys(rest).length === 0) return [];
      // A unit that made no progress, or that keeps being polluted, is left to the isolated
      // re-run rather than retried for ever.
      if (ran.size === 0 || depth >= 40) {
        for (const id of new Set(Object.values(rest).flat())) unfinished.add(id);
        return [];
      }
      const ids = [...new Set(Object.values(rest).flat())];
      if (ids.length < 2) return [makeUnit(file, rest, depth + 1)];
      const half = new Set(ids.slice(0, Math.ceil(ids.length / 2)));
      const pickHalf = (inHalf: boolean): Plan => Object.fromEntries(Object.entries(rest).map(([t, l]) => [t, l.filter((id) => half.has(id) === inHalf)]).filter(([, l]) => (l as string[]).length > 0));
      return [makeUnit(file, pickHalf(true), depth + 1), makeUnit(file, pickHalf(false), depth + 1)];
    };
    const killedCount = (): string => `${String(killedSoFar(false).size)} of ${String(toRun.length)} mutants killed so far`;
    progress.phase('warm runs', killedCount);
    const m0 = performance.now();
    // One round, every covering file at once. A two-round plan (cheapest file first, survivors
    // to the rest) cut executions 23% on burgee/paratext but took 2.9x longer: the second round
    // waits for the first to drain, and the expensive files then run as a tail (2026-10-27).
    // Kills are filtered out at dispatch, not when a unit is built: most units wait in the queue while
    // others run, and a mutant another unit has killed (vouched for by its canary) needs no more of its
    // covering tests. 1,022 of 6,550 warm executions on burgee/paratext ran after the mutant's kill
    // (2026-10-30). Verdicts are unchanged: a Killed mutant needs no other pair (dispatch.qnt).
    const beforeUnit = (unit: Unit): boolean => {
      inFlight.add(unit.results);
      const entry = planUnits.get(unit.results);
      if (!entry) return true;
      const decided = { tests: killedSoFar(false), spec: killedSoFar(true) };
      const left: Plan = {};
      for (const [t, ids] of Object.entries(entry.plan)) {
        const done = specOf.has(t) ? decided.spec : decided.tests;
        const keep = ids.filter((id) => !done.has(id));
        if (keep.length) left[t] = keep;
      }
      if (Object.keys(left).length === 0) {
        inFlight.delete(unit.results);
        return false;
      }
      entry.plan = left;
      writeFileSync(unit.plan as string, JSON.stringify({ tests: left, hitLimits, skip: [], specTests: [...specOf.keys()], runOnce: dry.runOnce, testMs: testMsOf(left) }));
      return true;
    };
    pool.stats.stops = [];
    // A mutant that costs less in a fresh worker than warm goes there at once (fresh-first.ts); its verdict is the
    // reference one, so nothing about it is confirmed later. OXMUTATE_FRESH_FIRST=1 sends every covered mutant, the
    // static ones too (OXMUTATE_ISOLATE_ALL without the warm phase whose results it discards); =0 sends none.
    const freshFirst = env['OXMUTATE_FRESH_FIRST'] === '1';
    const coverMs = (m: MutantResult): number => [...new Set(m.coveredBy)].reduce((sum, t) => sum + (testInfo.get(t)?.ms ?? 0), 0);
    const goesFresh = (m: MutantResult): boolean => m.coveredBy.length > 0 && (freshFirst || (env['OXMUTATE_FRESH_FIRST'] !== '0' && !m.specCoveredBy && freshIsCheaper(coverMs(m))));
    const freshNow = new Set(toRun.filter(goesFresh).map((m) => m.id));
    stats.freshChosen = freshNow.size;
    const warmNow = toRun.filter((m) => !freshNow.has(m.id));
    if (warmNow.length > 0) await pool.drain(unitsForRound(warmNow, (m) => fileOrder.get(m.id) ?? []), (_, id, testMs) => warmBudget(id, testMs), afterUnit, { prepare: beforeUnit, grace: (_, id, testMs) => warmGrace(id, testMs) });
    stats.warmStopsMs = pool.stats.stops;
    stats.mutationMs = performance.now() - m0;

    // ── 5. Verdicts from the warm run ─────────────────────────────────────────────────────────
    const byMutant = new Map<string, ChildRecord[]>();
    for (const r of records) if (r.type === 'mutant' && r.id) (byMutant.get(r.id) ?? byMutant.set(r.id, []).get(r.id))?.push(r);
    stats.testExecutions = records.filter((r) => r.type === 'mutant').length;
    stats.warmArmedMs = records.reduce((sum, r) => sum + (r.type === 'mutant' ? (r.ms ?? 0) : 0), 0);
    stats.canaryFiles = new Set(records.filter((r) => r.type === 'polluted' && r.file).map((r) => r.file ?? '')).size;

    const isolatedQueue: MutantResult[] = [];
    for (const m of toRun) {
      const all = byMutant.get(m.id) ?? [];
      const recs = all.filter((r) => !r.spec);
      // OXMUTATE_ISOLATE_ALL=1: no warm verdict is used; each covered mutant runs armed from process start, Vitest running its covering files normally. The reference a verdict is proven against.
      if ((freshNow.has(m.id) || env['OXMUTATE_ISOLATE_ALL']) && m.coveredBy.length > 0) {
        isolatedQueue.push(m);
        continue;
      }
      const killers = recs.filter((r) => r.status === 'Killed' || r.status === 'Timeout');
      if (m.specCoveredBy) m.spec = specVerdict(m, all.filter((r) => r.spec));
      if (m.coveredBy.length === 0 && !runaways.has(m.id) && !crashedIds.has(m.id)) {
        continue; // reached only by a spec oracle: no test covers it, and its status says so
      } else if (runaways.has(m.id)) {
        stats.isolatedByCause.stopped++;
        isolatedQueue.push(m); // a watchdog stop is confirmed before it is reported (6, below)
      } else if (crashedIds.has(m.id)) {
        // Its worker went down while it ran: its own doing, or a neighbour's (memory pressure). Alone in a fresh worker it settles which.
        stats.isolatedByCause.crashed++;
        aloneIds.add(m.id);
        isolatedQueue.push(m);
      } else if (killers.length) {
        m.status = killers.some((r) => r.status === 'Killed') ? 'Killed' : 'Timeout';
        if (m.status === 'Timeout' && killers.some((r) => r.deadlock)) m.statusReason = DEADLOCK_REASON;
        m.killedBy = [...new Set(killers.map((r) => r.test ?? ''))];
        m.testsCompleted = recs.length;
      } else if (!unfinished.has(m.id) && recs.length >= new Set(m.coveredBy).size) {
        m.status = 'Survived';
        m.testsCompleted = recs.length;
      } else {
        stats.isolatedByCause.unfinished++;
        isolatedQueue.push(m); // unfinished: a crash left work undone
      }
    }
    const staticMutants = mutants.filter((m) => m.static && m.status !== 'Ignored' && !m.reused);

    // ── 6. Isolated re-runs: the switch armed before import, Vitest run normally ──────────────
    const allTestFiles = [...new Set(dry.tests.map((t) => t.file))];
    // A static mutant needs the files that load it (plus any whose tests reach it); only a hit
    // with no file to attribute it to (a setup file outside collection) falls back to all files.
    const fileCost = new Map<string, number>();
    for (const t of dry.tests) fileCost.set(t.file, (fileCost.get(t.file) ?? 0) + t.ms);
    const byCost = (files: string[]): string[] => [...files].sort((a, b) => (fileCost.get(a) ?? 0) - (fileCost.get(b) ?? 0));
    // Test file -> source file -> how many of that source's mutants its tests reach. A static mutant
    // rarely has covering tests of its own, so its loaders were tried cheapest first, and the cheapest
    // seldom tests the module: on burgee/controlroom each tabs.ts static mutant ran 75 tests in two
    // files where Stryker needed 37 (2026-10-30). The file that exercises the module goes first.
    const affinity = new Map<string, Map<string, number>>();
    for (const mm of mutants) {
      for (const t of mm.coveredBy) {
        const f = testInfo.get(t)?.file;
        if (!f) continue;
        const bySource = affinity.get(f) ?? affinity.set(f, new Map()).get(f) as Map<string, number>;
        bySource.set(mm.file, (bySource.get(mm.file) ?? 0) + 1);
      }
    }
    const byAffinity = (source: string, files: string[]): string[] =>
      byCost(files).sort((a, b) => (affinity.get(b)?.get(source) ?? 0) - (affinity.get(a)?.get(source) ?? 0));
    const filesFor = (m: MutantResult): string[] => {
      const tests = m.coveredBy.map((t) => testInfo.get(t)?.file ?? '');
      if (!m.static) return byCost([...new Set(tests)]);
      const loaders = staticFiles.get(m.id);
      if (!loaders || m.id in dry.static) return byCost(allTestFiles);
      // Files whose tests reach the mutant first: they kill it. Ordering all loaders by cost alone
      // ran a file that only imports it first, and 288 of 349 isolated kills on burgee/paratext
      // came from a later file (2026-10-27).
      const covering = byCost([...new Set(tests)]);
      return [...covering, ...byAffinity(m.file, [...loaders].filter((f) => !covering.includes(f)))];
    };
    /**
     * `static.readers: 'report'`: the tests each static mutant's files hold today (every loader), and
     * the tests of only the files that read its value in the tracking dry run. A read with no test
     * file current (a module copying the value while it loaded) or an untracked value keeps every
     * loader, and so does every mutant when the tracking run failed a test the first run passed.
     */
    const readerFiles = new Map<string, Set<string>>();
    // Known only when the tracking run happened and every test in it passed.
    const trackingTests = tracking?.tests ?? [];
    const readsTracked = tracking !== undefined && !trackingTests.some((t) => t.state === 'fail');
    const trackedReads = tracking?.reads ?? { static: {}, perTest: {} };
    for (const [key, ids] of Object.entries(trackedReads.perTest)) {
      const file = key.startsWith(FILE_KEY) ? key.slice(FILE_KEY.length) : testInfo.get(key)?.file;
      if (!file) continue;
      for (const id of Object.keys(ids)) (readerFiles.get(id) ?? readerFiles.set(id, new Set()).get(id))?.add(file);
    }
    /** The loaders that read this static mutant's value, in `filesFor`'s order; undefined when that cannot be known. */
    const readersFor = (m: MutantResult): string[] | undefined =>
      readsTracked && trackedIds.has(m.id) && !(m.id in trackedReads.static) ? filesFor(m).filter((f) => readerFiles.get(m.id)?.has(f)) : undefined;
    /** `static.readers: 'on'`: a static mutant's files are its readers when they are known. */
    const staticFilesFor = (m: MutantResult): string[] => (options.staticReaders === 'on' ? readersFor(m) ?? filesFor(m) : filesFor(m));
    const readersOf = (items: MutantResult[]): { mutants: number; loaderTests: number; readerTests: number; fellBack: number } => {
      const testsIn = new Map<string, number>();
      for (const t of dry.tests) testsIn.set(t.file, (testsIn.get(t.file) ?? 0) + 1);
      const sum = (files: Iterable<string>): number => [...files].reduce((n, f) => n + (testsIn.get(f) ?? 0), 0);
      let loaderTests = 0;
      let readerTests = 0;
      let fellBack = 0;
      for (const m of items) {
        const loaders = filesFor(m);
        const readers = readersFor(m);
        loaderTests += sum(loaders);
        if (!readers) fellBack++;
        readerTests += sum(readers ?? loaders);
      }
      return { mutants: items.length, loaderTests, readerTests, fellBack };
    };
    /** How many tests a mutant's isolated run executes: its covering tests, or every test of its files when static. */
    const testsRun = (id: string): number => {
      const m = byId.get(id);
      const fs = m ? filesFor(m) : allTestFiles;
      const covering = new Set(m && !m.static ? m.coveredBy : []);
      return Math.max(1, dry.tests.filter((t) => fs.includes(t.file) && (covering.size === 0 || covering.has(t.id))).length);
    };
    const isolatedBudget = (id: string): number => {
      const m = byId.get(id);
      const fs = m ? filesFor(m) : allTestFiles;
      // A non-static mutant's isolated run executes only its covering tests (`tests` below), so they
      // are its budget; every test of its files made a hang wait 30-40 s on oxmutate's own suite,
      // where its covering tests take a fraction of that (2026-10-30). A static mutant runs them all.
      const covering = new Set(m && !m.static ? m.coveredBy : []);
      const ms = dry.tests.filter((t) => fs.includes(t.file) && (covering.size === 0 || covering.has(t.id))).reduce((sum, t) => sum + t.ms, 0);
      return Math.min(MAX_TEST_MS * testsRun(id), 1500 + options.timeoutMS + options.timeoutFactor * ms * 2);
    };
    /** `slack` times a mutant's isolated budget, still within MAX_TEST_MS per test it runs. */
    const isolatedCapped = (id: string, slack: number): number => Math.min(slack * isolatedBudget(id), MAX_TEST_MS * testsRun(id));
    // A non-static mutant runs only its covering tests, armed across all of them in file order:
    // Stryker's semantics, so cross-test effects still show (a no-op reset() lets state pile up
    // for the next covering test). A static mutant runs every test of its files, because an
    // import-time change reaches tests that never execute the mutated line.
    /**
     * Mutants decided in live workers, one unit per (test file, batch of its mutants), on a pool that
     * inlines dependencies: static mutants (5b), and with `confirm` survivors (6b), each running only
     * its covering tests in the file, never grouped, and handing back anything a fresh worker would
     * have to read twice (a timeout, a kill only by a test's own timeout). Returns the verdicts it
     * reached and the mutants it could not decide.
     */
    const decideLive = async (items: MutantResult[], filesOfMutant: (m: MutantResult) => string[], confirm = false): Promise<{ verdicts: Map<string, Verdict>; undecided: MutantResult[] }> => {
      const verdicts = new Map<string, Verdict>();
      if (items.length === 0) return { verdicts, undecided: [] };
      const STATIC_BATCH = 25;
      const liveStart = performance.now();
      pool.stats.peak = 0;
      /** One unit: these mutants in this test file. */
      const unitOf = (file: string, mine: string[], grouped: boolean): Unit => {
        // A confirmation runs the bodies of the mutant's covering tests in this file, as its isolated run would.
        const tests = (id: string): string[] => (byId.get(id)?.coveredBy ?? []).filter((t) => testInfo.get(t)?.file === file);
        return {
          mode: 'static', files: [file], results: fileFor('static', 'jsonl'), progress: fileFor('static', 'progress'), staticIds: mine,
          ...(confirm && { staticTests: Object.fromEntries(mine.map((id) => [id, tests(id)])) }),
          ...(grouped && !confirm && options.staticGroup > 1 ? { staticGroups: disjointGroups(mine.map((id) => byId.get(id) as MutantResult), options.staticGroup) } : {}),
          hitLimits: Object.fromEntries(mine.map((id) => [id, hitLimitOf(id)])),
        };
      };
      /** Units per test file, for the files each mutant gets this round: at most STATIC_BATCH mutants each, and for a confirmation enough of them to keep every worker busy. */
      const unitsFor = (filesOf: (m: MutantResult) => string[], grouped = false): Unit[] => {
        const byFile = new Map<string, string[]>();
        for (const m of items) for (const f of filesOf(m)) (byFile.get(f) ?? byFile.set(f, []).get(f))?.push(m.id);
        return [...byFile].flatMap(([file, ids]) => {
          // A confirmation is a whole re-collection of a file per mutant, so it is the work worth spreading
          // (pathe's 103 confirmations were 5 units of 25 for 8 workers).
          const batch = confirm ? Math.max(1, Math.min(STATIC_BATCH, Math.ceil(ids.length / Math.max(1, Math.ceil(options.concurrency / byFile.size))))) : STATIC_BATCH;
          return Array.from({ length: Math.ceil(ids.length / batch) }, (_, i) => unitOf(file, ids.slice(i * batch, (i + 1) * batch), grouped));
        });
      };
      const killed = new Map<string, { killedBy: string[]; ran: number }>();
      /** Decided by the hit-count limit: a runaway, Timeout like a warm one. */
      const timedOut = new Set<string>();
      const passed = new Map<string, Set<string>>(); // mutant -> files that ran it clean
      const back = new Set<string>();
      const ran = new Map<string, number>();
      const staticPool = pool;
      const afterStatic = (unit: Unit, outcome: UnitOutcome): Unit[] => {
        const file = unit.files[0] ?? '';
        const decided = new Set<string>();
        const mine = confirm ? ((stats.liveConfirmByFile ??= {})[file] ??= { mutants: 0, units: 0, ms: 0, recollections: 0 }) : undefined;
        if (mine) {
          mine.mutants += unit.staticIds?.length ?? 0;
          mine.units++;
          mine.ms += outcome.ms ?? 0;
        }
        for (const r of readRecords(unit.results)) {
          if (r.type === 'recollection' && mine) mine.recollections++;
          if (r.type === 'recollection') stats.staticRecollections++;
          if (r.type === 'static-group') {
            stats.staticGroupRuns++;
            if (r.passed !== true) stats.staticGroupSplits++;
          }
          if (r.type === 'static-audit') {
            stats.staticAuditSampled++;
            if (r.disagreed === true) stats.staticAuditDisagreed++;
          }
          if (r.type === 'static-fallback') {
            const why = `${r.reason ?? 'unknown'}${r.keys?.length ? `: ${r.keys.join(', ')}` : ''}`.slice(0, FALLBACK_WHY_CHARS);
            const counts = (stats.staticFallbacks ??= {});
            counts[why] = (counts[why] ?? 0) + (r.ids?.length ?? 0);
            for (const id of r.ids ?? []) back.add(id);
          }
          if (r.type !== 'isolated' || !r.id) continue;
          decided.add(r.id);
          // A confirmation the isolated path would run again (a timeout, a kill only by a test's own
          // timeout) is run there, so the RERUN_SLACK recheck below decides it as before.
          if (confirm && (r.timeout || r.slow)) {
            back.add(r.id);
            continue;
          }
          ran.set(r.id, (ran.get(r.id) ?? 0) + (r.ran ?? 0));
          if (r.timeout) timedOut.add(r.id);
          if (r.killed || r.timeout) killed.set(r.id, { killedBy: [...(killed.get(r.id)?.killedBy ?? []), ...(r.failed ?? [])], ran: 0 });
          else (passed.get(r.id) ?? passed.set(r.id, new Set()).get(r.id))?.add(file);
        }
        // A stop or a crash leaves the rest of the batch undecided: the fresh-worker path decides it.
        if (outcome.killedFor || outcome.crashed) for (const id of unit.staticIds ?? []) if (!decided.has(id)) back.add(id);
        return [];
      };
      // `static.budgetMs`: no unit starts once it is spent. Units already running finish, so the
      // phase can end one unit's time past it.
      const deadline = options.staticBudgetMs === undefined || confirm ? Infinity : performance.now() + options.staticBudgetMs;
      const spent = (): boolean => performance.now() >= deadline;
      const keepUndecided = (unit: Unit): boolean => {
        if (spent()) return false;
        unit.staticIds = (unit.staticIds ?? []).filter((id) => !killed.has(id) && !back.has(id));
        if (unit.staticGroups) unit.staticGroups = unit.staticGroups.map((g) => g.filter((id) => !killed.has(id) && !back.has(id))).filter((g) => g.length > 0);
        return unit.staticIds.length > 0;
      };
      // Two rounds: each mutant first in the file most likely to kill it (filesFor puts the files whose
      // tests reach it first, cheapest first), then its other files only if it survived. In one round
      // every loading file ran a mutant at once, and a kill in one did not spare the others: 41 tests a
      // static kill on burgee/controlroom against Stryker's 33.6 (2026-10-30).
      const open = (m: MutantResult): boolean => !killed.has(m.id) && !back.has(m.id);
      const rounds = [(m: MutantResult): string[] => filesOfMutant(m).slice(0, 1), (m: MutantResult): string[] => (open(m) ? filesOfMutant(m).slice(1) : [])];
      // the mutant's run and the unarmed canary after it
      // The second round is where a group pays: a survivor of its likeliest file runs in every other
      // file that loads it, and most of those runs pass (10 static mutants on one line of
      // compat-oracle's hosts.ts cost 389 s that way, sc8-profile.md §6). The first round stays one
      // mutant at a time: that is where the kills are, and a kill splits a group.
      for (const [i, round] of rounds.entries()) await staticPool.drain(unitsFor(round, i > 0), (_, id) => isolatedCapped(id, 2), afterStatic, { prepare: keepUndecided });
      if (confirm) (stats.isolatedStages ??= []).push({ stage: 'live-confirm', mutants: items.length, ms: performance.now() - liveStart, peak: pool.stats.peak });
      const undecided: MutantResult[] = [];
      for (const m of items) {
        const k = killed.get(m.id);
        if (k) {
          verdicts.set(m.id, { status: timedOut.has(m.id) && !k.killedBy.length ? 'Timeout' : 'Killed', killedBy: [...new Set(k.killedBy)], testsCompleted: ran.get(m.id) ?? 0 });
        } else if (!back.has(m.id) && filesOfMutant(m).every((f) => passed.get(m.id)?.has(f))) {
          verdicts.set(m.id, { status: 'Survived', testsCompleted: ran.get(m.id) ?? 0 });
        } else if (spent()) {
          // Out of time: not decided, so not scored. It does not go to a fresh worker either, which
          // would spend the time the budget was set to save.
          m.status = 'Ignored';
          m.statusReason = STATIC_BUDGET_REASON;
        } else undecided.push(m);
      }
      return { verdicts, undecided };
    };
    /** Static mutants decided live (5b): their verdicts set in place; returns the ones it could not decide. */
    const decideStaticLive = async (items: MutantResult[], filesOfMutant: (m: MutantResult) => string[] = staticFilesFor): Promise<MutantResult[]> => {
      const { verdicts, undecided } = await decideLive(items, filesOfMutant);
      for (const m of items) {
        const v = verdicts.get(m.id);
        if (!v) continue;
        m.status = v.status;
        if (v.killedBy) m.killedBy = v.killedBy;
        m.testsCompleted = v.testsCompleted;
      }
      return undecided;
    };
    const runIsolated = async (items: MutantResult[], stage: IsolatedStage, slack: number | ((id: string) => number) = 1, { chase, alone = new Set<string>() }: { chase?: Chase; alone?: ReadonlySet<string> } = {}): Promise<Map<string, Verdict>> => {
      const verdicts = new Map<string, Verdict>();
      if (items.length === 0) return verdicts;
      const t0 = performance.now();
      pool.stats.peak = 0;
      const mk = (batch: MutantResult[]): Unit => ({ mode: 'isolated', files: [], results: fileFor('iso', 'jsonl'), progress: fileFor('iso', 'progress'), batch: batch.map((m) => ({ id: m.id, files: filesFor(m), tests: m.static ? undefined : m.coveredBy, hitLimit: hitLimitOf(m.id), testMs: m.static ? undefined : Object.fromEntries(m.coveredBy.map((t) => [t, testInfo.get(t)?.ms ?? 0])) })) });
      // Packed by estimated cost, heaviest first into the lightest bin, and the heaviest bins run
      // first. Equal mutant counts left one unit at 8.4 s while the others finished in under 3 s on
      // burgee/controlroom (2026-10-30): a mutant's cost is its files' dry-run time, not one.
      const cost = (m: MutantResult): number => isolatedBudget(m.id);
      // A mutant in `alone` is a unit of its own: no sibling to be blamed for, or to blame it.
      const packed = items.filter((m) => !alone.has(m.id));
      const bins = Array.from({ length: Math.min(packed.length, options.concurrency * 2) }, () => ({ load: 0, batch: [] as MutantResult[] }));
      for (const m of [...packed].sort((x, y) => cost(y) - cost(x))) {
        const bin = bins.reduce((lightest, b) => (b.load < lightest.load ? b : lightest));
        bin.load += cost(m);
        bin.batch.push(m);
      }
      const units = [...items.filter((m) => alone.has(m.id)).map((m) => mk([m])), ...bins.sort((x, y) => y.load - x.load).map((b) => mk(b.batch))];
      stats.isolatedRuns += items.length;
      // A mutant `chase.when` picks gets its 3x run (`chase.into`) as a unit of its own the moment its
      // verdict is in, in the pool beside the rest, not after the last of them: the tail was 2 to 5
      // mutants on a pool of 8 (pathe: 36 to 38 s a stage). Its verdict is the 3x run's, as before.
      const slackOf = (id: string): number => (typeof slack === 'number' ? slack : slack(id));
      const chasing = new Set<string>();
      const chasedIds = new Set<string>();
      let chaseFrom = 0;
      /** The limit a run is held to now: a mark that names a test holds it to that test's own limit, as a warm run is. */
      const limitNow = (unit: Unit, id: string, testMs: number | undefined): number => {
        const slackNow = chasing.has(unit.results) ? RERUN_SLACK : slackOf(id);
        return testMs === undefined ? isolatedCapped(id, slackNow) : Math.min(slackNow * warmBudget(id, testMs), MAX_TEST_MS * slackNow);
      };
      await pool.drain(
        units,
        // A mark that names a test holds the run to that test's own limit, as a warm run is: a hang in a 1 ms test is
        // stopped in a fraction of the budget of the slowest test that covers the mutant; a mark without one, to the whole.
        (unit, id, testMs) => limitNow(unit, id, testMs),
        (unit, outcome) => {
          const chased = chasing.has(unit.results);
          const into = chased && chase ? chase.into : verdicts;
          // Vitest reports per test file: a mutant is killed if any of its files failed.
          const recs = readRecords(unit.results);
          if (stage === 'first') {
            const mine = (stats.freshFirst ??= { mutants: 0, unitMs: 0, runMs: 0 });
            mine.unitMs += outcome.ms ?? 0;
            for (const rec of recs) {
              if (rec.type !== 'isolated') continue;
              mine.mutants++;
              mine.runMs += rec.ms ?? 0;
              // A mutant that runs in one file tells what that file costs fresh; one that runs in several is not split.
              const only = rec.id ? filesFor(byId.get(rec.id) as MutantResult) : [];
              if (only.length === 1) {
                const f = ((stats.freshByFile ??= {})[only[0] as string] ??= { runs: 0, ms: 0 });
                f.runs++;
                f.ms += rec.ms ?? 0;
              }
            }
          }
          for (const rec of recs) {
            if (rec.type !== 'isolated' || !rec.id) continue;
            const prev = into.get(rec.id);
            const testsCompleted = (prev?.testsCompleted ?? 0) + (rec.ran ?? 0);
            if (rec.timeout) into.set(rec.id, { status: 'Timeout', testsCompleted, ...(rec.deadlock && { idle: true, deadlock: true }) });
            else if (rec.killed) into.set(rec.id, { status: 'Killed', killedBy: [...(prev?.killedBy ?? []), ...(rec.failed ?? [])], testsCompleted, slow: rec.slow === true && (prev?.status !== 'Killed' || prev.slow === true) });
            else into.set(rec.id, { status: prev?.status ?? 'Survived', killedBy: prev?.killedBy, testsCompleted });
          }
          if (outcome.killedFor) into.set(outcome.killedFor, { status: 'Timeout', idle: outcome.stall === 'idle' });
          if (outcome.crashed && outcome.crashedFor) into.set(outcome.crashedFor, { status: 'RuntimeError', crashed: true, exit: outcome.exit });
          const follow: Unit[] = [];
          const done = new Set([...into.keys()]);
          const rest = outcome.killedFor || outcome.crashed ? (unit.batch ?? []).filter((b) => !done.has(b.id)).map((b) => byId.get(b.id) as MutantResult) : [];
          if (rest.length) {
            const next = mk(rest);
            if (chased) chasing.add(next.results);
            follow.push(next);
          }
          if (chase && !chased) {
            const left = new Set(rest.map((m) => m.id));
            for (const b of unit.batch ?? []) {
              const v = verdicts.get(b.id);
              if (left.has(b.id) || !v || !chase.when(b.id, v)) continue;
              const next = mk([byId.get(b.id) as MutantResult]);
              chasing.add(next.results);
              chasedIds.add(b.id);
              stats.isolatedRuns++;
              chaseFrom ||= performance.now();
              follow.push(next);
            }
          }
          return follow;
        },
        // A stop that finds its worker busy but under half a core (blocked in a call, or starved by a loaded machine) is
        // given 3x its limit in place, once, as a warm run is (`warmGrace`): killing it cost a server start and a re-run at
        // that same 3x. A loop burns its core and is stopped at the limit.
        { grace: (unit, id, testMs) => Math.min(RERUN_SLACK * limitNow(unit, id, testMs), MAX_TEST_MS * testsRun(id)) },
      );
      (stats.isolatedStages ??= []).push({ stage, mutants: items.length, ms: performance.now() - t0, peak: pool.stats.peak });
      if (chase && chasedIds.size > 0) {
        stats.isolatedStages.push({ stage: stage === 'first' ? 'rerun' : 'recheck', mutants: chasedIds.size, ms: performance.now() - chaseFrom, peak: pool.stats.peak, at: chaseFrom - t0 });
        for (const id of chasedIds) if (!chase.into.has(id)) chase.into.set(id, { status: 'RuntimeError' });
      }
      for (const m of items) if (!verdicts.has(m.id)) verdicts.set(m.id, { status: 'RuntimeError' });
      return verdicts;
    };
    // ── 5b. Static mutants in live workers (.sdlc/intents/oxmutate/staticwarm.qnt) ─────────────
    // A fresh worker per (static mutant, file) cost ~80 ms of start-up around tests that take a few
    // ms: 29 of 35 s on burgee/paratext (2026-10-30). A live worker re-evaluates the project's modules
    // per mutant instead; whatever it cannot vouch for comes back here for the fresh-worker path.
    // OXMUTATE_ISOLATE_STATIC=1 sends every static mutant down the fresh-worker path, as before.
    if (tracking) stats.staticReaders = { ...readersOf(staticMutants), dryRunMs: readersDryRunMs };
    const s0 = performance.now();
    // A static mutant whose loader files' tests cost enough that the live run is the dearer goes straight to a fresh worker.
    const staticCover = (m: MutantResult): number => {
      const fs = new Set(filesFor(m));
      return dry.tests.filter((t) => fs.has(t.file)).reduce((sum, t) => sum + t.ms, 0);
    };
    const staticNow = env['OXMUTATE_FRESH_FIRST'] === '0' ? [] : staticMutants.filter((m) => freshFirst || staticFreshIsCheaper(staticCover(m)));
    stats.staticFresh = staticNow.length;
    const staticLive = staticMutants.filter((m) => !staticNow.includes(m));
    const staticBack = env['OXMUTATE_ISOLATE_STATIC'] || freshFirst ? staticMutants : [...staticNow, ...(await decideStaticLive(staticLive))];
    // `static.readers: 'on'`: one survivor in twenty that ran in fewer files than load its module
    // runs again in all of them. One that fails there is Killed, and the run fails (cli.ts).
    if (options.staticReaders === 'on' && stats.staticReaders) {
      const sampled = staticMutants.filter((m) => m.status === 'Survived' && staticFilesFor(m).length < filesFor(m).length && auditedReader(m.id));
      for (const m of sampled) m.status = 'NoCoverage';
      await decideStaticLive(sampled, filesFor);
      stats.staticReaders.auditSampled = sampled.length;
      stats.staticReaders.auditDisagreed = sampled.filter((m) => m.status === 'Killed' || m.status === 'Timeout').length;
      for (const m of sampled) if (m.status === 'NoCoverage') m.status = 'Survived';
    }
    stats.staticMs = performance.now() - s0;
    stats.isolatedByCause.static = staticBack.length;
    isolatedQueue.push(...staticBack);
    progress.phase(`isolated runs (static mutants and stragglers: ${String(isolatedQueue.length)})`);
    const i0 = performance.now();
    // A mutant the warm run already stopped busy gets its 3x here at once: its re-run would be the third
    // look, and a stop at 1x only buys the 3x it is going to get. A loop with no switch in it (ufo's
    // punycode.ts `u`, 2026-11-20) cost a stop at 1x, 2.3 s, before the 3x that decided it, 6.9 s.
    // The verdict is the one the 3x run gives, as before; an idle warm stop still runs at 1x, where
    // an idle stop is final.
    const stoppedFirst = (id: string, v: Verdict | undefined): boolean => (v?.status === 'Timeout' && !v.idle && !busyStops.has(id)) || slowKill(v);
    const again = new Map<string, Verdict>();
    // A crash in a unit of several mutants is run again alone (crash.ts); a mutant already run alone has had it.
    const first = await runIsolated(isolatedQueue, 'first', (id) => (busyStops.has(id) ? RERUN_SLACK : 1), { chase: { when: (id, v) => stoppedFirst(id, v) || (crashedRun(v) && !aloneIds.has(id)), into: again }, alone: aloneIds });
    // A watchdog stop on a loaded machine is a slow test, not a runaway: 31 of them on one
    // burgee/paratext run while the load average sat at 40, all Survived for Stryker (2026-10-27).
    // Each stop gets one more run with 3x the budget; only one that is stopped again is a Timeout.
    // An idle stop is not re-run: its worker was waiting with its event loop turning and no CPU spent,
    // on something the mutant never lets happen, which no budget cures; it is a Timeout as Stryker
    // scores it. Re-run at 3x, 375 of them on caique's 10-31 run "finished" only because Vitest's 30 s
    // test timeout failed the test (D-20261101-idle-stall-is-timeout, stall.qnt).
    // A test that failed by its own timeout is the same reading from the other side: Vitest stopped
    // it, not the watchdog. On compat-oracle's `hosts.ts`, with the load average at 45 to 120, 8 of 15
    // static mutants were Killed this way by tests that clone repositories, and survive a quiet run
    // (sc8-profile.md §6, A-20261112-oxmutate-test-timeout-kill). One more run decides it.
    const stopped = isolatedQueue.filter((m) => stoppedFirst(m.id, first.get(m.id)));
    stats.isolatedByCause.rerun += stopped.length;
    for (const m of stopped) {
      const v = again.get(m.id);
      if (!v || v.status === 'RuntimeError') continue;
      if (slowKill(first.get(m.id))) {
        // Slow twice is a Timeout, as a second watchdog stop is; anything else is the second run's verdict.
        first.set(m.id, slowKill(v) ? { status: 'Timeout', slowTwice: true, testsCompleted: v.testsCompleted } : v);
        if (v.status === 'Survived') stats.timeoutsOverturned++;
      } else if (v.status !== 'Timeout') {
        first.set(m.id, v);
        stats.timeoutsOverturned++;
      }
    }
    // A crash in a unit of several mutants was run again alone (the chase above): that run's verdict is the mutant's.
    const crashedAgain = isolatedQueue.filter((m) => crashedRun(first.get(m.id)) && !aloneIds.has(m.id));
    stats.isolatedByCause.crashed += crashedAgain.length;
    for (const m of crashedAgain) first.set(m.id, afterLoneRun(first.get(m.id) as Verdict, again.get(m.id)));
    for (const m of isolatedQueue) {
      const v = first.get(m.id);
      if (v) {
        m.status = v.status;
        if (v.status === 'RuntimeError' && (v.crashed || aloneIds.has(m.id))) m.statusReason = crashReason(v.exit ?? crashedBy.get(m.id));
        m.killedBy = v.killedBy;
        m.testsCompleted = v.testsCompleted;
        if (v.status === 'Timeout') m.statusReason = timeoutReason(v);
      }
    }

    // ── 6b. Confirm survivors under whole-file semantics ──────────────────────────────────────
    // The warm runner arms a mutant for one test at a time, so a mutant whose effect only shows
    // across tests (a `reset()` in beforeEach made a no-op, so state piles up for the next test)
    // survives warm and is killed when armed for the whole file, the way Stryker runs it (burgee/
    // paratext plugin.ts, 2026-10-27). Survivors are what a person acts on, so each one is
    // re-run once with the mutant armed across its covering files before it is reported.
    // A survivor with one covering test is re-run too, for a different reason (below, confirm.qnt `MEMO`).
    // A confirmation runs in a fresh worker (the isolated path), and with OXMUTATE_LIVE_CONFIRM=1 in a
    // live one first (confirm.qnt `LIVE`): the mutant armed from the file's collection, the modules
    // re-evaluated under it, only its covering tests' bodies run, in file order, with every test's
    // hooks, file by file until one kills it: what its isolated run does. The guards are the static
    // path's (staticwarm.qnt); what they hand back, and every timeout or slow kill, runs isolated.
    // Live is the opt-in because it is not faster everywhere (2026-11-20, one build, alternating): ufo's
    // 100 confirmations took 1.2 s live against 3.9 s fresh, pathe's 122 took 57.7 s live against 21.7 s
    // fresh (0.47 s a mutant against 0.18; the run took 360.7 s against 280.5 s).
    // A mutant that ran fresh first was armed across each whole file already: that run is its confirmation.
    // A warm survivor is confirmed from cold modules whatever its covering tests. Its armed run came after
    // other runs in the same module instance, and a memo they filled (pathe's glob cache) hides a mutant in
    // the code that computed the value: it survives there and is killed on the cold modules of a fresh
    // worker, so its verdict depended on its place in its unit (src/_glob.ts:279:20, :316:43 flipped between
    // runs of 2.9.0 on it). Neither a hit count nor the dry run's coverage can tell which ones: a mutant
    // whose code was reached can be hidden through the value it returned. The old rule, only survivors with
    // two covering tests, is OXMUTATE_TRUST_WARM_SURVIVORS=1.
    const stale = new Set(env['OXMUTATE_TRUST_WARM_SURVIVORS'] ? [] : toRun.filter((m) => m.status === 'Survived' && new Set(m.coveredBy).size <= 1).map((m) => m.id));
    const survivors = toRun.filter((m) => m.status === 'Survived' && !freshNow.has(m.id) && (new Set(m.coveredBy).size > 1 || stale.has(m.id)));
    stats.staleSurvivors = survivors.filter((m) => stale.has(m.id)).length;
    const live = env['OXMUTATE_LIVE_CONFIRM'] ? await decideLive(survivors, filesFor, true) : { verdicts: new Map<string, Verdict>(), undecided: survivors };
    stats.confirmLive += live.verdicts.size;
    stats.isolatedByCause.confirm += live.undecided.length;
    const recheck = new Map<string, Verdict>();
    const confirmed = new Map([...live.verdicts, ...(await runIsolated(live.undecided, 'confirm', 1, { chase: { when: (_, v) => stoppedConfirm(v) || crashedRun(v), into: recheck } }))]);
    // A confirmation that took its worker down was run again alone; that run's verdict stands (crash.ts).
    for (const m of survivors) {
      const c = confirmed.get(m.id);
      if (!crashedRun(c)) continue;
      stats.isolatedByCause.crashed++;
      confirmed.set(m.id, afterLoneRun(c as Verdict, recheck.get(m.id)));
    }
    // A timeout here is a watchdog stop like any other, and a loaded machine makes them: two
    // closeout survivors were reported killed this way while a docs build shared the machine
    // (2026-10-27). The same rule as section 6: one more run at 3x the budget before believing it.
    const stoppedHere = survivors.filter((m) => stoppedConfirm(confirmed.get(m.id)));
    stats.isolatedByCause.rerun += stoppedHere.length;
    // The ones the confirmation chased in its own drain are done; a live verdict that needs one (not expected) runs now.
    for (const [id, v] of await runIsolated(stoppedHere.filter((m) => !recheck.has(m.id)), 'recheck', RERUN_SLACK)) recheck.set(id, v);
    for (const m of stoppedHere) {
      const v = recheck.get(m.id);
      if (v) confirmed.set(m.id, slowKill(confirmed.get(m.id)) && slowKill(v) ? { status: 'Timeout', slowTwice: true, testsCompleted: v.testsCompleted } : v);
    }
    for (const m of survivors) {
      const v = confirmed.get(m.id);
      // A confirmation that took the worker down is the mutant's own: a fresh worker gives that verdict (a memo hid it warm).
      if (v && v.status !== 'Survived' && (v.status !== 'RuntimeError' || v.crashed)) {
        m.status = v.status;
        m.killedBy = v.killedBy;
        const reason = stale.has(m.id) ? 'killed on cold modules: the warm run armed it after other runs in the same module instance, and a memo they filled hid it' : 'killed only when the mutant stays active across the whole test file (cross-test effect)';
        const timedOut = v.slowTwice ? timeoutReason(v) : reason;
        m.statusReason = v.status === 'RuntimeError' ? crashReason(v.exit) : timedOut;
        stats.survivorsOverturned++;
      }
    }

    // ── 6c. Survivors that do not type-check are CompileErrors (checker.ts) ────────────────────
    if (options.typeCheck) {
      progress.phase('type-checking survivors');
      // Every undetected mutant is one somebody would act on: survivors and the uncovered.
      const survived = mutants.filter((m) => m.status === 'Survived' || m.status === 'NoCoverage');
      const refused = await checkSurvivors({ root, tsconfig: options.tsconfigFile, command: options.typeChecker, concurrency: options.concurrency }, survived).catch((error: unknown) => {
        throw new InstrumentFault(error instanceof Error ? error.message : String(error));
      });
      for (const m of survived.filter((x) => refused.has(x.id))) {
        m.status = 'CompileError';
        m.statusReason = `does not type-check: ${refused.get(m.id) ?? ''}`;
        stats.compileErrors++;
      }
    }

    // ── 7. Flaky verdicts: re-run mutants whose covering tests are nondeterministic ───────────
    const flakyTests = await flakyCheck;
    stats.flakyTests = flakyTests.size;
    // A mutant a steady test killed is not re-run: its verdict did not come from the flaky test.
    const candidates = flakyCandidates(toRun, flakyTests, (t) => testInfo.get(t)?.file);
    const seen = new Map(candidates.map((m) => [m.id, new Set<string>([m.status === 'Timeout' ? 'Killed' : m.status])]));
    for (let n = 1; n <= options.flakyReruns && candidates.length; n++) {
      stats.isolatedByCause.flaky += candidates.length;
      const again = await runIsolated(candidates, 'flaky');
      for (const m of candidates) {
        const v = again.get(m.id);
        if (v) seen.get(m.id)?.add(v.status === 'Timeout' ? 'Killed' : v.status);
      }
    }
    for (const m of candidates) {
      const verdicts = seen.get(m.id) ?? new Set();
      if (verdicts.size > 1) {
        m.flaky = true;
        m.statusReason = `verdict changed across ${String(options.flakyReruns + 1)} runs (${[...verdicts].join(', ')}); covering tests are nondeterministic`;
        stats.flakyMutants++;
      }
    }
    stats.isolatedMs = performance.now() - i0;
    stats.watchdogKills = pool.stats.killed;
    stats.watchdogGraced = pool.stats.graced;
    stats.heldByLoadMs = governor.heldMs;
    stats.idleStalls = pool.stats.idle;
    for (const [id, paths] of writers) {
      const m = byId.get(id);
      if (m) m.wrote = paths;
    }
    stats.deadlocks = mutants.filter((m) => m.statusReason === DEADLOCK_REASON).length;
    stats.crashes = pool.stats.crashed;

    // ── 8. Score, cache, result ───────────────────────────────────────────────────────────────
    if (options.incremental) {
      mkdirSync(path.dirname(options.incrementalFile), { recursive: true });
      // A cache that disagrees with a fresh run about whether a mutant was detected is not trusted
      // again: only this run's own verdicts are kept, and the next run decides the rest afresh.
      stats.auditSampled = audited.size;
      stats.auditDisagreed = [...audited].filter(([id, was]) => detected(byId.get(id)?.status) !== detected(was)).length;
      if (stats.auditDisagreed > 0) stderr.write(`oxmutate: ${String(stats.auditDisagreed)} of ${String(audited.size)} audited cached verdicts disagree with a fresh run; the incremental cache is rebuilt from this run\n`);
      const next: Record<string, Cached> = stats.auditDisagreed > 0 ? {} : { ...cache };
      for (const m of mutants) {
        if (['Killed', 'Survived', 'Timeout'].includes(m.status) && !m.flaky) next[m.id] = { fp: fingerprint(m), status: m.status, killedBy: m.killedBy, testsCompleted: m.testsCompleted };
      }
      writeFileSync(options.incrementalFile, JSON.stringify({ version: 1, mutants: next, dry: entriesOf(dry, dryKeyOf, flakyTests, tracking?.reads.perTest) }));
    }
    const spec = options.specOracles.map((oracle) => {
      const dir = traceDirs[oracle.name] ?? '';
      const traces = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.itf.json')).length : 0;
      const ms = records.filter((r) => r.type === 'mutant' && r.spec && specOf.get(r.test ?? '') === oracle.name).map((r) => r.ms ?? 0);
      const located = mutants.map((m) => ({ ...m, line: m.start.line }));
      return summarizeSpec({ oracle, modelledFiles: new Set(matchFiles(root, oracle.files)), traces, mutants: located, testName: (t) => testInfo.get(t)?.name ?? t, specMs: ms });
    });
    stats.serversSpawned = pools.reduce((s, p) => s + p.stats.spawned, 0);
    stats.serversReleased = pools.reduce((s, p) => s + p.stats.released, 0);
    stats.serversRecycled = pools.reduce((s, p) => s + p.stats.recycled, 0);
    stats.workerRssPeak = pools.reduce((s, p) => Math.max(s, p.stats.rssPeak), 0);
    stats.wallMs = performance.now() - wall0;
    return {
      root,
      options,
      sources,
      mutants,
      tests: dry.tests.map(({ id, file, name, ms }) => ({ id, file, name, ms })),
      stats,
      spec: spec.length ? spec : undefined,
      score: scoreOf(mutants),
    };
  } finally {
    progress.stop();
    for (const p of pools) p.close();
    if (env['OXMUTATE_KEEP']) stderr.write(`oxmutate: work directory kept at ${work}\n`);
    else stderr.write(removeWorkDir(work) ?? '');
  }
}
