/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Stage 6 (Maintain) — the deterministic control-band watcher.
 *
 * Ported from ofri-peretz/eslint/scripts/control-bands.ts (intent
 * `sdlc-locks-evals-bands`). Reads a metric's recent history, computes a mean and
 * standard deviation over a rolling window, applies Western Electric rules, and
 * reports breaches by tier. **No model runs in the detection path.**
 *
 *   Rule 1  one point beyond 3σ                    → tier 3σ, act
 *   Rule 2  2 of 3 consecutive beyond 2σ, one side → tier 2σ, diagnose
 *   Rule 3  4 of 5 consecutive beyond 1σ, one side → tier 1σ, log
 *   Rule 4  8 consecutive on one side of the mean  → tier 1σ, log (drift)
 *
 * Collectors this repo has:
 *   benchmark-json       dated result files under benchmarks/results/<suite>/
 *   command-duration     wall-clock of a command, in ms (e.g. `npm test`)
 *   eslint-config-stats  rules on at error, and documented false positives, from
 *                        oxlint.config.mts
 *
 * Usage:
 *   tsx scripts/control-bands.ts                 # report
 *   tsx scripts/control-bands.ts --check         # exit 1 on a 2σ+ breach
 *   tsx scripts/control-bands.ts --write-intent  # draft .sdlc/intents/<slug>/intent.md per breach
 *   tsx scripts/control-bands.ts --record        # append today's observations to the series
 *   tsx scripts/control-bands.ts --backfill-git  # also recover pruned benchmark runs from git
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(REPO_ROOT, '.sdlc/bands/control-bands.json');
const SERIES = path.join(REPO_ROOT, '.sdlc/bands/control-bands.history.json');
const INTENT_DIR = path.join(REPO_ROOT, '.sdlc/intents');

export type Tier = '1σ' | '2σ' | '3σ';

export interface Observation {
  date: string;
  value: number;
  /**
   * When the run was measured — the results document's own ISO `measured`. It is what orders
   * points inside one day: `date` for an observation is `<day>-<sha>`, and a commit hash says
   * nothing about when the commit ran. Absent for collectors that are one point per day.
   */
  measured?: string;
}

/** The file an observation was read from, and what orders two points no timestamp separates. */
const sourceName = (o: Observation): string => `${o.date}.json`;

/**
 * Time order for a series: the document's `measured` timestamp, then the file name.
 *
 * Until 2026-09-27 a series was ordered by name alone, and a name is `YYYY-MM-DD-<sha>`, so
 * the dozen CI runs of one day sat in the order of their commit hashes. Rules 2–4 read the
 * *last* 3, 5 and 8 points; over an arbitrary order they fire on whichever hashes happen to sort
 * last. #636 opened three breach intents off exactly that. A point with no timestamp keys on its
 * file name, so it still lands inside its own day (`-` and `.` both sort before the `T` of an
 * ISO time) and a series of day-dated points orders as it always did.
 */
export function chronological(a: Observation, b: Observation): number {
  const ka = a.measured ?? sourceName(a);
  const kb = b.measured ?? sourceName(b);
  if (ka !== kb) return ka < kb ? -1 : 1;
  const na = sourceName(a);
  const nb = sourceName(b);
  if (na === nb) return 0;
  return na < nb ? -1 : 1;
}

export interface BandConfig {
  /** Stable identifier, also the intent slug prefix. */
  id: string;
  /** What the number means, in a sentence a stranger can act on. */
  description: string;
  /** How the observation is produced. */
  collector: 'benchmark-json' | 'command-duration' | 'eslint-config-stats' | 'manual';
  /** Rolling window length. Western Electric assumes a stable baseline. */
  window: number;
  /** Which direction is bad. `lower` = a drop is a breach; `both` = either. */
  worse: 'lower' | 'higher' | 'both';
  /** Minimum points before any band is computed. Below this we report, never gate. */
  minPoints?: number;
  /** benchmark-json: suite directory and the dotted path to the number. */
  suite?: string;
  jsonPath?: string;
  /** command-duration: the command to time. */
  command?: string[];
  /** eslint-config-stats: which statistic. */
  stat?: 'rulesOn' | 'documentedFalsePositives';
  /**
   * Deliberate steps, each named by the first observation at its new level (`from`, the
   * observation's `date`) and the decision file that took it. The band is computed from the
   * newest step whose first point is in the series, so a decided change is a new baseline,
   * not a breach, and gates nothing until it has `minPoints` at the new level.
   * `control-bands-rebase-lock.test.ts` holds each decision to existing and naming the band.
   */
  rebase?: readonly Rebase[];
}

export interface Rebase {
  from: string;
  decision: string;
}

export interface Breach {
  id: string;
  tier: Tier;
  rule: string;
  latest: number;
  mean: number;
  sigma: number;
  window: number;
  direction: 'above' | 'below';
}

// ---------------------------------------------------------------------------
// Statistics. Pure, so `scripts/__tests__/control-bands.test.ts` can pin them.
// ---------------------------------------------------------------------------

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/**
 * Population standard deviation. The window IS the reference period, not a sample
 * drawn from a larger one; the n-1 correction would widen the bands enough to
 * swallow exactly the small drift this exists to see.
 */
export function stdev(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}

const SIGMA_ACT = 3;
const SIGMA_DIAGNOSE = 2;
const SIGMA_LOG = 1;
const RULE2_WINDOW = 3;
const RULE2_HITS = 2;
const RULE3_WINDOW = 5;
const RULE3_HITS = 4;
const RULE4_RUN = 8;
const MIN_POINTS_TO_DETECT = 3;
const DEFAULT_MIN_POINTS = 8;

type Direction = 'above' | 'below';
type Hit = { tier: Tier; rule: string; direction: Direction };
type IsBad = (d: Direction) => boolean;

const SIDES: readonly { sign: 1 | -1; direction: Direction }[] = [
  { sign: 1, direction: 'above' },
  { sign: -1, direction: 'below' },
];

/** Rule 1 — one point beyond 3σ. */
function rule1(z: number[], bad: IsBad): Hit | null {
  const last = z.at(-1)!;
  const direction: Direction = last > 0 ? 'above' : 'below';
  return Math.abs(last) > SIGMA_ACT && bad(direction) ? { tier: '3σ', rule: 'one point beyond 3σ', direction } : null;
}

interface RunRule {
  window: number;
  hits: number;
  sigma: number;
  tier: Tier;
  rule: string;
}

/** Rule 2 — 2 of the last 3 beyond 2σ, one side. */
const RULE2: RunRule = { window: RULE2_WINDOW, hits: RULE2_HITS, sigma: SIGMA_DIAGNOSE, tier: '2σ', rule: '2 of 3 beyond 2σ' };
/** Rule 3 — 4 of the last 5 beyond 1σ, one side. */
const RULE3: RunRule = { window: RULE3_WINDOW, hits: RULE3_HITS, sigma: SIGMA_LOG, tier: '1σ', rule: '4 of 5 beyond 1σ' };

/** Rules 2 and 3 share a shape: `hits` of the last `window` beyond `sigma`, one side. */
function runRule(z: number[], bad: IsBad, { window, hits, sigma, tier, rule }: RunRule): Hit | null {
  const tail = z.slice(-window);
  if (tail.length < window) return null;
  for (const { sign, direction } of SIDES) {
    if (tail.filter((v) => v * sign > sigma).length >= hits && bad(direction)) return { tier, rule, direction };
  }
  return null;
}

/** Rule 4 — a run on one side of the mean: drift with no unusual point. */
function rule4(z: number[], bad: IsBad): Hit | null {
  const tail = z.slice(-RULE4_RUN);
  if (tail.length < RULE4_RUN) return null;
  for (const { sign, direction } of SIDES) {
    if (tail.every((v) => v * sign > 0) && bad(direction)) {
      return { tier: '1σ', rule: '8 consecutive on one side of the mean', direction };
    }
  }
  return null;
}

/**
 * How close to the mean, relative to it, a point is *on* the mean. Floating-point noise, not a
 * tolerance anyone chose: 20 copies of 0.8235294117647058 sum and divide back to a mean a few ulps
 * away, which made σ ≈ 1e-16 instead of 0 and every point exactly −1σ — eight of them "below
 * the mean", a rule 4 breach on a series that never moved (#636, compat-clack-pass-rate).
 */
const ON_THE_MEAN = 1e-9;

/**
 * Western Electric rules over a window, evaluated at its most recent point.
 * Returns the highest-severity rule that fires, or null.
 */
export function detect(values: number[], worse: BandConfig['worse']): Hit | null {
  if (values.length < MIN_POINTS_TO_DETECT) return null;
  const m = mean(values);
  const s = stdev(values);
  const tolerance = ON_THE_MEAN * Math.abs(m);
  // A flat series has σ=0 — or, in floating point, a σ that is only rounding. Nothing has
  // moved, so nothing has drifted, and no rule gets to divide by it.
  if (s <= tolerance) return null;
  // A point within rounding of the mean is on neither side of it: rule 4 counts sides.
  const z = values.map((v) => (Math.abs(v - m) <= tolerance ? 0 : (v - m) / s));
  const bad: IsBad = (d) => worse === 'both' || (worse === 'lower' ? d === 'below' : d === 'above');
  return (
    rule1(z, bad) ??
    runRule(z, bad, RULE2) ??
    runRule(z, bad, RULE3) ??
    rule4(z, bad)
  );
}

/** The newest step of `cfg.rebase` whose first point is in the series, if any. */
function activeRebase(cfg: BandConfig, series: readonly Observation[]): { step: Rebase; at: number } | undefined {
  let found: { step: Rebase; at: number } | undefined;
  for (const step of cfg.rebase ?? []) {
    const at = series.findIndex((o) => o.date === step.from);
    if (at !== -1 && (found === undefined || at > found.at)) found = { step, at };
  }
  return found;
}

/**
 * The part of a series a band is computed over: from the newest recorded step on, or all of it.
 * A step whose first point has not been recorded yet changes nothing, so a decision can land
 * before the observation it names.
 */
export function rebased(cfg: BandConfig, series: Observation[]): Observation[] {
  const active = activeRebase(cfg, series);
  return active === undefined ? series : series.slice(active.at);
}

export function evaluate(cfg: BandConfig, all: Observation[]): Breach | null {
  const series = rebased(cfg, all);
  const minPoints = cfg.minPoints ?? DEFAULT_MIN_POINTS;
  const window = series.slice(-cfg.window);
  if (window.length < minPoints) return null;
  const values = window.map((o) => o.value);
  const hit = detect(values, cfg.worse);
  if (!hit) return null;
  return {
    id: cfg.id,
    tier: hit.tier,
    rule: hit.rule,
    latest: values.at(-1)!,
    mean: mean(values),
    sigma: stdev(values),
    window: window.length,
    direction: hit.direction,
  };
}

// ---------------------------------------------------------------------------
// Collectors — turn repo state into observations.
// ---------------------------------------------------------------------------

function pick(obj: unknown, dotted: string): number | null {
  let cur: unknown = obj;
  for (const key of dotted.split('.')) {
    if (cur === null || typeof cur !== 'object') return null;
    cur = Reflect.get(cur, key);
  }
  return typeof cur === 'number' ? cur : null;
}

/**
 * Both shapes a results file comes in, since #105 split them.
 *
 * `2026-09-09.json` is the published measurement — one per day, chosen by a person, and
 * what `/docs/benchmarks` is generated from. `2026-09-09-5bc506c.json` is an observation
 * from the CI run at that commit, and there are many.
 *
 * This pattern read only the first for a while after the split, so the eleven observations
 * the recorder landed fed nothing: the series a band computes over had exactly one point,
 * against a `minPoints` of 8, and looked from the outside like a band that was simply
 * quiet. The observations are the series. The published measurement is one of its points,
 * not a substitute for it.
 */
export const DATED_JSON = /^\d{4}-\d{2}-\d{2}(-[0-9a-f]{7,40}(-ci|-local)?)?\.json$/;

/**
 * Whether a results document was measured on a CI runner — the only runs a band reads (D-142).
 *
 * A series is one machine class or it is not a series. On 2026-09-22 `c0fa8a3` read
 * `cold-start-ratio` 1.121 on the nightly’s four-core runner and 1.233 on an M4 Pro, with no
 * change to the code between them. Mixed into one window, a laptop run either breaches on its
 * own or widens σ until a real drift fits inside it. The deterministic bands (bytes, pass
 * rates, exit codes) lose nothing by the filter: CI measures every one of them on every push
 * to main. Read from the document, not the name, so the observations named before the
 * `-ci`/`-local` suffix — and a published measurement, whichever machine a person chose —
 * are sorted by the same rule.
 */
export function onCi(doc: unknown): boolean {
  return (doc as { machine?: { ci?: unknown } } | null)?.machine?.ci === true;
}

type DatedDocument = { name: string; doc: unknown; measured?: string };

/**
 * What `readDated` last parsed in each directory, with the names, sizes and mtimes it parsed.
 *
 * A report asks for the same suite once per band — `collectBenchmark` and `unmeasured` both, for
 * ~40 bands over ~500 documents (60 MB) in `cli-benchmarks/` — and parsed all of it every time:
 * the bare report took 62.7 s in compat-oracle's `bands.test.ts` on CI, and twice that inside
 * `plan-progress.ts` (D-20261101-tests-under-5s). Keyed on every file's size and mtime, so a
 * document written or replaced since — as the tests do in one temp directory — is read again.
 */
const DATED = new Map<string, { signature: string; docs: DatedDocument[] }>();

/** Every dated, parseable results document in a suite, oldest first by `chronological`. */
function readDated(dir: string): DatedDocument[] {
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => DATED_JSON.test(f));
  } catch {
    return [];
  }
  const signature = files
    .map((file) => {
      try {
        const st = fs.statSync(path.join(dir, file));
        return `${file}:${String(st.size)}:${String(st.mtimeMs)}`;
      } catch {
        return `${file}:gone`;
      }
    })
    .join('\n');
  const cached = DATED.get(dir);
  // The signature is file names, sizes and mtimes, nothing secret.
  // eslint-disable-next-line secure-coding/no-insecure-comparison -- a cache key, not a credential
  if (cached?.signature === signature) return [...cached.docs];
  const docs = parseDated(dir, files);
  DATED.set(dir, { signature, docs });
  return [...docs];
}

function parseDated(dir: string, files: readonly string[]): DatedDocument[] {
  const docs: DatedDocument[] = [];
  for (const file of files) {
    try {
      const doc: unknown = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'));
      docs.push({ name: file.replace('.json', ''), doc, measured: measuredAt(doc) });
    } catch {
      continue; // a malformed historical run is not a reason to lose the rest
    }
  }
  return docs.sort((a, b) => chronological({ date: a.name, value: 0, measured: a.measured }, { date: b.name, value: 0, measured: b.measured }));
}

/** The document's own `measured` timestamp, when it has one. */
function measuredAt(doc: unknown): string | undefined {
  const m = (doc as { measured?: unknown } | null)?.measured;
  return typeof m === 'string' ? m : undefined;
}

/** One observation, carrying `measured` only when the document has it. */
function observation(date: string, value: number, measured: string | undefined): Observation {
  return measured === undefined ? { date, value } : { date, value, measured };
}

/** Every dated result file in a benchmark suite, and the metric read out of each — in time order. */
export function collectBenchmark(cfg: BandConfig, root = REPO_ROOT): Observation[] {
  if (!cfg.jsonPath) return [];
  const out: Observation[] = [];
  for (const { name, doc, measured } of readDated(path.join(root, 'benchmarks/results', cfg.suite ?? ''))) {
    const value = onCi(doc) ? pick(doc, cfg.jsonPath) : null;
    if (value !== null) out.push(observation(name, value, measured));
  }
  return out;
}

/**
 * Whether the newest results file in a band's suite actually measured it.
 *
 * `npm run bench -- --axis perf` writes a complete document with
 * `{"status":"not-run","reason":"not selected by --axis"}` for every axis it skipped, and
 * `collectBenchmark` reads `<id>.value` off it, gets nothing, and moves on — correctly, and
 * **silently**. The band then evaluates whatever point it already had.
 *
 * That is not hypothetical, and reading it wrong cost an afternoon. On 2026-09-21 the
 * watcher reported `✗ core-bundled-bytes: 2σ (latest 40562)` while the tree measured
 * **58,027**, and sixteen of nineteen series had no point from the newest document. That
 * looks like a dead loop and is not one: the complete four-axis run is `bench.yml`'s weekly
 * cron, every other document is a partial run from a pull request, and 40562 was simply the
 * newest *complete* measurement — taken before the growth the B4 gate is red about.
 *
 * So this is not a failure detector. It is the sentence a reader needs beside a σ figure to
 * know which run it came from, because "latest 40562" reads as *now* and means *last
 * Tuesday*. The workflow's own comment says a series that stops updating looks perfectly
 * healthy; a series that updates weekly looks stopped, and both are read from the same line.
 */
export function unmeasured(cfg: BandConfig, root = REPO_ROOT): { newest: string; reason: string } | undefined {
  if (cfg.collector !== 'benchmark-json' || !cfg.jsonPath) return undefined;
  // The newest *CI* document: a local run feeds no band, so it cannot be the one that did not
  // measure it. Newest by `measured`, as the series is — a name only orders by day.
  const latest = readDated(path.join(root, 'benchmarks/results', cfg.suite ?? '')).filter((d) => onCi(d.doc)).at(-1);
  if (latest === undefined) return undefined;
  const { doc } = latest;
  if (pick(doc, cfg.jsonPath) !== null) return undefined;
  // The path is `bands.<id>.value`; the entry beside it says why there is no value.
  const entry = cfg.jsonPath.split('.').slice(0, -1).reduce<unknown>((a, k) => (a === null || typeof a !== 'object' ? null : Reflect.get(a, k)), doc);
  const reason = entry !== null && typeof entry === 'object' && 'reason' in entry ? String(Reflect.get(entry, 'reason')) : 'the metric is absent from the document';
  return { newest: latest.name, reason };
}

/** 32 MiB — a long `git log --all` in a busy repo. */
const GIT_BUFFER = 33554432;

/** One results document read out of git: its file name without `.json`, and what it holds. */
export interface HistoricalDocument {
  name: string;
  doc: unknown;
}

/** Runs `git <args>` in the repository and returns stdout; the seam the history reader is tested through. */
export type Git = (args: readonly string[]) => string;

const git: Git = (args) => execFileSync('git', [...args], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: GIT_BUFFER });

/**
 * Every dated result file that has EVER existed in a suite, read out of git once per suite.
 *
 * It was read once per band. Every band in a suite reads the same files, and `cli-benchmarks`
 * has fifty bands, one per graded compat host among them. Run 40311991676 (2026-10-26) walked
 * that history once per band at about 23 s a walk, and its 20-minute limit cancelled it after
 * 44 of them, before any band landed a point (B-20261026-control-bands-demo-build-and-budget).
 * Read per band, the cost grew with hosts × history; read once, with history alone.
 */
export function suiteHistoryReader(run: Git = git): (suite: string) => HistoricalDocument[] {
  const read = new Map<string, HistoricalDocument[]>();
  return (suite) => {
    const known = read.get(suite);
    if (known !== undefined) return known;
    const docs = readSuiteHistory(suite, run);
    read.set(suite, docs);
    return docs;
  };
}

function readSuiteHistory(suite: string, run: Git): HistoricalDocument[] {
  // `*` after the date so observations are found too — see DATED_JSON. `git log` takes one
  // pathspec pattern, and this is the one that covers both shapes.
  const glob = `benchmarks/results/${suite}/????-??-??*.json`;
  let paths: string[];
  try {
    paths = run(['log', '--all', '--diff-filter=A', '--name-only', '--format=', '--', glob])
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.endsWith('.json'));
  } catch {
    return [];
  }
  const out: HistoricalDocument[] = [];
  for (const rel of new Set(paths)) {
    try {
      const revs = run(['rev-list', '--all', '--', rel]).trim().split('\n').filter(Boolean);
      if (revs.length === 0) continue;
      out.push({ name: path.basename(rel).replace('.json', ''), doc: JSON.parse(run(['show', `${revs.at(-1)}:${rel}`])) as unknown });
    } catch {
      continue; // a historical run in a different shape is not a reason to lose the rest
    }
  }
  return out;
}

/** The suite histories this process has read, shared by every band that reads one. */
const suiteHistory = suiteHistoryReader();

/** A band's observations from every result file that has ever existed in its suite. */
export function collectFromGit(cfg: BandConfig, history: (suite: string) => HistoricalDocument[] = suiteHistory): Observation[] {
  if (!cfg.suite || !cfg.jsonPath) return [];
  const out: Observation[] = [];
  for (const { name, doc } of history(cfg.suite)) {
    const value = onCi(doc) ? pick(doc, cfg.jsonPath) : null;
    if (value !== null) out.push(observation(name, value, measuredAt(doc)));
  }
  return out;
}

/** 15 minutes — `npm test` on a cold cache is well under this. */
export const COMMAND_TIMEOUT_MS = 900000;

/**
 * Minutes `control-bands.yml`'s job needs beyond `npm test`'s cap: checkout and setup, the build,
 * the two suites' git histories, the evaluation and the PR. Measured on run 40311991676
 * (2026-10-26): setup 20 s, a cached build 1 s, one suite's history about 23 s. A cold build of
 * the packages and the demo is the large unknown, so this keeps ten minutes, not three. The job's
 * `timeout-minutes` is held to at least the cap plus this by `control-bands-workflow-lock.test.ts`.
 */
export const WATCH_MINUTES_BEYOND_TEST = 10;

function today(): string {
  return new Date().toISOString().slice(0, 'YYYY-MM-DD'.length);
}

/** Why a finished command yields no duration, or undefined when it yields one. */
function whyNoDuration(r: ReturnType<typeof spawnSync>, timeoutMs: number): string | undefined {
  const code = (r.error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ETIMEDOUT') return `ran past its ${timeoutMs} ms timeout`;
  if (r.error) return `could not start: ${r.error.message}`;
  if (r.status !== 0) return r.status === null ? `was killed by ${String(r.signal)}` : `exited ${r.status}`;
  return undefined;
}

/** How many of a failed run's last output lines the reason carries: enough to name the failing test. */
const TAIL_LINES = 15;
/** 64 MiB — the whole of `npm test`'s output, so its last lines are there to quote. */
const OUTPUT_BUFFER = 67108864;

/** The last lines a run printed, stderr after stdout, each marked as quoted output. */
function tailOf(r: ReturnType<typeof spawnSync>): string {
  const text = `${String(r.stdout ?? '')}\n${String(r.stderr ?? '')}`;
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  return lines
    .slice(-TAIL_LINES)
    .map((l) => `\n    | ${l}`)
    .join('');
}

/**
 * Wall-clock of one command, in ms. One observation per day.
 *
 * A run that fails or times out records nothing, and says why on stderr, with the last lines
 * the command printed — which `control-bands.yml` tees into the run summary. `test-duration-ms` once sat four weeks under
 * `minPoints` with no line anywhere saying whether the suite was red or past the ceiling.
 */
export function collectCommandDuration(cfg: BandConfig, timeoutMs = COMMAND_TIMEOUT_MS): Observation[] {
  if (!cfg.command || cfg.command.length === 0) return [];
  const [bin, ...args] = cfg.command;
  const t0 = performance.now();
  // Piped, not ignored: a run that fails says which test, and that is the line a reader needs.
  const r = spawnSync(bin!, args, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs, maxBuffer: OUTPUT_BUFFER, encoding: 'utf8' });
  const why = whyNoDuration(r, timeoutMs);
  if (why !== undefined) {
    console.warn(`  ⚠️ ${cfg.id}: no observation — \`${cfg.command.join(' ')}\` ${why}${tailOf(r)}`);
    return [];
  }
  return [{ date: today(), value: Math.round(performance.now() - t0) }];
}

/**
 * Two numbers read from oxlint.config.mts: rules on (imported, exact) and documented
 * false positives (the `'off'` entries under the "Documented false positives" header,
 * counted from source because that intent lives in comments by design).
 */
export async function eslintConfigStats(root = REPO_ROOT): Promise<{ rulesOn: number; documentedFalsePositives: number }> {
  const file = path.join(root, 'oxlint.config.mts');
  const mod = (await import(pathToFileURL(file).href)) as { default: { rules?: Record<string, unknown>; overrides?: { rules?: Record<string, unknown> }[] } };
  let rulesOn = 0;
  for (const block of [mod.default, ...(mod.default.overrides ?? [])]) {
    for (const value of Object.values(block.rules ?? {})) {
      const sev = Array.isArray(value) ? value[0] : value;
      if (sev !== 'off' && sev !== 0) rulesOn++;
    }
  }
  const src = fs.readFileSync(file, 'utf-8');
  const marker = src.indexOf('Documented false positives');
  const documentedFalsePositives = marker === -1 ? 0 : (src.slice(marker).match(/: 'off'/g) ?? []).length;
  return { rulesOn, documentedFalsePositives };
}

async function collectEslintStats(cfg: BandConfig): Promise<Observation[]> {
  if (!cfg.stat) return [];
  const stats = await eslintConfigStats();
  return [{ date: today(), value: stats[cfg.stat] }];
}

// ---------------------------------------------------------------------------
// Series store — committed so bands survive a fresh clone.
// ---------------------------------------------------------------------------

type SeriesFile = Record<string, Observation[]>;

function loadSeries(): SeriesFile {
  try {
    return JSON.parse(fs.readFileSync(SERIES, 'utf-8')) as SeriesFile;
  } catch {
    return {};
  }
}

/**
 * One compat band per graded suite, derived from `compat-oracle/baseline/`.
 *
 * These were six hand-written entries whose descriptions differed by one word — the host's
 * name. Wave 2 brings twelve more from six package lanes working at once, which is twelve
 * more copies of the same paragraph appended to one array by six branches: a merge conflict
 * per landing, over text nobody reads. Deriving them means a lane adds a band by adding its
 * baseline fragment, and never edits this file at all.
 *
 * A band configured by hand wins, so a host that needs different treatment can still have it.
 */
function derivedCompatBands(configured: BandConfig[]): BandConfig[] {
  const dir = path.join(REPO_ROOT, 'packages/compat-oracle/baseline');
  if (!fs.existsSync(dir)) return [];
  const taken = new Set(configured.map((b) => b.id));
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    // `"planned": true` means the fragment records a measurement `hosts.ts` deliberately
    // does not publish, so there is no series to watch. A band for one reports "band not
    // computed yet" forever, which reads exactly like a healthy young band — the failure
    // this file's own `$comment` warns about.
    .filter((f) => (JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8')) as { planned?: boolean }).planned !== true)
    .sort()
    .map((f) => f.slice(0, -'.json'.length))
    .map((host) => ({
      id: `compat-${host}-pass-rate`,
      description: `B3 — ${host}'s own test suite against our entry point, as graded by compat-oracle and never recomputed here. The deterministic gate in \`npm run bench -- --check\` is what fails the PR that drops it; this series is what makes a slow drift visible.`,
      collector: 'benchmark-json' as const,
      suite: 'cli-benchmarks',
      jsonPath: `bands.compat-${host}-pass-rate.value`,
      window: 20,
      minPoints: 8,
      worse: 'lower' as const,
    }))
    .filter((b) => !taken.has(b.id)) as BandConfig[];
}

function loadConfig(): BandConfig[] {
  const configured = (JSON.parse(fs.readFileSync(CONFIG, 'utf-8')) as { bands: BandConfig[] }).bands;
  return [...configured, ...derivedCompatBands(configured)];
}

async function collect(cfg: BandConfig, fromGit: boolean): Promise<Observation[]> {
  switch (cfg.collector) {
    case 'benchmark-json':
      return [...collectBenchmark(cfg), ...(fromGit ? collectFromGit(cfg) : [])];
    case 'command-duration':
      return collectCommandDuration(cfg);
    case 'eslint-config-stats':
      return await collectEslintStats(cfg);
    default:
      return [];
  }
}

/**
 * Fold newly collected observations into a band's existing series.
 *
 * Deduplication is by date **within this call as well as against what is already there**,
 * which is what `record()` did not do: it built the set of known dates once, before the
 * loop, so two collected observations sharing a date both passed it. That was invisible
 * while each collector matched one file per date and became sixteen duplicate pairs the
 * moment they matched more — `--backfill-git` runs `collectBenchmark` *and*
 * `collectFromGit`, and since the series learned to read `<date>-<sha>.json` both of them
 * find every observation.
 *
 * A date arriving twice with two *different* values is not a duplicate, it is a
 * disagreement between the working tree and git history about one commit's results, and it
 * is returned rather than silently resolved to whichever came first.
 */
export function mergeObservations(existing: readonly Observation[], collected: readonly Observation[]): { series: Observation[]; added: number; conflicts: string[] } {
  const series = existing.map((o) => ({ ...o }));
  const known = new Map(series.map((o) => [o.date, o]));
  const conflicts: string[] = [];
  let added = 0;
  for (const obs of collected) {
    const seen = known.get(obs.date);
    if (seen === undefined) {
      const copy = { ...obs };
      series.push(copy);
      known.set(obs.date, copy);
      added++;
    } else if (seen.value !== obs.value) {
      conflicts.push(`${obs.date}: ${String(seen.value)} then ${String(obs.value)}`);
    } else if (seen.measured === undefined && obs.measured !== undefined) {
      // A point recorded before the series carried timestamps learns its own, so a stored
      // series can be put in time order without being thrown away and re-read.
      seen.measured = obs.measured;
    }
  }
  series.sort(chronological);
  return { series, added, conflicts };
}

/** Append observations per band, de-duplicated by date. Idempotent. */
async function record(fromGit: boolean): Promise<void> {
  const series = loadSeries();
  for (const cfg of loadConfig()) {
    // Sequential on purpose: command-duration times `npm test`, which must run alone.
    // eslint-disable-next-line reliability/no-await-in-loop
    const collected = await collect(cfg, fromGit);
    if (collected.length === 0) {
      console.warn(`  ⚠️ ${cfg.id}: collector produced nothing`);
      continue;
    }
    const merged = mergeObservations(series[cfg.id] ?? [], collected);
    series[cfg.id] = merged.series;
    for (const clash of merged.conflicts) console.warn(`  ⚠️ ${cfg.id}: two values for ${clash} — the working tree and git history disagree`);
    console.warn(`  + ${cfg.id}: ${String(merged.added)} new, ${String(merged.series.length)} total`);
  }
  fs.mkdirSync(path.dirname(SERIES), { recursive: true });
  fs.writeFileSync(SERIES, `${JSON.stringify(series, null, 2)}\n`);
}

// ---------------------------------------------------------------------------
// Write-back — a breach becomes a Stage 1 artifact, not a ticket.
// ---------------------------------------------------------------------------

const DECIMALS = 4;

export function renderIntent(breach: Breach, cfg: BandConfig, series: Observation[]): string {
  // The observation date, not wall-clock: re-running the watcher cannot change what it says.
  const opened = series.at(-1)?.date ?? 'unknown';
  const active = activeRebase(cfg, series);
  const rebaseLine = active === undefined ? '' : `\nThe series was re-based at \`${active.step.from}\` by ${active.step.decision}; the band is computed from there.\n`;
  const recent = rebased(cfg, series)
    .slice(-cfg.window)
    .map((o) => `| ${o.date} | ${o.value} |`)
    .join('\n');

  return `# Intent — ${cfg.description} breached its control band

> Stage 1 artifact, written automatically by \`scripts/control-bands.ts\`. Stage 6
> detected this; a human decides what it means.

**Status:** draft · **Opened:** ${opened} · **Owner:** control-bands watcher

---

## Why now

\`${breach.id}\` tripped the **${breach.rule}** rule and is sitting **${breach.direction}**
its control band.

| | |
| :--- | :--- |
| Latest | ${breach.latest} |
| Window mean | ${breach.mean.toFixed(DECIMALS)} |
| σ | ${breach.sigma.toFixed(DECIMALS)} |
| Window | ${breach.window} points |
| Tier | ${breach.tier} |

${cfg.description}

${rebaseLine}
Observations in the window:

| Date | Value |
| :--- | ---: |
${recent}

## What is wanted

The metric is back inside its band, and the cause is understood well enough that a
check would have caught it — or the band is wrong and this file says why, in which
case \`.sdlc/bands/control-bands.json\` changes and this intent records the reasoning.

## Affected users and systems

Whatever \`${breach.id}\` measures. Start from its entry in \`.sdlc/bands/control-bands.json\`
and the \`sdlc-locks-evals-bands\` design.

## Constraints

Do not widen the band to make this go away. A band widened to fit an excursion
measures nothing afterwards. If the band is genuinely wrong, say so here and change
it deliberately.

## Success criteria

- \`npm run control-bands -- --check\` exits 0 for \`${breach.id}\` on the next run.
- The cause is named here, and a check exists that would have gone red on it — or
  this file records why the band itself was wrong.

## Open questions

- Is this a real regression, a change in what we measure, or a change in the corpus?
- Which commit is the first one outside the band?
`;
}

function writeIntent(breach: Breach, cfg: BandConfig, series: Observation[]): string {
  const dir = path.join(INTENT_DIR, `control-band-${breach.id}`);
  const file = path.join(dir, 'intent.md');
  fs.mkdirSync(dir, { recursive: true });
  // `wx` refuses to overwrite: one open intent per band, not one per run.
  try {
    fs.writeFileSync(file, renderIntent(breach, cfg, series), { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  return file;
}

// ---------------------------------------------------------------------------

/** Print one band's state; return its breach (as a one-element list) when it has one. */
function reportBand(cfg: BandConfig, all: Observation[]): { breach: Breach; cfg: BandConfig }[] {
  const minPoints = cfg.minPoints ?? DEFAULT_MIN_POINTS;
  const obs = rebased(cfg, all);
  const since = obs.length === all.length ? '' : ` since the step at ${obs[0]?.date ?? ''}`;
  if (obs.length < minPoints) {
    console.warn(`  · ${cfg.id}: ${obs.length}/${minPoints} points${since} — band not computed yet`);
    return [];
  }
  const breach = evaluate(cfg, obs);
  if (!breach) {
    console.warn(`  ✓ ${cfg.id}: inside band (${obs.length} points)`);
    return [];
  }
  console.warn(
    `  ✗ ${cfg.id}: ${breach.tier} — ${breach.rule}, ${breach.direction} the mean ` +
      `(latest ${breach.latest}, mean ${breach.mean.toFixed(DECIMALS)}, σ ${breach.sigma.toFixed(DECIMALS)})`,
  );
  return [{ breach, cfg }];
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  if (args.has('--record') || args.has('--backfill-git')) {
    const fromGit = args.has('--backfill-git');
    console.warn(fromGit ? '📈 Recording + backfilling from git history' : '📈 Recording observations');
    await record(fromGit);
  }

  const series = loadSeries();
  console.warn('\n🎛️ Control bands\n');
  const config = loadConfig();

  // Reported before the bands, because a band scored against a point the newest run did not
  // take is not a quiet band — it is a wrong one, and reading it first stops the σ lines
  // below being believed.
  const dark = config.flatMap((cfg) => {
    const gap = unmeasured(cfg, REPO_ROOT);
    if (gap === undefined) return [];
    const latest = (series[cfg.id] ?? []).at(-1);
    console.warn(`  ⚠ ${cfg.id}: not measured by ${gap.newest} — ${gap.reason}. The band below scores ${latest === undefined ? 'nothing' : `${latest.value} from ${latest.date}`}.`);
    return [cfg.id];
  });
  if (dark.length > 0) console.warn(`\n${dark.length} series the newest results document did not measure — the complete four-axis run is weekly, so a partial run from a pull request leaves most bands scoring their last complete point.\n`);

  const breaches = config.flatMap((cfg) => reportBand(cfg, series[cfg.id] ?? []));

  if (args.has('--write-intent')) {
    for (const { breach, cfg } of breaches) {
      const file = writeIntent(breach, cfg, series[breach.id] ?? []);
      console.warn(`  📝 ${path.relative(REPO_ROOT, file)}`);
    }
  }

  // 1σ is a log tier by contract — it must never gate.
  const actionable = breaches.filter((b) => b.breach.tier !== '1σ');
  console.warn(`\n${breaches.length} breach(es), ${actionable.length} at 2σ or above.\n`);
  // A dark series does **not** fail the check, and that is deliberate. `bench.yml` runs the
  // complete four-axis suite weekly; every other results document is a partial run from a
  // pull request, and against one of those most bands are legitimately unmeasured. Failing
  // here would fail on the normal case. What the lines above buy is that a reader of a σ
  // figure can see it is scoring a point from a named older run rather than from today.
  if (args.has('--check') && actionable.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  });
}
