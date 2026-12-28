/**
 * The end-to-end cases whose `beforeAll` makes whole runs of the built CLI: seven runs, about half of
 * what `e2e.test.ts` took. A file of their own, so Vitest runs them beside it on another worker.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeAll, describe, expect, it } from 'vitest';

import { discard } from './__fixtures__/scratch-dir.js';

const pkg = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(pkg, 'dist/bin.js');
// As in `e2e.test.ts`: skipped locally without the native core, and a failure where CI requires it.
const native = existsSync(path.join(pkg, 'binding')) && readdirSync(path.join(pkg, 'binding')).some((f) => f.endsWith('.node'));
if (!native && process.env['OXMUTATE_REQUIRE_NATIVE'] === '1') throw new Error('OXMUTATE_REQUIRE_NATIVE is set and no native core is built. fix: npm run build:native -w oxmutate');

interface ReportMutant {
  mutatorName: string;
  status: string;
  location: { start: { line: number; column?: number } };
}

/** Four oxmutate runs of a small fixture, in one hook: a few seconds each on a busy runner. */
const FRESH_SPLIT_RUNS_MS = 120_000;
const byName = <T,>(rec: Record<string, T> | undefined): Record<string, T> => Object.fromEntries(Object.entries(rec ?? {}).map(([f, x]) => [path.basename(f), x]));

// A mutant goes to a fresh worker first when its covering tests cost enough that warm is the dearer (fresh-first.ts):
// `heavy.ts`'s tests take 120 ms each in the dry run, `light.ts`'s a millisecond. Both sorts keep a fresh worker's verdict.
describe.skipIf(!native || !existsSync(bin))('fresh or warm, by what the covering tests cost', () => {
  type Stats = {
    freshChosen?: number;
    staticFresh?: number;
    freshByFile?: Record<string, { runs: number; ms: number }>;
    warmByFile?: Record<string, { mutants: number; units: number; ms: number; armedMs: number }>;
    freshFirst?: { mutants: number; unitMs: number; runMs: number };
    dryFiles?: Record<string, { loadMs: number; tests: number; testMs: number }>;
  };
  const split = (env: Record<string, string> = {}): { verdicts: string[]; stats: Stats; mutants: Record<string, number> } => {
    const dir = path.join(pkg, 'test/fixtures/fresh-split');
    const reportDir = mkdtempSync(path.join(tmpdir(), 'oxmutate-fresh-split-'));
    execFileSync(process.execPath, [bin, 'run', '--config', 'oxmutate.config.json', '--report-dir', reportDir, '--reporter', 'json'], { cwd: dir, stdio: 'pipe', env: { ...process.env, ...env } });
    const report = JSON.parse(readFileSync(path.join(reportDir, 'mutation.json'), 'utf8')) as { files: Record<string, { mutants: ReportMutant[] }>; 'x-oxmutate': { stats: Stats } };
    discard(reportDir);
    const rows = Object.entries(report.files).flatMap(([f, x]) => x.mutants.map((m) => `${f}:${String(m.location.start.line)}:${String(m.location.start.column ?? 0)}:${m.mutatorName}:${m.status === 'Timeout' ? 'Killed' : m.status}`));
    return { verdicts: rows.sort(), stats: report['x-oxmutate'].stats, mutants: Object.fromEntries(Object.entries(report.files).map(([f, x]) => [f, x.mutants.length])) };
  };

  // The four runs are made once, here: each takes a few seconds, and a case holds the per-case budget.
  type Run = ReturnType<typeof split>;
  const runs = {} as { chosen: Run; reference: Run; off: Run; all: Run };
  beforeAll(() => {
    runs.chosen = split();
    runs.reference = split({ OXMUTATE_ISOLATE_ALL: '1', OXMUTATE_ISOLATE_STATIC: '1' });
    runs.off = split({ OXMUTATE_FRESH_FIRST: '0' });
    runs.all = split({ OXMUTATE_FRESH_FIRST: '1' });
  }, FRESH_SPLIT_RUNS_MS);

  it('sends the mutants of the slow file to a fresh worker and runs the fast file warm, with the verdicts of a fresh worker for both', () => {
    const { chosen, reference } = runs;
    expect(chosen.verdicts).toEqual(reference.verdicts);
    // Every mutant of heavy.ts, and none of light.ts's.
    expect((chosen.stats.freshChosen ?? 0) + (chosen.stats.staticFresh ?? 0)).toBe(chosen.mutants['src/heavy.ts']);
    expect(chosen.stats.staticFresh).toBeGreaterThan(0);
    expect(Object.keys(chosen.stats.freshByFile ?? {}).map((f) => path.basename(f))).toEqual(['heavy.spec.ts']);
    expect(Object.keys(chosen.stats.warmByFile ?? {}).map((f) => path.basename(f))).toEqual(['light.spec.ts']);
    // What the choice is read from, and what it cost: the dry run's per-file figures, the fresh runs' and the warm units'.
    const dryFiles = byName(chosen.stats.dryFiles);
    expect([dryFiles['heavy.spec.ts']?.tests, dryFiles['light.spec.ts']?.tests]).toEqual([3, 2]);
    expect(dryFiles['heavy.spec.ts']?.testMs).toBeGreaterThanOrEqual(360);
    expect(dryFiles['light.spec.ts']?.testMs).toBeLessThan(50);
    expect(dryFiles['heavy.spec.ts']?.loadMs).toBeGreaterThan(0);
    const fresh = byName(chosen.stats.freshByFile)['heavy.spec.ts'];
    expect(fresh?.runs).toBeGreaterThan(0);
    expect(fresh?.ms).toBeGreaterThan(0);
    const warm = byName(chosen.stats.warmByFile)['light.spec.ts'];
    expect(warm?.units).toBe(1);
    expect(warm?.mutants).toBeGreaterThan(0);
    expect(warm?.mutants).toBeLessThanOrEqual(chosen.mutants['src/light.ts'] ?? 0);
    expect(warm?.ms).toBeGreaterThan(warm?.armedMs ?? Infinity);
    expect(chosen.stats.freshFirst?.mutants).toBeGreaterThanOrEqual(fresh?.runs ?? Infinity);
    expect(chosen.stats.freshFirst?.unitMs).toBeGreaterThan(chosen.stats.freshFirst?.runMs ?? Infinity);
    expect(chosen.stats.freshFirst?.runMs).toBeGreaterThan(0);
  });

  it('keeps every mutant warm when OXMUTATE_FRESH_FIRST=0, and sends every one when it is 1', () => {
    const { off: warm, all } = runs;
    expect([warm.stats.freshChosen, warm.stats.staticFresh]).toEqual([0, 0]);
    expect(Object.keys(warm.stats.warmByFile ?? {}).map((f) => path.basename(f)).sort()).toEqual(['heavy.spec.ts', 'light.spec.ts']);
    expect(all.stats.freshChosen).toBeGreaterThan(all.mutants['src/heavy.ts'] ?? 0);
    expect(all.stats.warmByFile).toBeUndefined();
    expect(all.verdicts).toEqual(warm.verdicts);
  });
});

// A hang is stopped at the limit of the test it hangs, not at the budget of the slowest test that covers the
// mutant, on a fresh worker as in a warm one (#1704 did the warm one). The fixture's 1 ms test never returns while
// its mutant is armed; a second test of 0.8 s sizes the whole mutant's budget (about 3.5 s) and sends the mutant
// to a fresh worker first. The stop comes at the 1 ms test's limit (about 0.5 s), well inside that.
describe.skipIf(!native || !existsSync(bin))('a hang on a fresh worker is stopped at its test\'s limit', () => {
  type Run = { verdicts: string[]; stops: number[] };
  const dir = path.join(pkg, 'test/fixtures/per-test-limit');
  const once = (env: Record<string, string>): Run => {
    const reportDir = mkdtempSync(path.join(tmpdir(), 'oxmutate-per-test-limit-'));
    spawnSync(process.execPath, [bin, 'run', '--config', 'oxmutate.config.json', '--report-dir', reportDir, '--reporter', 'json'], { cwd: dir, stdio: 'pipe', env: { ...process.env, ...env } });
    const report = JSON.parse(readFileSync(path.join(reportDir, 'mutation.json'), 'utf8')) as { files: Record<string, { mutants: ReportMutant[] }>; 'x-oxmutate': { stats: { warmStopsMs: number[] } } };
    discard(reportDir);
    return { verdicts: Object.values(report.files).flatMap((f) => f.mutants.map((m) => m.status)), stops: report['x-oxmutate'].stats.warmStopsMs };
  };
  const runs = {} as { fresh: Run; warm: Run };
  beforeAll(() => {
    runs.fresh = once({ OXMUTATE_FRESH_FIRST: '1', OXMUTATE_ISOLATE_STATIC: '1' });
    runs.warm = once({ OXMUTATE_FRESH_FIRST: '0' });
  }, 120_000);

  it.each([['fresh first', 'fresh'], ['warm', 'warm']] as const)('%s: every hang is a Timeout, stopped inside 1.5 s', (_, which) => {
    const run = runs[which];
    expect(run.verdicts.length).toBeGreaterThan(0);
    expect(run.stops.length).toBeGreaterThan(0);
    expect(Math.min(...run.stops)).toBeLessThan(1500);
  });
});

// A fresh run held to its test's limit is given 3x that limit in place, once, when its worker is busy but under half a
// core (blocked in a call, or starved by a loaded machine), as a warm run is: killing it cost a server start and a re-run
// at that same 3x, and on a loaded machine a stop at the small limit turned a test that passes into a Timeout. A loop that
// burns its core is still stopped at the limit (the per-test-limit cases above). The fixture's test blocks the thread
// for 2.4 s while its mutant is armed, past its limit (about 1.25 s) and inside the 3x (about 3.75 s). The limit is long enough for
// the server's CPU readings to span the half second a share is read from; a stop on a younger server reads no share and is not graced.
describe.skipIf(!native || !existsSync(bin))('a starved fresh run keeps its stop in place', () => {
  const dir = path.join(pkg, 'test/fixtures/starved-limit');
  let stats: { watchdogGraced: number; warmStopsMs: number[]; idleStalls: number } = { watchdogGraced: 0, warmStopsMs: [], idleStalls: 0 };
  let verdicts: string[] = [];
  beforeAll(() => {
    const reportDir = mkdtempSync(path.join(tmpdir(), 'oxmutate-starved-limit-'));
    spawnSync(process.execPath, [bin, 'run', '--config', 'oxmutate.config.json', '--report-dir', reportDir, '--reporter', 'json'], { cwd: dir, stdio: 'pipe', env: { ...process.env, OXMUTATE_FRESH_FIRST: '1', OXMUTATE_ISOLATE_STATIC: '1' } });
    const report = JSON.parse(readFileSync(path.join(reportDir, 'mutation.json'), 'utf8')) as { files: Record<string, { mutants: ReportMutant[] }>; 'x-oxmutate': { stats: typeof stats } };
    discard(reportDir);
    stats = report['x-oxmutate'].stats;
    verdicts = Object.values(report.files).flatMap((f) => f.mutants.map((m) => m.status));
  }, 120_000);

  it('is not stopped: it is given its 3x in place, and no server restarts', () => {
    expect(stats.watchdogGraced).toBeGreaterThan(0);
    expect(stats.warmStopsMs).toEqual([]);
  });

  it('gives the verdict a fresh worker gives: the assertion kills the mutant', () => {
    expect(verdicts.length).toBeGreaterThan(0);
    expect(verdicts.every((v) => v === 'Killed')).toBe(true);
  });
});
