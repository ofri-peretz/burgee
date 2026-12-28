/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * mutation.ts — mutation testing over the family, in the two shapes `.sdlc/intents/mutation-tested/`
 * asks for. Run by oxmutate, the family's own mutation tester on the oxc engine; Stryker stays one
 * flag away (`--engine stryker`), and both write the same report, read by `summarise` below.
 *
 * A surviving mutant is a test suite that passes on broken code: rule 4 of the working model
 * ("a fix is not done until a check would have caught it") stated per line instead of per fix.
 *
 *   npx tsx scripts/mutation.ts changed --event pull_request --base origin/main [--concurrency 4] [--summary <file>]
 *       The PR lane (R1–R4). Mutates only the lines the pull request added or changed, in the
 *       packages `scripts/affected.mts` names, and fails when one of those mutants is not
 *       detected — unless its line carries `// Stryker disable next-line <mutator>: <reason>`.
 *
 *   npx tsx scripts/mutation.ts full --package roundel [--concurrency 2] [--out <file>] [--engine oxmutate]
 *       One package, every mutation source, for the weekly ratchet (R5). Prints the score and
 *       writes a result file. `--engine oxmutate` (or MUTATION_ENGINE=oxmutate) runs the
 *       family's own mutation tester on the same mutate list, wrapper and budgets; it writes
 *       Stryker's report schema, so `summarise` and `record` read it unchanged.
 *
 *   npx tsx scripts/mutation.ts full --package burgee --shard 2/4 --out <file>
 *       The same, on every 4th source file from the 2nd, for a package too slow for one sitting.
 *       `record` sums a complete set of shards at one commit into one observation.
 *
 *   npx tsx scripts/mutation.ts record --results <dir> [--date YYYY-MM-DD]
 *       Folds result files into `.sdlc/bands/mutation-ratchets.json`: appends the observation,
 *       raises a floor the run beat, sets a first floor for a package measured for the first
 *       time, and exits 2 when a measured package fell below its floor (R6).
 *
 * What is mutated is what coverage measures: `src/**\/*.ts`, minus tests, `__fixtures__` and
 * `TESTED_IN_ANOTHER_PROCESS` (graded by an incumbent's suite in a child process, which no
 * in-process mutant can reach). One list, imported, so the two denominators cannot drift.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import url from 'node:url';

import { TESTED_IN_ANOTHER_PROCESS } from '../vitest-coverage.config.js';

import { affected } from './affected.mjs';

const SCRIPT_DIR = path.dirname(url.fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
export const RATCHETS_FILE = '.sdlc/bands/mutation-ratchets.json';
const STRYKER_BIN = path.join(REPO_ROOT, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
const OXMUTATE_BIN = path.join(REPO_ROOT, 'packages', 'oxmutate', 'dist', 'bin.js');
export type Engine = 'stryker' | 'oxmutate';
const SETUP_FILE = path.join(SCRIPT_DIR, 'mutation-vitest-setup.ts');
/** Where a run writes its vitest config, inside the package so vite bundles the package's own (gitignored). */
const WRAPPER_DIR = '.mutation';

/**
 * The PR lane's budget (R3). It runs in the pre-push hook only (D-20261101-no-mutation-in-gha), so
 * the 11 minutes that fit a 15-minute GitHub job no longer bind it (D-20261104-local-mutation-lane):
 * an oxmutate change of ~280 lines could not be measured in them on the owner's machine. A run that
 * needs more than this is still a pull request too large to mutate in the lane, and it fails saying
 * so — it does not pass unmeasured.
 */
export const PR_BUDGET = {
  wallClockMinutes: 45,
  /** Added to a mutant's measured test time before Stryker calls it a timeout (an infinite loop). */
  timeoutMS: 10_000,
  dryRunTimeoutMinutes: 4,
} as const;

/**
 * Suites that cannot pass against instrumented source, or cannot reach it, by package, each with
 * why. The first kind measure the source text itself (bytes, a bundle), and Stryker's instrumented
 * copy is larger by construction. The second kind (`shape.test.ts` where it packs the package)
 * install the `npm pack` tarball and run its `dist/` in a child process, so no mutant in `src/` can
 * ever fail them: they only cost the dry run, every mutation run's floor (controlroom's R11 alone
 * is 2.4 s of an 8 s suite, 2026-10-31). Skipped by the mutation run only: `npm test` and coverage
 * still run them.
 * Found empirically, by the dry run failing; `mutation-lock.test.ts` checks each file exists.
 */
const PACKED_ONLY = 'installs the npm pack tarball and runs its dist/ in a child process; no src/ mutant can reach it';
const BUILT_CLI = 'imports nothing from src/ and runs the built dist/bin.js in child processes; it covered and killed 0 mutants (2026-10-31)';

export const SKIPPED_TESTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  roundel: {
    'src/weight.test.ts': 'bundles src and holds it to a byte ceiling; instrumented source is larger by construction',
    'src/shape.test.ts': PACKED_ONLY,
  },
  bellpull: { 'src/shape.test.ts': PACKED_ONLY },
  caique: { 'src/shape.test.ts': PACKED_ONLY },
  controlroom: { 'src/shape.test.ts': PACKED_ONLY },
  flagstaff: { 'src/shape.test.ts': PACKED_ONLY },
  oxmutate: {
    'src/e2e.test.ts': BUILT_CLI,
    'src/e2e-fresh.test.ts': BUILT_CLI,
    'src/vitest5-regression.test.ts': BUILT_CLI,
    'src/schemas.test.ts': BUILT_CLI,
    'src/sensitivity.test.ts': BUILT_CLI,
  },
  burgee: {
    'src/migrate-bench.test.ts': "A10 times a 1,000-file scan against a CPU yardstick (40); instrumented code ran it at 3,644 on 2026-10-18, and oxmutate's dry run fails its three timings too (2026-11-14)",
    // Under oxmutate it passes (the source on disk is not instrumented), but it parses every writer
    // with TypeScript per mutant: unskipped, the 101 mutants of messages.ts took 225 minutes instead
    // of 13 (2026-11-14). `messages-catalog.test.ts` holds the part that needs no source text.
    'src/messages.test.ts': 'scans the source text of src/ for every message the engine writes; under Stryker instrumented source carries each literal behind a mutant switch, under oxmutate it multiplies the run (see above)',
    // Only the byte-for-byte R7 lock: until 2026-11-14 it lived in testing-helpers.test.ts, and
    // skipping that whole file to lose two cases left 103 of its mutants undetected.
    'src/testing-helpers-env.test.ts': "compares JSON.stringify(process.env) byte for byte; under a mutation runner restoring the env reorders its keys (Stryker forces the threads pool, and oxmutate's dry run fails it too, 2026-11-14)",
    'src/shape.test.ts': PACKED_ONLY,
  },
};

// ── What is a mutation source ─────────────────────────────────────────────────────────────

const ANOTHER_PROCESS: ReadonlySet<string> = new Set(TESTED_IN_ANOTHER_PROCESS);

/** Is `file` (relative to its package, forward slashes) source a mutant may be placed in? */
export function isMutationSource(file: string): boolean {
  if (!file.startsWith('src/') || !/\.(?:ts|mts|cts)$/u.test(file)) return false;
  if (/\.test\.[cm]?ts$/u.test(file) || file.endsWith('.d.ts')) return false;
  if (file.split('/').includes('__fixtures__')) return false;
  return !ANOTHER_PROCESS.has(file);
}

/** Where a repository path lives: `{ pkg, file }` for `packages/<pkg>/<file>`, else undefined. */
export function packageOf(repoPath: string): { pkg: string; file: string } | undefined {
  const m = /^packages\/([^/]+)\/(.+)$/u.exec(repoPath);
  return m ? { pkg: m[1]!, file: m[2]! } : undefined;
}

// ── Which lines a pull request changed ────────────────────────────────────────────────────

export type LineRange = readonly [start: number, end: number];

/**
 * The added or changed lines of each file in a `git diff -U0` (new side), by repository path.
 * A hunk that only deletes (`+c,0`) adds no line; a deleted file has no new side at all.
 */
export function parseChangedLines(diff: string): Map<string, LineRange[]> {
  const out = new Map<string, LineRange[]>();
  let current: string | undefined;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const target = line.slice('+++ '.length).trim();
      current = target === '/dev/null' ? undefined : target.replace(/^b\//u, '');
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u.exec(line);
    if (!hunk || current === undefined) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (count === 0) continue;
    const ranges = out.get(current) ?? [];
    ranges.push([start, start + count - 1]);
    out.set(current, ranges);
  }
  return out;
}

/**
 * The `git diff` that names a pull request's changed lines. Renames are detected
 * (`--find-renames`), so a file moved with a few edits contributes those edits, not every
 * line: with `--no-renames` a folder rename planned the whole package and ran past the lane's
 * 45-minute budget (burgee#1751, apicontract → contractdiff).
 */
export const changedDiffArgs = (range: string): string[] => ['diff', '-U0', '--no-color', '--find-renames', '--diff-filter=AMR', range];

/** Stryker `mutate` entries (`src/x.ts:10-12`) for each package, from the changed lines. */
export function mutateSpecs(changed: ReadonlyMap<string, readonly LineRange[]>, packages: ReadonlySet<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [repoPath, ranges] of changed) {
    const where = packageOf(repoPath);
    if (!where || !packages.has(where.pkg) || !isMutationSource(where.file)) continue;
    const specs = out.get(where.pkg) ?? [];
    for (const [start, end] of ranges) specs.push(`${where.file}:${String(start)}-${String(end)}`);
    out.set(where.pkg, specs);
  }
  return out;
}

// ── Reading a Stryker report ──────────────────────────────────────────────────────────────

export type MutantStatus = 'Killed' | 'Survived' | 'NoCoverage' | 'Timeout' | 'CompileError' | 'RuntimeError' | 'Ignored' | 'Pending';

export interface ReportMutant {
  id: string;
  mutatorName: string;
  replacement?: string;
  status: MutantStatus;
  statusReason?: string;
  static?: boolean;
  testsCompleted?: number;
  coveredBy?: string[];
  location: { start: { line: number; column: number }; end: { line: number; column: number } };
}

export interface StrykerReport {
  files: Record<string, { mutants: ReportMutant[] }>;
}

/** One mutant a test suite did not detect, as the lane and the PR body print it. */
export interface Undetected {
  file: string;
  line: number;
  column: number;
  mutator: string;
  replacement: string;
  status: 'Survived' | 'NoCoverage';
}

export interface Summary {
  killed: number;
  timeout: number;
  survived: number;
  noCoverage: number;
  /** CompileError and RuntimeError: mutants that are not valid programs, out of the score. */
  invalid: number;
  /** `// Stryker disable` lines. Out of the score, and every one carries a reason (the lock). */
  ignored: number;
  /** Detected ÷ (detected + undetected), as a percentage; null when there was nothing to score. */
  score: number | null;
  undetected: Undetected[];
  /** Survivors that ran no test although a test covers them — the runner failed, not the suite. */
  silentSurvivors: Undetected[];
}

const PERCENT = 100;
/** Scores are kept to two decimals. */
const SCALE = 100;
const round = (n: number): number => Math.round(n * SCALE) / SCALE;
const MS_PER_MINUTE = 60_000;

/** Detected ÷ (detected + undetected) as a percentage to two decimals; null when nothing was scored. */
function scoreOf(s: Pick<Summary, 'killed' | 'timeout' | 'survived' | 'noCoverage'>): number | null {
  const detected = s.killed + s.timeout;
  const scored = detected + s.survived + s.noCoverage;
  return scored === 0 ? null : round((detected / scored) * PERCENT);
}

/** Counts, the score and the undetected mutants of one report. `prefix` is prepended to each file (the package dir). */
export function summarise(report: StrykerReport, prefix = ''): Summary {
  const s: Summary = { killed: 0, timeout: 0, survived: 0, noCoverage: 0, invalid: 0, ignored: 0, score: null, undetected: [], silentSurvivors: [] };
  for (const [file, { mutants }] of Object.entries(report.files)) {
    for (const m of mutants) {
      const row = (status: 'Survived' | 'NoCoverage'): Undetected => ({
        file: `${prefix}${file}`,
        line: m.location.start.line,
        column: m.location.start.column,
        mutator: m.mutatorName,
        replacement: m.replacement ?? '',
        status,
      });
      switch (m.status) {
        case 'Killed': s.killed++; break;
        case 'Timeout': s.timeout++; break;
        case 'Survived':
          s.survived++;
          s.undetected.push(row('Survived'));
          if ((m.testsCompleted ?? 0) === 0 && (m.coveredBy?.length ?? 0) > 0) s.silentSurvivors.push(row('Survived'));
          break;
        case 'NoCoverage': s.noCoverage++; s.undetected.push(row('NoCoverage')); break;
        case 'CompileError':
        case 'RuntimeError': s.invalid++; break;
        default: s.ignored++;
      }
    }
  }
  s.score = scoreOf(s);
  s.undetected.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
  return s;
}

// ── `// Stryker disable` needs a reason ───────────────────────────────────────────────────

const DISABLE = /Stryker\s+disable\b(.*)$/u;
/** `next-line`? then `all` or a comma list of mutator names, then `: <reason>`. */
const WELL_FORMED = /^\s+(?:next-line\s+)?(?:all|[A-Za-z]+(?:\s*,\s*[A-Za-z]+)*)\s*:\s*(\S.*)$/u;
/** A reason shorter than this is a label, not a reason. */
export const MIN_DISABLE_REASON = 15;
/** A line comment that is a Stryker directive (`disable`, `restore`, either scope). */
const DIRECTIVE = /^\s*\/\/\s*Stryker\s+(?:disable|restore)\b/u;
/** A line that starts by closing a bracket: a comment above it leads no node. */
const CLOSES = /^\s*[}\])]/u;
/** A Stryker directive inside a block comment, on its opening line or on a ` * ` line within it. */
const BLOCK_DIRECTIVE = /(?:\/\*+|^\s*\*)\s*Stryker\s+(?:disable|restore)\b/u;

/** Every `Stryker disable` comment in `source` without a reason, and every directive Stryker cannot see, as `file:line: why`. */
export function disableProblems(file: string, source: string): string[] {
  const problems: string[] = [];
  const lines = source.split('\n');
  lines.forEach((text, i) => {
    const comment = /\/\/(.*)$|\/\*(.*?)\*\//u.exec(text);
    const body = comment?.[1] ?? comment?.[2];
    const hit = body === undefined ? null : DISABLE.exec(body);
    if (!hit) return;
    const reason = WELL_FORMED.exec(hit[1] ?? '')?.[1]?.replace(/\*\/\s*$/u, '').trim();
    if (reason === undefined || reason.length < MIN_DISABLE_REASON) {
      problems.push(`${file}:${String(i + 1)}: \`Stryker disable\` needs \`<mutator>: <reason>\` — a reason of at least ${String(MIN_DISABLE_REASON)} characters saying why the mutant cannot be killed, not that it is inconvenient`);
    }
  });
  lines.forEach((text, i) => {
    if (!DIRECTIVE.test(text) && BLOCK_DIRECTIVE.test(text)) {
      problems.push(`${file}:${String(i + 1)}: this Stryker directive sits in a block comment, and oxmutate reads directives only from \`//\` comments, so it masks nothing. fix: write it as a \`// Stryker ...\` line comment`);
      return;
    }
    if (!DIRECTIVE.test(text)) return;
    const next = lines.slice(i + 1).find((l) => l.trim() !== '' && !/^\s*(?:\/\/|\/\*|\*)/u.test(l));
    if (next !== undefined && CLOSES.test(next)) {
      problems.push(`${file}:${String(i + 1)}: this Stryker directive leads no code — Stryker reads one only as the comment before the next statement or property, so above a closing bracket it is never seen (a \`disable\` then runs to the end of the file). fix: move it below the bracket, before the next element`);
    }
  });
  return problems;
}

// ── Running Stryker ───────────────────────────────────────────────────────────────────────

/**
 * The vitest config a Stryker run uses: the package's own config, unchanged, plus two things.
 *
 *   1. `mutation-vitest-setup.ts`, which makes vitest 5 honour the test filter Stryker sends
 *      (without it every mutant a `describe` block covers "survives" having run no test).
 *   2. The package's `SKIPPED_TESTS`, which cannot pass against instrumented source.
 *
 * Written into `<package>/.mutation/` and imported statically, because the package's config
 * imports `../../vitest-*.config.js` by the name vite resolves to a `.ts` — a native
 * `import()` of it from elsewhere cannot.
 */
export function wrapperConfig(packageDir: string, skipped: readonly string[]): string {
  // Paths from the file itself, not the host's: the changed lane runs it inside a container.
  const setup = path.relative(path.join(packageDir, WRAPPER_DIR), SETUP_FILE).split(path.sep).join('/');
  return [
    "import { fileURLToPath } from 'node:url';",
    "import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';",
    "import base from '../vitest.config.ts';",
    '',
    'export default mergeConfig(base, defineConfig({',
    "  root: fileURLToPath(new URL('..', import.meta.url)),",
    `  test: { setupFiles: [fileURLToPath(new URL(${JSON.stringify(setup)}, import.meta.url))], exclude: [...configDefaults.exclude, ...${JSON.stringify(skipped)}] },`,
    '}));',
    '',
  ].join('\n');
}

export interface RunOptions {
  vitestConfig: string;
  mutate: readonly string[];
  concurrency: number;
  timeoutMS: number;
  dryRunTimeoutMinutes: number;
  reportFile: string;
  /** oxmutate only: where verdicts are kept between runs (roadmap 3.2). */
  incrementalFile?: string | undefined;
}

/** The Stryker config every run uses; see the spec's Design for why each value is what it is. */
export function strykerConfig(o: RunOptions): Record<string, unknown> {
  return {
    testRunner: 'vitest',
    vitest: { configFile: o.vitestConfig, related: false },
    coverageAnalysis: 'perTest',
    mutate: [...o.mutate],
    // In place: the package's vitest config imports `../../vitest-*.config.ts` and its tests
    // resolve siblings through the workspace, neither of which survives a sandbox copy.
    inPlace: true,
    // Not needed (vitest does not type-check) and harmful in place: it writes `// @ts-nocheck`
    // into every file under src/, and `shape.test.ts` reads `index.ts` as text.
    disableTypeChecks: false,
    concurrency: o.concurrency,
    timeoutMS: o.timeoutMS,
    dryRunTimeoutMinutes: o.dryRunTimeoutMinutes,
    reporters: ['json', 'clear-text', 'progress'],
    jsonReporter: { fileName: o.reportFile },
    clearTextReporter: { allowColor: false, logTests: false, maxTestsToLog: 0, reportMutants: true, reportScoreTable: true },
    thresholds: { high: 80, low: 60, break: null },
    tempDirName: '.stryker-tmp',
    cleanTempDir: 'always',
  };
}

/**
 * The config an oxmutate run uses: Stryker's keys, which oxmutate reads too, and `allowEmpty`. A
 * changed range with no mutant in it, a type-only line, leaves oxmutate a dry run with no test to
 * run, which it refuses unless `allowEmpty` is set; Stryker reports nothing to score and exits 0
 * (#1361). Nothing is hidden by it: a mutant that no test runs is still NoCoverage, which fails.
 */
export function oxmutateConfig(o: RunOptions & { pkg: string; host?: boolean | undefined }): Record<string, unknown> {
  return {
    mutate: [...o.mutate],
    allowEmpty: true,
    vitest: { configFile: o.vitestConfig },
    concurrency: o.concurrency,
    timeoutMS: o.timeoutMS,
    dryRunTimeoutMinutes: o.dryRunTimeoutMinutes,
    reporters: ['clear-text', 'json'],
    jsonReporter: { fileName: o.reportFile },
    // A push after the first re-decides only what changed: a verdict is reused when its source, its
    // tests and their module graph are unchanged (fingerprint), and one in twenty reused is re-run.
    ...(o.incrementalFile && { incremental: true, incrementalFile: o.incrementalFile }),
    // In the lane's container unless `host`: the host builds nothing and starts no mutant. `false`
    // also overrides a machine-wide OXMUTATE_CONTAINER, whose container has no build of this checkout.
    container: o.host ? false : laneContainer(o.pkg),
    // Dogfoods oxmutate's memory cleanup: a warm server holding more than a quarter of the memory
    // (the container's limit in the lane) is recycled between units, so the two servers and the
    // spare stay under three quarters and a long run gives memory back instead of being OOM-killed.
    resources: { workerMemoryLimit: '25%' },
  };
}

const RUST_VOLUME = 'burgee-mutation-rust';

/**
 * oxmutate's container for the changed lane: this checkout's oxmutate and its native core, both
 * built inside by `scripts/mutation-container.sh` (installs on the sync, builds on the run). The
 * Rust toolchain, crates and target dir live in one volume every worktree shares; the package
 * builds and node_modules in the worktree's own. The run's vitest and oxmutate configs are
 * gitignored, so `include` sends them.
 */
export function laneContainer(pkg: string): Record<string, unknown> {
  const hash = createHash('sha256');
  for (const f of ['packages/oxmutate/native/Cargo.lock', 'scripts/mutation-container.sh']) hash.update(readFileSync(path.join(REPO_ROOT, f)));
  return {
    image: `node:${process.versions.node.split('.')[0]!}-bookworm`,
    // The install reruns when its command changes: the hash makes a Cargo.lock or script change one.
    install: `sh scripts/mutation-container.sh install ${hash.digest('hex').slice(0, LOCK_HASH_CHARS)}`,
    setup: 'sh src/scripts/mutation-container.sh setup',
    command: 'node ../oxmutate/dist/bin.js',
    volume: laneVolume(),
    include: [`packages/${pkg}/${WRAPPER_DIR}/*`],
    env: ['CARGO_HOME=/rust/cargo', 'RUSTUP_HOME=/rust/rustup', 'CARGO_TARGET_DIR=/rust/target', 'PATH=/rust/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'],
    args: ['-v', `${RUST_VOLUME}:/rust`],
  };
}

const LOCK_HASH_CHARS = 12;
/** This worktree's volume, named so a run stopped at the budget can have its containers removed. */
const laneVolume = (): string => `burgee-mutation-${createHash('sha256').update(realpathSync.native(REPO_ROOT)).digest('hex').slice(0, LOCK_HASH_CHARS)}`;

export interface PackageRun {
  pkg: string;
  ok: boolean;
  /** Why Stryker did not produce a report, when it did not. */
  error?: string;
  summary?: Summary;
  minutes: number;
}

/** `k/n` with 1 <= k <= n, or undefined for anything else. */
export function parseShard(text: string | undefined): { index: number; of: number } | undefined {
  const m = /^(\d+)\/(\d+)$/u.exec(text ?? '');
  if (!m) return undefined;
  const index = Number(m[1]);
  const of = Number(m[2]);
  return index >= 1 && index <= of ? { index, of } : undefined;
}

/** The sources shard `k/n` mutates: every n-th file of the sorted list, from the k-th. */
export const shardOf = <T>(sources: readonly T[], shard: { index: number; of: number }): T[] => sources.filter((_, i) => i % shard.of === shard.index - 1);

/**
 * Shards of one package at one commit folded into one result, so a package too slow for one run
 * is still recorded once, as the sum of its parts. A set missing a shard is left out with a note:
 * a partial run is not the package's score.
 */
export function mergeShards(results: readonly FullResult[]): { results: FullResult[]; notes: string[] } {
  const whole = results.filter((r) => r.shard === undefined);
  const groups = new Map<string, FullResult[]>();
  for (const r of results) {
    if (r.shard === undefined) continue;
    const key = `${r.pkg}@${r.commit}/${String(r.shard.of)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const notes: string[] = [];
  for (const [key, parts] of groups) {
    const of = parts[0]!.shard!.of;
    const seen = new Set(parts.map((p) => p.shard!.index));
    // A shard counted twice (a re-run left beside the first) would double its mutants.
    if (seen.size !== of || parts.length !== of) {
      notes.push(`${key}: ${String(seen.size)} of ${String(of)} shards present in ${String(parts.length)} results, not recorded`);
      continue;
    }
    const failed = parts.find((p) => !p.ok || !p.summary);
    const minutes = round(parts.reduce((n, p) => n + p.minutes, 0));
    if (failed) {
      whole.push({ pkg: failed.pkg, commit: failed.commit, ok: false, error: `shard ${String(failed.shard!.index)}/${String(of)}: ${failed.error ?? 'no summary'}`, minutes });
      continue;
    }
    const summaries = parts.map((p) => p.summary!);
    const sum = (k: 'killed' | 'timeout' | 'survived' | 'noCoverage' | 'invalid' | 'ignored'): number => summaries.reduce((n, x) => n + x[k], 0);
    const summary: Summary = {
      killed: sum('killed'), timeout: sum('timeout'), survived: sum('survived'), noCoverage: sum('noCoverage'), invalid: sum('invalid'), ignored: sum('ignored'),
      score: null,
      undetected: summaries.flatMap((x) => x.undetected),
      silentSurvivors: summaries.flatMap((x) => x.silentSurvivors),
    };
    summary.score = scoreOf(summary);
    whole.push({ pkg: parts[0]!.pkg, commit: parts[0]!.commit, ok: true, summary, minutes });
  }
  return { results: whole, notes };
}

/** The files a `mutate` list names (`src/x.ts:10-12` → `src/x.ts`), with their text now. */
function snapshot(packageDir: string, mutate: readonly string[]): Map<string, string> {
  const files = new Set(mutate.map((m) => m.replace(/:\d+(?::\d+)?-\d+(?::\d+)?$/u, '')));
  return new Map([...files].map((f) => [f, readFileSync(path.join(packageDir, f), 'utf8')]));
}

/**
 * Put back any file Stryker left instrumented, and name them. In-place mode restores the
 * originals itself; a killed run may not have. Compared with the text before the run, not with
 * git, so uncommitted work in the package is neither flagged nor lost.
 */
function restore(packageDir: string, before: ReadonlyMap<string, string>): string[] {
  const changed = [...before].filter(([f, text]) => readFileSync(path.join(packageDir, f), 'utf8') !== text);
  for (const [f, text] of changed) writeFileSync(path.join(packageDir, f), text);
  return changed.map(([f]) => f);
}

export interface Wrapper {
  /** `<package>/.mutation/`, gitignored. */
  dir: string;
  /** The generated vitest config, rewritten for every run. */
  vitestConfig: string;
  /** oxmutate's verdict cache (roadmap 3.2), which outlives the run. */
  incrementalFile: string;
}

/** Write the run's vitest config into `<package>/.mutation/`. */
export function writeWrapper(packageDir: string, skipped: readonly string[]): Wrapper {
  const dir = path.join(packageDir, WRAPPER_DIR);
  const w = { dir, vitestConfig: path.join(dir, 'vitest.config.ts'), incrementalFile: path.join(dir, 'oxmutate-incremental.json') };
  mkdirSync(dir, { recursive: true });
  writeFileSync(w.vitestConfig, wrapperConfig(packageDir, skipped));
  return w;
}

/**
 * Claim `<package>/.mutation/` for one run. Every run in a package writes the same vitest config,
 * oxmutate config and report there, so a second run beside the first (two `--shard`s started in
 * one checkout) overwrote them: on 2026-11-26 four contractdiff shards each mutated the same 19
 * files and reported identical scores. The lock names its owner's pid; a lock whose owner has
 * exited is stale and is taken over. Returns the owner's pid when the package is busy.
 */
export function claimRun(packageDir: string): { release: () => void } | { busy: number } {
  const dir = path.join(packageDir, WRAPPER_DIR);
  const lock = path.join(dir, 'run.lock');
  mkdirSync(dir, { recursive: true });
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx' });
      return { release: () => rmSync(lock, { force: true }) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const owner = Number(readFileSync(lock, 'utf8'));
    if (alive(owner)) return { busy: owner };
    rmSync(lock, { force: true });
  }
}

/** Whether a process with this pid is running (signal 0 only checks; EPERM means it exists). */
export const alive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * Remove what a run generated, and keep the verdict cache for the next run. Removing the whole
 * directory threw the cache away, so every lane run started cold and reused nothing. The cache
 * guards its own staleness (fingerprint, 1-in-20 audit, #1467); this only lets it be read.
 */
export function removeWrapper(w: Wrapper): void {
  rmSync(w.vitestConfig, { force: true });
}

/**
 * The run's config, written, and how to start it. oxmutate's config and report sit in the package,
 * named relative to it, so its container gets them and copies the report back; Stryker's are in
 * `work`. A report an earlier run left is removed first.
 */
function writeRunConfig(engine: Engine, r: { pkg: string; packageDir: string; work: string; wrapper: Wrapper; mutate: readonly string[]; o: { concurrency: number; timeoutMS: number; dryRunTimeoutMinutes: number; host?: boolean } }): { reportFile: string; configFile: string; argv: string[] } {
  const { packageDir, wrapper, mutate, o } = r;
  const rel = (f: string): string => path.relative(packageDir, f);
  if (engine === 'oxmutate') {
    const reportFile = path.join(wrapper.dir, 'report.json');
    const configFile = path.join(wrapper.dir, 'oxmutate.config.json');
    rmSync(reportFile, { force: true });
    // oxmutate reads Stryker's keys from a config of its own; it never writes the sources.
    writeFileSync(configFile, JSON.stringify(oxmutateConfig({ ...o, pkg: r.pkg, vitestConfig: rel(wrapper.vitestConfig), mutate, reportFile: rel(reportFile), incrementalFile: rel(wrapper.incrementalFile) }), null, 2));
    return { reportFile, configFile, argv: [OXMUTATE_BIN, 'run', '--config', rel(configFile)] };
  }
  const reportFile = path.join(r.work, 'report.json');
  const configFile = path.join(r.work, 'stryker.config.json');
  writeFileSync(configFile, JSON.stringify(strykerConfig({ ...o, vitestConfig: wrapper.vitestConfig, mutate, reportFile }), null, 2));
  return { reportFile, configFile, argv: [STRYKER_BIN, 'run', configFile] };
}

/** The budget's SIGKILL ends the host's oxmutate, not the container it started: this removes that too. */
function removeLaneContainers(): void {
  const ids = spawnSync('docker', ['ps', '-q', '--filter', `label=dev.oxmutate.volume=${laneVolume()}`], { encoding: 'utf8' }).stdout.split(/\s/u).filter(Boolean);
  if (ids.length > 0) spawnSync('docker', ['rm', '-f', ...ids]);
}

/** Stryker over `mutate` in one package. `budgetMs` kills it, and the run reports why. */
export function runPackage(pkg: string, mutate: readonly string[], o: { concurrency: number; timeoutMS: number; dryRunTimeoutMinutes: number; budgetMs?: number; engine?: Engine; host?: boolean }): PackageRun {
  const engine = o.engine ?? 'stryker';
  const name = engine === 'oxmutate' ? 'oxmutate' : 'Stryker';
  const packageDir = path.join(REPO_ROOT, 'packages', pkg);
  const claim = claimRun(packageDir);
  if ('busy' in claim) return { pkg, ok: false, error: `another mutation run (pid ${String(claim.busy)}) is using packages/${pkg}/${WRAPPER_DIR}; run shards of one package one after another, or from separate clones`, minutes: 0 };
  const work = mkdtempSync(path.join(tmpdir(), `mutation-${pkg}-`));
  const wrapper = writeWrapper(packageDir, Object.keys(SKIPPED_TESTS[pkg] ?? {}));
  const { reportFile, configFile, argv } = writeRunConfig(engine, { pkg, packageDir, work, wrapper, mutate, o });
  const before = snapshot(packageDir, mutate);
  const started = Date.now();
  const r = spawnSync(process.execPath, argv, {
    cwd: packageDir,
    stdio: 'inherit',
    timeout: o.budgetMs,
    // Stryker mutates in place and restores the sources on SIGINT. oxmutate never writes them, and a
    // SIGINT reaches burgee's shutdown layer, which runs its exit handlers first: a lane run told to
    // stop at 11 minutes ran 354 (2026-11-03). SIGKILL ends it at the budget; its servers stop when
    // their coordinator's IPC channel closes (child.ts).
    killSignal: engine === 'oxmutate' ? 'SIGKILL' : 'SIGINT',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  const minutes = round((Date.now() - started) / MS_PER_MINUTE);
  const result = (error: string | undefined, summary?: Summary): PackageRun => ({ pkg, ok: error === undefined, error, summary, minutes });
  try {
    const left = restore(packageDir, before);
    if (left.length > 0) return result(`${name} left ${String(left.length)} file(s) instrumented (${left.join(', ')}); restored from before the run, and this run's report is not trusted`);
    if (r.error && (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
      if (engine === 'oxmutate' && !o.host) removeLaneContainers();
      return result(`over the lane's budget: stopped after ${String(minutes)} minutes. Split the pull request, or kill the mutants in a smaller one first`);
    }
    if (r.status !== 0 || !existsSync(reportFile)) return result(`${name} exited ${String(r.status ?? r.signal)} without a report — its own error is above`);
    const summary = summarise(JSON.parse(readFileSync(reportFile, 'utf8')) as StrykerReport, `packages/${pkg}/`);
    if (summary.silentSurvivors.length > 0) {
      return result(`${String(summary.silentSurvivors.length)} covered mutant(s) "survived" having run no test — the runner's filter matched nothing, so this report measures nothing (see scripts/mutation-vitest-setup.ts)`, summary);
    }
    return result(undefined, summary);
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(configFile, { force: true });
    rmSync(reportFile, { force: true });
    removeWrapper(wrapper);
    claim.release();
  }
}

// ── The weekly ratchet ────────────────────────────────────────────────────────────────────

export interface Observation {
  date: string;
  commit: string;
  score: number;
  killed: number;
  timeout: number;
  survived: number;
  noCoverage: number;
  minutes: number;
}

export interface FloorStep {
  floor: number;
  setOn: string;
  why: string;
  /** A step below the one before it must cite a decision in `.sdlc/decisions/`. */
  decision?: string;
}

export interface MeasuredRatchet {
  status: 'measured';
  floor: number;
  history: FloorStep[];
  observations: Observation[];
}

export interface UnmeasuredRatchet {
  status: 'unmeasured';
  reason: string;
  observations?: Observation[];
}

export type Ratchet = MeasuredRatchet | UnmeasuredRatchet;

export interface RatchetsDoc {
  $comment: string;
  ratchets: Record<string, Ratchet>;
}

/** The result one weekly `full` run writes for `record` to read. */
export interface FullResult {
  pkg: string;
  commit: string;
  ok: boolean;
  error?: string;
  summary?: Summary;
  minutes: number;
  /** Set by `full --shard k/n`: this run mutated every n-th source file, starting at the k-th. */
  shard?: { index: number; of: number };
}

/** A floor is the measured score rounded down to one decimal: a re-run of the same code holds it. */
const FLOOR_SCALE = 10;
export const floorOf = (score: number): number => Math.floor(score * FLOOR_SCALE) / FLOOR_SCALE;

export interface RecordOutcome {
  doc: RatchetsDoc;
  breaches: string[];
  notes: string[];
}

const observation = (res: FullResult, s: Summary, score: number, date: string): Observation => ({
  date, commit: res.commit, score, killed: s.killed, timeout: s.timeout, survived: s.survived, noCoverage: s.noCoverage, minutes: res.minutes,
});

/** A first floor for a package measured for the first time. */
function firstFloor(before: UnmeasuredRatchet, obs: Observation): MeasuredRatchet {
  const floor = floorOf(obs.score);
  const detected = obs.killed + obs.timeout;
  return {
    status: 'measured',
    floor,
    history: [{ floor, setOn: obs.date, why: `First full run, at ${obs.commit}: ${String(obs.score)}% (${String(detected)} detected of ${String(detected + obs.survived + obs.noCoverage)}), rounded down to one decimal.` }],
    observations: [...(before.observations ?? []), obs],
  };
}

/** One package's result folded into `next` (mutated). Returns the breach, if it is one. */
function recordOne(next: RatchetsDoc, res: FullResult, date: string, notes: string[]): string | undefined {
  const before = next.ratchets[res.pkg];
  if (!before) {
    notes.push(`${res.pkg}: no ratchet entry — add one to ${RATCHETS_FILE} before measuring it`);
    return undefined;
  }
  const s = res.summary;
  const score = s?.score;
  if (!res.ok || !s || score === null || score === undefined) {
    const why = `${date}: the weekly run produced no score — ${res.error ?? 'nothing to mutate'}`;
    notes.push(`${res.pkg}: ${why}`);
    if (before.status === 'measured') return `${res.pkg}: ${why}`;
    before.reason = why;
    return undefined;
  }
  if (before.status === 'unmeasured') {
    next.ratchets[res.pkg] = firstFloor(before, observation(res, s, score, date));
    notes.push(`${res.pkg}: first floor ${String(floorOf(score))}%`);
    return undefined;
  }
  before.observations.push(observation(res, s, score, date));
  if (score < before.floor) {
    return `${res.pkg}: ${String(score)}% is below its floor of ${String(before.floor)}% (${String(s.survived + s.noCoverage)} undetected). Kill the new survivors; lowering a floor takes a decision in .sdlc/decisions/, cited in a new history step.`;
  }
  const raised = floorOf(score);
  if (raised > before.floor) {
    before.history.push({ floor: raised, setOn: date, why: `Weekly run at ${res.commit} measured ${String(score)}%, above the ${String(before.floor)}% floor; the floor follows it up.` });
    before.floor = raised;
    notes.push(`${res.pkg}: floor raised to ${String(raised)}%`);
  }
  return undefined;
}

/** Fold one weekly run's results into the ratchets. Pure: the caller writes the file. */
export function record(doc: RatchetsDoc, results: readonly FullResult[], date: string): RecordOutcome {
  const next: RatchetsDoc = structuredClone(doc);
  const notes: string[] = [];
  const breaches = results.map((res) => recordOne(next, res, date, notes)).filter((b): b is string => b !== undefined);
  return { doc: next, breaches, notes };
}

// ── The CLI ───────────────────────────────────────────────────────────────────────────────

/** `node`, the script, the command: options start after them. */
const ARGS_AFTER_COMMAND = 3;

function arg(name: string): string | undefined {
  const argv = process.argv.slice(ARGS_AFTER_COMMAND);
  const at = argv.lastIndexOf(name);
  return at === -1 ? undefined : argv[at + 1];
}

const DEFAULT_CONCURRENCY = 2;
/** A whole-repository diff can be large; the default 1 MiB would truncate it. */
const DIFF_BUFFER_BYTES = 256 * 1024 * 1024;
const concurrency = (): number => Number(arg('--concurrency') ?? DEFAULT_CONCURRENCY);

function head(): string {
  const r = spawnSync('git', ['rev-parse', '--short=10', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' });
  return r.stdout.trim();
}

/** Every mutation source of a package, as Stryker `mutate` globs relative to the package. */
function allSources(pkg: string): string[] {
  const r = spawnSync('git', ['ls-files', '--', `packages/${pkg}/src`], { cwd: REPO_ROOT, encoding: 'utf8' });
  return r.stdout.split('\n').filter(Boolean).map((f) => packageOf(f)!.file).filter(isMutationSource).toSorted();
}

/** Characters of a mutant's replacement the table shows. */
const REPLACEMENT_SHOWN = 80;
const row = (u: Undetected): string => `| \`${u.file}:${String(u.line)}:${String(u.column)}\` | ${u.mutator} | ${u.status} | \`${u.replacement.replaceAll('|', '\\|').replaceAll('\n', ' ').slice(0, REPLACEMENT_SHOWN)}\` |`;

/** The mutate specs for a pull request, or the sentence that says why there are none. */
function changedSpecs(event: string, base: string): { specs: Map<string, string[]> } | { none: string; code: number } {
  if ((event !== 'pull_request' && event !== 'merge_group') || base === '') {
    return { none: `Not a pull request (\`${event || 'none'}\`): nothing changed to mutate here. The weekly full run (\`npm run mutation:weekly\`) measures \`main\`.`, code: 0 };
  }
  const set = affected({ root: REPO_ROOT, event: 'pull_request', base, log: (l) => process.stderr.write(`${l}\n`) });
  const diff = spawnSync('git', [...changedDiffArgs(`${base}...HEAD`), '--', 'packages/'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: DIFF_BUFFER_BYTES });
  if (diff.status !== 0) return { none: `\`git diff ${base}...HEAD\` failed: ${diff.stderr.trim()}`, code: 1 };
  const specs = mutateSpecs(parseChangedLines(diff.stdout), new Set(set.packages));
  if (specs.size === 0) return { none: `No source line under \`packages/*/src\` changed against \`${base}\`; nothing to mutate.`, code: 0 };
  return { specs };
}

/** Stryker over each package's changed lines, inside the lane's wall-clock budget. */
function runChanged(specs: ReadonlyMap<string, string[]>): PackageRun[] {
  const deadline = Date.now() + PR_BUDGET.wallClockMinutes * MS_PER_MINUTE;
  return [...specs].map(([pkg, mutate]) => {
    const budgetMs = deadline - Date.now();
    if (budgetMs <= 0) return { pkg, ok: false, error: 'the lane ran out of budget before reaching it', minutes: 0 };
    // `--host`: no container engine answered, so mutation-changed.sh built everything here.
    return runPackage(pkg, mutate, { concurrency: concurrency(), timeoutMS: PR_BUDGET.timeoutMS, dryRunTimeoutMinutes: PR_BUDGET.dryRunTimeoutMinutes, budgetMs, engine: engineArg(), host: process.argv.includes('--host') });
  });
}

const cell = (n: number | null | undefined, unit = ''): string => (n === null || n === undefined ? '—' : `${String(n)}${unit}`);

/** The lane's report, as Markdown lines. */
export function changedReport(specs: ReadonlyMap<string, readonly string[]>, runs: readonly PackageRun[]): string[] {
  const lines = ['| Package | Changed ranges | Score | Killed | Timeout | Survived | No coverage | Minutes |', '|---|---:|---:|---:|---:|---:|---:|---:|'];
  for (const r of runs) {
    const s = r.summary;
    lines.push(`| ${r.pkg} | ${String(specs.get(r.pkg)?.length ?? 0)} | ${cell(s?.score, '%')} | ${cell(s?.killed)} | ${cell(s?.timeout)} | ${cell(s?.survived)} | ${cell(s?.noCoverage)} | ${String(r.minutes)} |`);
  }
  lines.push('', ...runs.filter((r) => !r.ok).map((r) => `- ❌ **${r.pkg}**: ${r.error ?? ''}`));
  // A run refused as measuring nothing lists no gaps: its "survivors" ran no test.
  const undetected = runs.filter((r) => r.ok).flatMap((r) => r.summary?.undetected ?? []);
  if (undetected.length > 0) {
    lines.push(
      `❌ **${String(undetected.length)} mutant(s) on lines this pull request changed are not detected by any test.** Each is a change to the code that every test still passes on. Add the assertion that fails on it; when the mutant is truly equivalent (no behaviour can tell it apart), put \`// Stryker disable next-line <Mutator>: <why it is equivalent>\` above the line.`,
      '',
      '| Where | Mutator | Status | Replacement |',
      '|---|---|---|---|',
      ...undetected.map(row),
    );
  } else if (runs.every((r) => r.ok)) {
    lines.push('✅ Every mutant on a changed line is detected by a test.');
  }
  return lines;
}

function changedCommand(): number {
  const summaryFile = arg('--summary');
  const lines: string[] = ['## Mutation testing · changed lines', ''];
  const finish = (code: number): number => {
    if (summaryFile) writeFileSync(summaryFile, `${lines.join('\n')}\n`, { flag: 'a' });
    process.stdout.write(`${lines.join('\n')}\n`);
    return code;
  };
  const plan = changedSpecs(arg('--event') ?? '', arg('--base') ?? '');
  if ('none' in plan) {
    lines.push(plan.none);
    return finish(plan.code);
  }
  if (process.argv.includes('--plan')) {
    process.stdout.write(`${JSON.stringify(Object.fromEntries(plan.specs))}\n`);
    return 0;
  }
  const runs = runChanged(plan.specs);
  lines.push(...changedReport(plan.specs, runs));
  return finish(runs.some((r) => !r.ok || (r.summary?.undetected.length ?? 0) > 0) ? 1 : 0);
}

/** `--engine oxmutate` or MUTATION_ENGINE=oxmutate; Stryker otherwise. */
/**
 * The family's own mutation tester by default (oxmutate, on the oxc engine); Stryker on request
 * (`--engine stryker` or MUTATION_ENGINE=stryker), kept for comparing the two.
 */
const engineArg = (): Engine => ((arg('--engine') ?? process.env['MUTATION_ENGINE']) === 'stryker' ? 'stryker' : 'oxmutate');

function fullCommand(): number {
  const pkg = arg('--package');
  if (!pkg || !existsSync(path.join(REPO_ROOT, 'packages', pkg, 'package.json'))) {
    process.stderr.write(`mutation full: --package must name a directory under packages/ (got ${String(pkg)})\n`);
    return 1;
  }
  const shard = parseShard(arg('--shard'));
  if (arg('--shard') !== undefined && !shard) {
    process.stderr.write(`mutation full: --shard takes k/n with 1 <= k <= n (got ${String(arg('--shard'))})\n`);
    return 1;
  }
  const sources = shard ? shardOf(allSources(pkg), shard) : allSources(pkg);
  const run: PackageRun = sources.length === 0
    ? { pkg, ok: false, error: 'no mutation source — every file is a test, a fixture or tested in another process', minutes: 0 }
    : runPackage(pkg, sources, { concurrency: concurrency(), timeoutMS: PR_BUDGET.timeoutMS, dryRunTimeoutMinutes: 15, engine: engineArg(), host: true });
  const result: FullResult = { pkg, commit: head(), ok: run.ok, error: run.error, summary: run.summary, minutes: run.minutes, ...(shard ? { shard } : {}) };
  const out = arg('--out');
  if (out) writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  const s = run.summary;
  process.stdout.write(`\n${pkg}: ${run.ok ? `${String(s?.score)}% — killed ${String(s?.killed)}, timeout ${String(s?.timeout)}, survived ${String(s?.survived)}, no coverage ${String(s?.noCoverage)}, ${String(run.minutes)} min` : `no score: ${run.error ?? ''}`}\n`);
  // A package with no floor yet records why it could not be measured; one with a floor fails here.
  const doc = JSON.parse(readFileSync(path.join(REPO_ROOT, RATCHETS_FILE), 'utf8')) as RatchetsDoc;
  return run.ok || doc.ratchets[pkg]?.status !== 'measured' ? 0 : 1;
}

function recordCommand(): number {
  const dir = arg('--results');
  if (!dir) {
    process.stderr.write('mutation record: --results <dir> is required\n');
    return 1;
  }
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json'));
  const merged = mergeShards(files.map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as FullResult));
  for (const n of merged.notes) process.stdout.write(`${n}\n`);
  const results = merged.results;
  const file = path.join(REPO_ROOT, RATCHETS_FILE);
  const doc = JSON.parse(readFileSync(file, 'utf8')) as RatchetsDoc;
  const date = arg('--date') ?? new Date().toISOString().slice(0, 'YYYY-MM-DD'.length);
  const outcome = record(doc, results, date);
  writeFileSync(file, `${JSON.stringify(outcome.doc, null, 2)}\n`);
  for (const n of outcome.notes) process.stdout.write(`${n}\n`);
  for (const b of outcome.breaches) process.stdout.write(`BREACH ${b}\n`);
  return outcome.breaches.length > 0 ? 2 : 0;
}

const COMMANDS: Record<string, () => number> = { changed: changedCommand, full: fullCommand, record: recordCommand };

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  const command = COMMANDS[process.argv[2] ?? ''];
  if (!command) {
    process.stderr.write('usage: npx tsx scripts/mutation.ts <changed|full|record> …  (see the header of this file)\n');
    process.exit(1);
  }
  process.exitCode = command();
}
