/**
 * pass^k per check from CI re-runs (replz-scorecard intent, step 2). A run whose last attempt passed
 * shows its check failing and then passing on the same commit: every attempt before the passing one
 * is a failure on code that passes. Per check, the pass rate on that code is runs over attempts, and
 * pass^k (Anthropic's "Demystifying evals for AI agents") is that rate to the k: the chance k runs
 * in a row all pass. A run that never passed is left out, since its failures may be a real bug.
 * An attempt that waited for approval (`action_required`, a first-time or bot contributor's run)
 * never ran, so it is not a failure: `waitQueries` reads each earlier attempt's conclusion.
 *
 * The runs come from `gh api`, called by the command, as `mine` reads review comments.
 */
import { type Measure } from './scorecard.js';

/** One completed workflow run, as the `gh api` queries in `runQueries` print it. */
export interface CiRun {
  /** The run's id, for reading its earlier attempts. */
  readonly id?: number;
  /** The workflow file, `.github/workflows/<name>.yml`: stable where a run's display name is not. */
  readonly workflow: string;
  readonly attempt: number;
  readonly conclusion: string | null;
  /** Earlier attempts that waited for approval and never ran: not failures. */
  readonly waited?: number;
  /** Failed before any job started (started and ended at once), as GitHub fails a workflow file it cannot read. */
  readonly unread?: boolean;
}

/** One check's green runs. */
export interface CheckRuns {
  readonly workflow: string;
  readonly runs: number;
  readonly attempts: number;
  /** Attempts past the first, on runs that passed. */
  readonly reruns: number;
  readonly passK: number;
}

/** Three runs in a row: the pass^3 a merge queue or a re-run budget is weighed against. */
export const PASS_K = 3;

/** GitHub lists at most 1,000 runs for a filtered query; three hours holds burgee's busiest days. */
export const SLICE_HOURS = 3;
const API_CAP = 1000;
const HOUR = 3_600_000;
const SECOND = 1000;

const stamp = (at: number): string => `${new Date(at).toISOString().slice(0, 'yyyy-mm-ddThh:mm:ss'.length)}Z`;

/** The `gh api` calls that list every completed run created from `since` (a date) to `now`. */
export const runQueries = (slug: string, since: string, now: Date): readonly (readonly string[])[] => {
  const queries: string[][] = [];
  for (let start = Date.parse(`${since}T00:00:00Z`); start <= now.getTime(); start += SLICE_HOURS * HOUR) {
    const range = `${stamp(start)}..${stamp(start + SLICE_HOURS * HOUR - SECOND)}`;
    queries.push(['api', '--paginate', `repos/${slug}/actions/runs?per_page=100&status=completed&created=${range}`, '--jq', '.workflow_runs[] | {id, workflow: .path, attempt: .run_attempt, conclusion, unread: (.conclusion == "failure" and .run_started_at == .updated_at)}']);
  }
  return queries;
};

/** An attempt GitHub held for approval: it never ran, so it says nothing about a flake. */
export const WAITED = 'action_required';

/** The `gh api` calls that read the conclusion of each attempt before a green run's last one. */
export const waitQueries = (slug: string, run: CiRun): readonly (readonly string[])[] =>
  run.id === undefined || run.conclusion !== 'success'
    ? []
    : Array.from({ length: run.attempt - 1 }, (_, index) => ['api', `repos/${slug}/actions/runs/${String(run.id)}/attempts/${String(index + 1)}`, '--jq', '.conclusion']);

/** The lines one query printed, one JSON run each; a slice at the API cap has lost runs, so it throws. */
export const parseRuns = (lines: string, query = 'a runs query'): CiRun[] => {
  const runs = lines
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as CiRun);
  if (runs.length >= API_CAP) throw new Error(`${query} returned ${String(runs.length)} runs, the most the API lists. fix: read a shorter window (--days), or lower SLICE_HOURS in replz`);
  return runs;
};

/** Rates keep three decimals, as the scorecard's do. */
const PRECISION = 1000;
const round = (value: number): number => Math.round(value * PRECISION) / PRECISION;

/** Each check's pass^k on its green runs, the least reliable first. */
export const passK = (runs: readonly CiRun[], k = PASS_K): CheckRuns[] => {
  const by = new Map<string, { runs: number; attempts: number }>();
  for (const run of runs.filter((found) => found.conclusion === 'success')) {
    const entry = by.get(run.workflow) ?? { runs: 0, attempts: 0 };
    by.set(run.workflow, { runs: entry.runs + 1, attempts: entry.attempts + run.attempt - (run.waited ?? 0) });
  }
  return [...by.entries()]
    .map(([workflow, { runs: count, attempts }]) => ({ workflow, runs: count, attempts, reruns: attempts - count, passK: round((count / attempts) ** k) }))
    .sort((a, b) => a.passK - b.passK || a.workflow.localeCompare(b.workflow));
};

/** How many checks a line names before it counts the rest. */
const LIST = 5;

/** One check's runs that ran to an end, and how many of them ended red. */
export interface CheckFiring {
  readonly workflow: string;
  /** Runs whose last attempt passed or failed. */
  readonly runs: number;
  /** Runs whose last attempt failed: each a time the check stopped a change. */
  readonly failed: number;
  /** Runs GitHub failed before any job started: the check never ran, so they are in neither count. */
  readonly unread: number;
}

/** The conclusions of a run that ran its check to an end. */
const ENDED: ReadonlySet<string | null> = new Set(['success', 'failure']);

/**
 * How often each check fired: the runs it ended red, the most first. A check that never fails in
 * the window catches nothing there, so it is the one to prove (break what it guards) or prune.
 */
export const firing = (runs: readonly CiRun[]): CheckFiring[] => {
  const by = new Map<string, { runs: number; failed: number; unread: number }>();
  for (const run of runs.filter((found) => ENDED.has(found.conclusion))) {
    const entry = by.get(run.workflow) ?? { runs: 0, failed: 0, unread: 0 };
    const unread = run.unread === true ? 1 : 0;
    const failed = run.conclusion === 'failure' ? 1 - unread : 0;
    by.set(run.workflow, { runs: entry.runs + 1 - unread, failed: entry.failed + failed, unread: entry.unread + unread });
  }
  return [...by.entries()].map(([workflow, counts]) => ({ workflow, ...counts })).sort((a, b) => b.failed - a.failed || a.workflow.localeCompare(b.workflow));
};

/** The scorecard's lines for `firing`, after a blank line: each check as failed / ran, then the ones that never failed. */
export const firingText = (checks: readonly CheckFiring[]): string[] => {
  if (checks.length === 0) return [];
  const lines = ['', 'CI checks in the window (failed / ran):', ...checks.map((check) => `  ${check.workflow}: ${String(check.failed)} / ${String(check.runs)}${check.unread > 0 ? `, ${String(check.unread)} never started` : ''}`)];
  const unread = checks.filter((check) => check.unread > 0).map((check) => check.workflow);
  if (unread.length > 0) lines.push(`never started (GitHub failed the run before any job, as it does for a workflow file it cannot read): ${unread.join(', ')}. next: fix the file; \`actionlint\` names the error`);
  const silent = checks.filter((check) => check.failed === 0 && check.runs > 0).map((check) => check.workflow);
  const rest = silent.length > LIST ? ` and ${String(silent.length - LIST)} more` : '';
  if (silent.length > 0) lines.push(`never failed in the window: ${silent.slice(0, LIST).join(', ')}${rest}. next: prove each can fail (break what it guards and watch it go red), or drop it`);
  return lines;
};

const reruns = (count: number): string => `${String(count)} re-run${count === 1 ? '' : 's'}`;

/** The scorecard's pass^k: every green run together, with the checks that needed a re-run as its next step. */
export const passKMeasure = (checks: readonly CheckRuns[] | undefined, k = PASS_K): Measure => {
  if (checks === undefined) return { value: null, of: 'CI not read', next: 'run `replz scorecard --ci` to read the CI runs and their re-runs through gh' };
  const runs = checks.reduce((sum, check) => sum + check.runs, 0);
  const attempts = checks.reduce((sum, check) => sum + check.attempts, 0);
  if (runs === 0) return { value: null, of: '0 green CI runs', next: 'no green CI run in the window: nothing to score' };
  const flaky = checks.filter((check) => check.reruns > 0);
  const named = flaky.slice(0, LIST).map((check) => `${check.workflow} (${reruns(check.reruns)})`);
  const rest = flaky.length > LIST ? ` and ${String(flaky.length - LIST)} more` : '';
  return {
    value: round((runs / attempts) ** k),
    of: `${reruns(attempts - runs)} across ${String(runs)} green CI runs (${String(attempts)} attempts)`,
    next: flaky.length === 0 ? 'no check needed a re-run: keep the checks' : `find why each fails and then passes on the same commit, and fix the test or the runner: ${named.join(', ')}${rest}`,
  };
};
