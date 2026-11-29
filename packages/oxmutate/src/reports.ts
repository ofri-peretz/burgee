/**
 * The three readers of a run: Stryker's JSON report (dashboards, the HTML elements, burgee's
 * ratchet), SARIF 2.1.0 (code scanning annotates the pull request), and a terminal summary that
 * ends with what to do next.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { IGNORE_STATIC_REASON, STATIC_BUDGET_REASON } from './config.js';
import type { MutantResult, RunResult } from './coordinator.js';
import { formatBytes } from './memory.js';

/** The package's own version, read from its manifest so `--version` and the reports never drift from it. */
// Stryker disable next-line StringLiteral: with no encoding readFileSync returns a Buffer, which JSON.parse reads as the same UTF-8 text
export const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

/** A replacement longer than this is cut, in the SARIF message and in the terminal list. */
const REPLACEMENT_WIDTH = 60;
const ELLIPSIS = '...';
const MS_PER_S = 1000;
/** Survivors the terminal summary lists before it says how many it left out. */
const DEFAULT_SURVIVORS_SHOWN = 10;

/** `mutation-testing-report-schema` 2, the format Stryker writes (`jsonReporter`). */
export function strykerReport(r: RunResult): object {
  // A Map, made an object by `fromEntries`: the keys are source file names, and
  // `files['__proto__'] = …` on a plain object would set its prototype instead of adding a file.
  const files = new Map<string, { language: string; source: string; mutants: object[] }>();
  for (const [file, source] of Object.entries(r.sources)) {
    const mutants = r.mutants.filter((m) => m.file === file);
    if (!mutants.length) continue;
    files.set(file, {
      language: /\.(ts|tsx|mts|cts)$/.test(file) ? 'typescript' : 'javascript',
      source,
      mutants: mutants.map((m) => ({
        id: m.id,
        mutatorName: m.mutatorName,
        replacement: m.replacement,
        location: { start: m.start, end: m.end },
        status: m.status,
        statusReason: m.statusReason,
        coveredBy: m.coveredBy,
        killedBy: m.killedBy,
        testsCompleted: m.testsCompleted,
        static: m.static ?? false,
      })),
    });
  }
  const testFiles = new Map<string, { tests: { id: string; name: string }[] }>();
  for (const t of r.tests) {
    // Forward slashes on every OS, as Stryker's report keys its files.
    const file = path.relative(r.root, t.file).split(path.sep).join('/');
    // Stryker disable next-line OptionalChaining: the get after a set always finds the entry; `?.` is only for the type
    (testFiles.get(file) ?? testFiles.set(file, { tests: [] }).get(file))?.tests.push({ id: t.id, name: t.name });
  }
  return {
    schemaVersion: '2',
    thresholds: { high: r.options.thresholds.high, low: r.options.thresholds.low },
    projectRoot: r.root,
    files: Object.fromEntries(files),
    testFiles: Object.fromEntries(testFiles),
    framework: { name: 'oxmutate', version: VERSION, branding: { homepageUrl: 'https://www.npmjs.com/package/oxmutate' } },
    'x-oxmutate': { stats: r.stats, score: r.score, unusedConfig: r.options.unused, frozenOracle: r.frozen, specOracles: r.spec },
  };
}

/** SARIF 2.1.0: one result per surviving or uncovered mutant, fingerprinted by stable id. */
export function sarifReport(r: RunResult): object {
  const reported = r.mutants.filter((m) => m.status === 'Survived' || m.status === 'NoCoverage');
  const rules = [...new Set(reported.map((m) => m.mutatorName))].sort();
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'oxmutate',
            version: VERSION,
            informationUri: 'https://www.npmjs.com/package/oxmutate',
            rules: rules.map((id) => ({
              id,
              name: id,
              shortDescription: { text: `${id} mutant no test detected` },
              helpUri: 'https://stryker-mutator.io/docs/mutation-testing-elements/supported-mutators/',
              defaultConfiguration: { level: 'warning' },
            })),
          },
        },
        results: reported.map((m) => ({
          ruleId: m.mutatorName,
          ruleIndex: rules.indexOf(m.mutatorName),
          level: m.status === 'Survived' ? 'warning' : 'note',
          message: { text: describe(m) },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: m.file },
                region: { startLine: m.start.line, startColumn: m.start.column, endLine: m.end.line, endColumn: m.end.column },
              },
            },
          ],
          partialFingerprints: { mutationId: m.id },
          properties: { status: m.status, replacement: m.replacement, coveredBy: m.coveredBy.length },
        })),
      },
    ],
  };
}

export function describe(m: MutantResult): string {
  const change = m.replacement.length > REPLACEMENT_WIDTH ? `${m.replacement.slice(0, REPLACEMENT_WIDTH - ELLIPSIS.length)}${ELLIPSIS}` : m.replacement;
  if (m.status === 'NoCoverage') return `No test reaches this code: changing it to \`${change}\` (${m.mutatorName}) would go unnoticed. fix: add a test that executes ${m.file}:${String(m.start.line)}.`;
  return `${String(m.coveredBy.length)} test(s) run this code, and all still pass when it becomes \`${change}\` (${m.mutatorName}). fix: assert the behaviour this line decides.`;
}

/** What the run had to correct, one phrase per kind of correction that happened. */
function corrections(s: RunResult['stats']): string[] {
  return [
    s.watchdogKills && `${String(s.watchdogKills)} runaway(s) stopped`,
    s.deadlocks && `${String(s.deadlocks)} deadlock(s) called by their worker`,
    s.diskWrites && `${String(s.diskWrites)} write(s) outside the sandbox put back, their units re-run${s.diskWritePaths.length ? ` (${s.diskWritePaths.join(', ')}; if the tests themselves write there, have git ignore it)` : ''}`,
    s.pollutionRestarts && `${String(s.pollutionRestarts)} polluted context(s) restarted (in ${String(s.canaryFiles)} file(s))`,
    s.pollutionRecovered && `${String(s.pollutionRecovered)} polluted context(s) recovered in the worker, with no restart`,
    s.flakyMutants && `${String(s.flakyMutants)} flaky verdict(s)`,
    s.survivorsOverturned && `${String(s.survivorsOverturned)} survivor(s) killed by a whole-file re-run`,
    s.timeoutsOverturned && `${String(s.timeoutsOverturned)} timeout(s) that finished given 3x the time`,
    s.compileErrors && `${String(s.compileErrors)} survivor(s) that do not type-check, out of the score`,
    s.staticAuditDisagreed && `${String(s.staticAuditDisagreed)} kill(s) a static group hid, found by the audit`,
    s.reused && `${String(s.reused)} verdict(s) reused${s.auditSampled ? ` (${String(s.auditSampled)} audited, ${String(s.auditDisagreed)} disagreeing)` : ''}`,
    s.crashes && `${String(s.crashes)} worker crash(es)`,
  ].filter((c): c is string => Boolean(c));
}

/** One line per spec oracle: its F metrics (metrics.md §6). */
function specLines(r: RunResult): string[] {
  return (r.spec ?? []).map(
    (o) => `  spec ${o.name} (${o.backend}, ${String(o.traces)} traces): kills ${o.specKillShare.toFixed(1)}% of ${String(o.modelled)} modelled mutants, reaches ${o.mappingCoverage.toFixed(1)}%; ${String(o.testSpecGap.length)} test-spec gap(s), ${String(o.specEscapes.length)} escape(s)`,
  );
}

/** The frozen oracle's line, when the change edited tests. */
function frozenLine(r: RunResult): string[] {
  const f = r.frozen;
  if (!f?.changedTests.length) return [];
  const sign = f.delta >= 0 ? '+' : '';
  return [`  frozen oracle vs ${f.base}: ${f.headScore.toFixed(2)}% with the change's tests, ${f.baseScore.toFixed(2)}% with the base's (${sign}${f.delta.toFixed(2)}), ${String(f.weakened.length)} mutant(s) the change stopped detecting`];
}

/** The terminal summary: the score, what to look at first, what the run corrected. */
/** The share of a run's wall time past which the static phase is worth pointing at. */
const STATIC_SHARE_WORTH_SAYING = 0.5;
const PERCENT = 100;

/**
 * What the static phase cost, or what `ignoreStatic` left out. A static mutant is decided by
 * re-evaluating its module for every test file that loads it, and on a file of import-time data
 * that is most of a run: 80% of compat-oracle's on 2026-11-05. Stryker skips them with the same key.
 */
function staticLine(r: RunResult): string[] {
  const statics = r.mutants.filter((m) => m.static);
  if (statics.length === 0) return [];
  const ignored = statics.filter((m) => m.statusReason === IGNORE_STATIC_REASON).length;
  if (ignored > 0) return [`  static mutants: ${String(ignored)} ignored (ignoreStatic), not scored`];
  const share = r.stats.wallMs > 0 ? r.stats.staticMs / r.stats.wallMs : 0;
  const unspent = statics.filter((m) => m.statusReason === STATIC_BUDGET_REASON).length;
  if (unspent > 0) return [`  static mutants: ${String(statics.length - unspent)} decided in ${(r.stats.staticMs / MS_PER_S).toFixed(1)} s, ${String(unspent)} left undecided when the static budget ran out, not scored`];
  const hint = share >= STATIC_SHARE_WORTH_SAYING ? '; --ignore-static skips them, and the score then leaves them out' : '';
  return [`  static mutants: ${String(statics.length)} decided in ${(r.stats.staticMs / MS_PER_S).toFixed(1)} s, ${(share * PERCENT).toFixed(0)}% of the run${hint}`];
}

/** What the servers gave back while the run went on: recycled past their memory ceiling, closed for sitting idle. */
function serverLines(s: RunResult['stats']): string[] {
  const lines: string[] = [];
  const ceiling = s.workerMemoryCeiling;
  if (ceiling !== undefined && s.serversRecycled > 0) lines.push(`  memory: ${String(s.serversRecycled)} server(s) recycled past ${formatBytes(ceiling)} each (resources.workerMemoryLimit); the most one held was ${formatBytes(s.workerRssPeak)}`);
  if (s.serversReleased > 0) lines.push(`  servers: ${String(s.serversSpawned)} started, ${String(s.serversReleased)} closed for sitting idle (resources.workerIdleTimeout)`);
  return lines;
}

/**
 * What the warm and isolated phases were made of, when they ran: how much of the warm servers' time
 * was inside a test run, and what sent each mutant to an isolated run.
 */
function whereItWent(r: RunResult): string[] {
  const s = r.stats;
  const lines: string[] = [];
  if (s.warmUnitMs > 0) lines.push(`  warm servers ran ${(s.warmUnitMs / MS_PER_S).toFixed(1)} s, ${(s.warmArmedMs / MS_PER_S).toFixed(1)} s of it inside test runs`);
  lines.push(...staticLine(r));
  if (s.heldByLoadMs > 0) lines.push(`  governor: unit starts held ${String(Math.round(s.heldByLoadMs / MS_PER_S))} s while the machine was past resources.maxLoad`);
  if (s.watchdogGraced > 0) lines.push(`  watchdog: ${String(s.watchdogGraced)} blocked run(s) given 3x their budget in place, not a server restart`);
  lines.push(...serverLines(s));
  const sr = s.staticReaders;
  if (sr && sr.mutants > 0) {
    const ratio = sr.readerTests > 0 ? `, ${(sr.loaderTests / sr.readerTests).toFixed(1)}x fewer` : '';
    const inUse = sr.auditSampled !== undefined;
    const how = inUse ? `in use, ${String(sr.auditSampled)} survivor(s) audited in every loader, ${String(sr.auditDisagreed ?? 0)} disagreed` : 'report only';
    lines.push(`  static readers: ${String(sr.mutants)} static mutants ${inUse ? 'ran' : 'would run'} ${String(sr.readerTests)} tests where their value is read, against ${String(sr.loaderTests)} in every file that loads them${ratio}; ${String(sr.fellBack)} kept every loader (${how}, ${(sr.dryRunMs / MS_PER_S).toFixed(1)} s)`);
  }
  const c = s.isolatedByCause;
  const causes = [`static ${String(c.static)}`, `stopped ${String(c.stopped)}`, `unfinished ${String(c.unfinished)}`, `re-run ${String(c.rerun)}`, `crashed ${String(c.crashed)}`, `survivors confirmed ${String(c.confirm)}`, `flaky ${String(c.flaky)}`];
  if (s.isolatedRuns > 0) lines.push(`  isolated runs: ${causes.join(' · ')}`);
  if (s.confirmLive > 0) lines.push(`  survivors confirmed in a live worker: ${String(s.confirmLive)}, with no fresh worker each`);
  return lines;
}

export function textSummary(r: RunResult, opts: { survivors?: number } = {}): string {
  const count = (s: string): number => r.mutants.filter((m) => m.status === s).length;
  const s = r.stats;
  if (r.dryRunOnly) {
    const covered = r.mutants.filter((m) => m.static || m.coveredBy.length > 0).length;
    return `oxmutate ${VERSION}: dry run only, ${(s.wallMs / MS_PER_S).toFixed(1)} s\n  ${String(r.tests.length)} tests passed with every mutant compiled in and none active; ${String(covered)} of ${String(r.mutants.length)} mutants are reached by a test\n`;
  }
  const lines = [
    `oxmutate ${VERSION}: ${String(r.mutants.length)} mutants in ${String(s.files)} files, ${(s.wallMs / MS_PER_S).toFixed(1)} s`,
    // No mutant scored (all in error, or none to run): a percentage over nothing would read 100% (burgee#1923).
    r.score.total === 0 ? '  mutation score n/a: no mutant was scored' : `  mutation score ${r.score.mutationScore.toFixed(2)}% (covered ${r.score.covered.toFixed(2)}%)`,
    `  killed ${String(count('Killed'))} · timeout ${String(count('Timeout'))} · survived ${String(count('Survived'))} · no coverage ${String(count('NoCoverage'))} · ignored ${String(count('Ignored'))} · errors ${String(count('RuntimeError') + count('CompileError'))}`,
    `  instrument ${s.instrumentMs.toFixed(0)} ms · dry run ${(s.dryRunMs / MS_PER_S).toFixed(1)} s${s.dryReuse?.kept ? ` (${String(s.dryReuse.kept)} test files kept)` : ''} · mutants ${(s.mutationMs / MS_PER_S).toFixed(1)} s · static ${(s.staticMs / MS_PER_S).toFixed(1)} s · isolated ${(s.isolatedMs / MS_PER_S).toFixed(1)} s`,
  ];
  const corrected = corrections(s);
  if (corrected.length) lines.push(`  corrected: ${corrected.join(' · ')}`);
  lines.push(...whereItWent(r));
  lines.push(...frozenLine(r));
  lines.push(...specLines(r));
  const survivors = r.mutants.filter((m) => m.status === 'Survived' || m.status === 'NoCoverage');
  const limit = opts.survivors ?? DEFAULT_SURVIVORS_SHOWN;
  if (survivors.length) {
    lines.push('', `Survivors (${String(survivors.length)}${survivors.length > limit ? `, first ${String(limit)}` : ''}):`);
    for (const m of survivors.slice(0, limit)) lines.push(`  ${m.file}:${String(m.start.line)}:${String(m.start.column)}  ${m.mutatorName}  → ${m.replacement.replace(/\s+/g, ' ').slice(0, REPLACEMENT_WIDTH)}${m.flaky ? '  (flaky)' : ''}`);
    lines.push('', 'fix: run `oxmutate survivors --json` to hand the list to an agent, or kill the first one above with a test.');
  }
  if (r.options.unused.length && r.options.warnUnused) lines.push('', `Config keys not used: ${r.options.unused.map((u) => u.key).join(', ')} (see the JSON report for why)`);
  return `${lines.join('\n')}\n`;
}

/** The web component Stryker's HTML report renders with, at the version Stryker 10.0.0 ships. */
const ELEMENTS = 'mutation-testing-elements/dist/mutation-test-elements.js';
const ELEMENTS_CDN = 'https://cdn.jsdelivr.net/npm/mutation-testing-elements@3.8.4/dist/mutation-test-elements.js';
/** sha384 of that file, the same bytes as the npm tarball's (both measured 2026-10-27). */
const ELEMENTS_SRI = 'sha384-xebNisAYQHHbrYIm991U9KOZ96oO+vRACR8kd+zHzWkU3pcRuigrsI7XS2tj3rqq';

/**
 * Stryker's HTML report: the JSON report rendered by `mutation-testing-elements`. The component is
 * inlined from the project's own install when it has one (Stryker brings it), so the page works
 * offline as Stryker's does; otherwise the page loads that exact version from a CDN. oxmutate does
 * not depend on it.
 */
export function htmlReport(r: RunResult): string {
  let script: string;
  try {
    const elements = createRequire(path.join(r.root, 'package.json')).resolve(ELEMENTS);
    // Stryker disable next-line StringLiteral: without an encoding readFileSync returns a Buffer, which the template turns into the same UTF-8 text
    const component = readFileSync(elements, 'utf8');
    script = `<script>${component}</script>`;
  } catch {
    script = `<script src="${ELEMENTS_CDN}" integrity="${ELEMENTS_SRI}" crossorigin="anonymous"></script>`;
  }
  // `<` as \u003c: still the same JSON, and no `</script>` inside a source file can end the tag.
  const report = JSON.stringify(strykerReport(r)).replaceAll('<', '\\u003c');
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>oxmutate report</title>
  ${script}
</head>
<body>
  <mutation-test-report-app titlePostfix="oxmutate">Your browser does not support custom elements.</mutation-test-report-app>
  <script>
    const app = document.querySelector('mutation-test-report-app');
    app.report = ${report};
    const theme = () => { document.body.style.backgroundColor = app.themeBackgroundColor; };
    app.addEventListener('theme-changed', theme);
    theme();
  </script>
</body>
</html>
`;
}

export function writeReports(r: RunResult): string[] {
  if (r.dryRunOnly) return [];
  const written: string[] = [];
  const write = (file: string, body: object | string): void => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body, null, 2));
    written.push(file);
  };
  if (r.options.reporters.includes('json')) write(r.options.jsonReport, strykerReport(r));
  if (r.options.reporters.includes('sarif')) write(r.options.sarifReport, sarifReport(r));
  if (r.options.reporters.includes('html')) write(r.options.htmlReport, htmlReport(r));
  return written;
}
