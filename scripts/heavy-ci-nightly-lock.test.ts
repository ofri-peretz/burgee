/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — heavy work does not run during CI/CD; it runs on a nightly schedule
 * (D-20261101-heavy-ci-runs-nightly). The owner, 2026-11-01: "ensure we're not running heavy
 * tasks during CI-CD, benchmarks, etc should be running through a scheduler over night".
 *
 * Before this, `bench.yml` measured on every pull request and every push to `main`, and each push
 * opened or extended a `chore/bench-series` PR whose merge was the next push: one observation PR
 * every 20–30 minutes, each starting more CI and superseding release runs. `compat.yml` ran its
 * 13-job OS × Node matrix (about 92 job-minutes) on every pull request and about 103 on every push.
 *
 * What is held:
 *  - every job in `HEAVY` reports nothing on a push or an unlabelled pull request — evaluated from
 *    the workflow's `on:` and the job's own `if:`, not matched as text;
 *  - every check `main`'s branch protection requires (`REQUIRED`, as the owner set it on
 *    2026-11-01) is still produced by a job that runs on a pull request, under its exact name —
 *    the compat matrix's three Node 24 cells among them. A required check that never reports
 *    blocks every merge, so moving one of these to the night is the failure this guards;
 *  - the heavy workflows run on a nightly cron between 03:00 and 05:00 UTC, at staggered times,
 *    and a nightly failure opens or updates an issue — from `nightly-report.yml`, never from a job
 *    in a workflow a pull request or queue entry starts, where it would show as a check. A watched
 *    job that never finished is reported too: GitHub concludes a job that hit its time limit, or
 *    never got a runner, `cancelled`;
 *  - the gates stay where they were: `Quality Gate` and `Quality (Full) Gate` still report on a
 *    push to `main` (release.yml's verify waits for exactly those two), the compatibility ratchet
 *    still reports on every pull request and queue entry, and the weight page still gates one.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { describe, expect, it } from 'vitest';

// eslint-disable-next-line import-next/no-relative-packages -- by path, never by name: a bare `compat-oracle/*` resolves from another checkout's dist/ in an uninstalled worktree (compat-oracle R6)
import { active, HOSTS, PREVIOUS_MAJORS } from '../packages/compat-oracle/src/hosts.js';

import { hostsOf, lanesOf, merge, PARTS, REAL_PARTS } from './compat-shards.js';

import {
  checkNames,
  type Event,
  evaluate,
  producedOn,
  readWorkflow as read,
  REPO_ROOT,
  REQUIRED_CHECKS as REQUIRED,
  runs,
  triggers,
  type Workflow,
  workflowFiles,
} from './required-checks.mjs';
import { scratchDirs } from './scratch-dir.js';

/**
 * The heavy jobs: benchmarks, the off-Linux and floor-Node compat cells and the paid evals.
 * `bench.yml`'s `agent` may still run on a pull request the owner labels `bench:agent` — the
 * label is the request to spend — and nowhere else outside the schedule. The full mutation run
 * was on this list until it left GitHub Actions altogether (D-20261101-no-mutation-in-gha); it
 * runs on the owner's machine, and `mutation-local-only-lock.test.ts` holds it there. So, for the
 * same reason, do the NIGHTLY_ONLY test cases #1424 put in compat.yml's `heavy-tests`: each runs
 * oxmutate end to end, and `npm run mutation:weekly` runs them.
 */
const HEAVY: { file: string; job: string }[] = [
  { file: 'bench.yml', job: 'cheap' },
  { file: 'bench.yml', job: 'floor' },
  { file: 'bench.yml', job: 'agent' },
  { file: 'bench.yml', job: 'props' },
  { file: 'compat.yml', job: 'controls' },
  { file: 'compat.yml', job: 'floor' },
  { file: 'evals.yml', job: 'evals' },
];

/** What CI/CD is: a push to `main`, a pull request however it is labelled for review, a queue entry. */
const CI_EVENTS: Event[] = [
  { event_name: 'push' },
  { event_name: 'merge_group' },
  { event_name: 'pull_request', labels: [] },
  { event_name: 'pull_request', labels: ['skip-changeset'] },
  { event_name: 'pull_request', labels: ['documentation', 'skip-changeset'] },
];

describe('no heavy job runs during CI/CD (D-20261101-heavy-ci-runs-nightly)', () => {
  for (const { file, job } of HEAVY) {
    it(`${file} → ${job} does not start on a push, a pull request or a queue entry`, () => {
      const wf = read(file);
      expect(wf.jobs[job], `${file} has no \`${job}\` job — renaming a heavy job must move this list with it`).toBeDefined();
      for (const ev of CI_EVENTS) expect(runs(wf, job, ev), `${file} → ${job} on ${JSON.stringify(ev)}`).toBe(false);
    });
  }

  it('a pull request labelled run-full-ci can still ask for the whole compat matrix', () => {
    const wf = read('compat.yml');
    const ev: Event = { event_name: 'pull_request', labels: ['run-full-ci'] };
    expect(evaluate(String(wf.jobs['matrix']?.strategy?.matrix?.os), ev)).toEqual(['ubuntu-latest', 'macos-latest', 'windows-latest']);
    expect(runs(wf, 'floor', ev)).toBe(true);
    expect(runs(wf, 'controls', ev)).toBe(true);
  });

  it('bench.yml and compat.yml no longer subscribe to a push at all', () => {
    expect(Object.keys(read('bench.yml').on)).not.toContain('push');
    expect(Object.keys(read('compat.yml').on)).not.toContain('push');
    expect(Object.keys(read('evals.yml').on)).not.toContain('pull_request');
  });
});

/** The nightly crons: `minute hour * * *`. */
const nightly = (wf: Workflow): string[] => {
  const s = (wf.on['schedule'] ?? []) as { cron: string }[];
  return s.map((c) => c.cron).filter((c) => /^\d+ \d+ \* \* \*$/u.test(c));
};
const minuteOfDay = (cron: string): number => {
  const [m, h] = cron.split(' ').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * Where a failed night is reported from. A job registers a check on every run of its workflow,
 * whatever its `if:` says: the reporter used to be a job in bench.yml and compat.yml gated to the
 * schedule, and every pull request's run showed it, skipped, or red as `Report a failed night`
 * when a newer push cancelled the run (#1415, run 41330802597). In a workflow of its own that
 * follows the nightly ones' completion it is never part of a pull request's or a queue entry's run.
 */
const REPORTER = 'nightly-report.yml';
const REPORTED: { file: string; reporter: string; title: string; jobs: Record<string, string> }[] = [
  { file: 'compat.yml', reporter: 'compat', title: 'Nightly compatibility matrix failed', jobs: { MATRIX_JOBS: 'matrix', FLOOR_JOBS: 'floor', AFFECTED_JOBS: 'affected', RATCHET_JOBS: 'ratchet' } },
  { file: 'bench.yml', reporter: 'bench', title: 'Nightly benchmarks failed', jobs: { CHEAP_JOBS: 'cheap', FLOOR_JOBS: 'floor', PROPS_JOBS: 'props', DIFF_JOBS: 'contractdiff' } },
];
const nameOf = (file: string): string => (read(file) as Workflow & { name?: string }).name ?? file;

describe('a failed night is reported from outside the runs a pull request starts', () => {
  const STARTED_BY_A_CHANGE = workflowFiles().filter((f) => triggers(read(f)).some((t) => t === 'pull_request' || t === 'merge_group'));

  it('reads the workflows a pull request or a queue entry starts, bench.yml and compat.yml among them', () => {
    expect(STARTED_BY_A_CHANGE).toEqual(expect.arrayContaining(['bench.yml', 'compat.yml']));
  });

  it.each(STARTED_BY_A_CHANGE)('%s has no job that only a scheduled run starts to open an issue', (file) => {
    const wf = read(file);
    const reporters = Object.entries(wf.jobs)
      .filter(([, j]) => /github\.event_name == 'schedule'/u.test(j.if ?? '') && (j.steps ?? []).some((s) => /gh issue (?:create|comment)/u.test(s.run ?? '')))
      .map(([key, j]) => `${key} (${j.name ?? key})`);
    expect(reporters, `${file} would show these on every pull request as checks`).toEqual([]);
  });

  it(`${REPORTER} is started by nothing but the nightly workflows' completion`, () => {
    expect(triggers(read(REPORTER))).toEqual(['workflow_run']);
  });
});

describe('the heavy work runs over night, and a failed night is loud', () => {
  const NIGHTLY = ['bench.yml', 'compat.yml'];

  it.each(NIGHTLY)('%s runs once a night between 03:00 and 05:00 UTC', (file) => {
    const crons = nightly(read(file));
    expect(crons, `${file} has no daily cron`).toHaveLength(1);
    expect(minuteOfDay(crons[0]!)).toBeGreaterThanOrEqual(3 * 60);
    expect(minuteOfDay(crons[0]!)).toBeLessThan(5 * 60);
  });

  it('the nightly runs are staggered, so they do not ask the shared runner pool at once', () => {
    const times = NIGHTLY.map((f) => minuteOfDay(nightly(read(f))[0]!));
    expect(new Set(times).size).toBe(times.length);
  });

  it.each(REPORTED)('$file opens or updates one issue when a nightly run fails, from $reporter', ({ file, reporter, title }) => {
    const wf = read(REPORTER);
    const on = wf.on['workflow_run'] as { workflows?: string[]; types?: string[]; branches?: string[] } | undefined;
    expect(on?.workflows, `${REPORTER} does not follow ${file}`).toContain(nameOf(file));
    expect(on?.types).toEqual(['completed']);
    // A pull request's and a queue entry's runs are on their own branches, so they never start it.
    expect(on?.branches).toEqual(['main']);
    const job = wf.jobs[reporter];
    expect(job, `${REPORTER} has no \`${reporter}\` job`).toBeDefined();
    expect(job!.permissions?.['issues']).toBe('write');
    expect(job!.permissions?.['actions']).toBe('read');
    for (const clause of [
      `github.event.workflow_run.name == '${nameOf(file)}'`,
      "github.event.workflow_run.event == 'schedule'",
      // A run whose only trouble is a job that hit its time limit ends `cancelled`.
      "(github.event.workflow_run.conclusion == 'failure' || github.event.workflow_run.conclusion == 'cancelled')",
    ]) expect(job!.if, `${REPORTER} → ${reporter} does not hold \`${clause}\``).toContain(clause);
    const body = (job!.steps ?? []).map((s) => s.run ?? '').join('\n');
    expect(body).toContain(`TITLE="${title}"`);
    expect(body).toContain('gh issue create');
    expect(body).toContain('gh issue comment');
  });

  // The reporter reads the night's jobs by the names they report, so a renamed job must move the
  // pattern with it: each pattern matches every name its job reports on the nightly cron, and no
  // other job's.
  it.each(REPORTED)('$reporter reads $file\'s nightly jobs by the names they report, and no other job', ({ file, reporter, jobs }) => {
    const wf = read(file);
    const night: Event = { event_name: 'schedule', schedule: nightly(wf)[0] };
    const env = (read(REPORTER).jobs[reporter] as { env?: Record<string, string> } | undefined)?.env ?? {};
    for (const [variable, target] of Object.entries(jobs)) {
      const pattern = env[variable];
      expect(pattern, `${REPORTER} → ${reporter} sets no ${variable}`).toBeDefined();
      const re = new RegExp(pattern!, 'u');
      for (const [key, job] of Object.entries(wf.jobs)) {
        const names = checkNames(key, job, night);
        expect(names.length, `${file} → ${key} reports no name on the nightly cron`).toBeGreaterThan(0);
        for (const n of names) expect(re.test(n), `${variable} /${pattern}/ on ${file} → ${key} \`${n}\``).toBe(key === target);
      }
    }
  });

  it('bench.yml lands at most one observation a night: only the scheduled run lands', () => {
    const land = read('bench.yml').jobs['cheap']?.steps?.find((s) => /^Land the day's observations/u.test(s.name ?? ''));
    expect(land?.if).toBe("github.event_name == 'schedule'");
  });

  it('B1 stays weekly: the nightly cron does not start the paid agent job', () => {
    const wf = read('bench.yml');
    const [daily] = nightly(wf);
    const weekly = ((wf.on['schedule'] ?? []) as { cron: string }[]).map((c) => c.cron).find((c) => c !== daily);
    expect(runs(wf, 'agent', { event_name: 'schedule', schedule: daily })).toBe(false);
    expect(runs(wf, 'agent', { event_name: 'schedule', schedule: weekly })).toBe(true);
    expect(runs(wf, 'cheap', { event_name: 'schedule', schedule: daily })).toBe(true);
    expect(runs(wf, 'cheap', { event_name: 'schedule', schedule: weekly }), 'the weekly B1 cron would land a second observation that day').toBe(false);
  });

  // Its tools run one after another and the summary comes after the last, so a job stopped at its
  // limit reports nothing: at 120 minutes no weekly run finished (#2153). About 200 are needed.
  it('the weekly contractdiff reading has time for every tool', () => {
    expect(read('bench.yml').jobs['contractdiff']?.['timeout-minutes']).toBeGreaterThanOrEqual(240);
  });
});

const scratchDir = scratchDirs();

/**
 * The `gh issue` call a reporter's step makes for a night with these jobs, '' when it makes none.
 * A cancelled job here never got a runner; `attempt` is the run's, the last one unless a test says so.
 */
function reported(reporter: string, night: Record<string, string>, openIssue = '', attempt = 3): string {
  const job = read(REPORTER).jobs[reporter] as { env: Record<string, string>; steps: { run: string }[] };
  const dir = scratchDir('nightly-report-');
  const jobs = Object.entries(night).map(([name, conclusion]) => JSON.stringify({ name, conclusion, runner_name: conclusion === 'cancelled' ? '' : 'GitHub Actions 1', steps: conclusion === 'cancelled' ? [] : [{}] }));
  writeFileSync(join(dir, 'fixture.json'), jobs.join('\n'));
  writeFileSync(
    join(dir, 'gh'),
    '#!/usr/bin/env bash\nif [ "$1" = api ]; then cat fixture.json; elif [ "$2" = list ]; then echo "$OPEN_ISSUE"; else echo "$*" >> calls.txt; fi\n',
  );
  chmodSync(join(dir, 'gh'), 0o755);
  writeFileSync(join(dir, 'step.sh'), job.steps[0]!.run);
  const r = spawnSync('bash', ['step.sh'], {
    cwd: dir,
    env: {
      ...process.env,
      ...job.env,
      PATH: `${dir}${delimiter}${process.env['PATH']}`,
      GH_REPO: 'o/r',
      RUN_ID: '7',
      ATTEMPT: String(attempt),
      CONCLUSION: 'failure',
      RUN_URL: 'https://example.test/7',
      SHA: 'abc',
      OPEN_ISSUE: openIssue,
    },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  const calls = join(dir, 'calls.txt');
  return existsSync(calls) ? readFileSync(calls, 'utf8') : '';
}

describe.skipIf(process.platform === 'win32')('what a night opens', () => {
  /** Compatibility 51036426175 (2026-12-22): the macOS floor cells never got a runner. */
  const COMPAT = {
    'Node 24 · ubuntu-latest': 'success',
    'Node 24 · macos-latest': 'success',
    'Node 22.13.0 · ubuntu-latest · published suites': 'success',
    'Node 22.13.0 · macos-latest · published suites': 'success',
  };
  /** Benchmarks 51062890815, the weekly cron: `cheap` and the N10 floor are skipped by their `if:`. */
  const BENCH = {
    'B2 cold start · B3 compatibility · B4 weight': 'skipped',
    'N10 external floor (clispec · cli-agent-lint)': 'skipped',
    'contractdiff props on the corpus': 'success',
    'contractdiff against its competitors': 'success',
  };
  const FLOOR_CELL = 'Node 22.13.0 · macos-latest · published suites';
  const DIFF = 'contractdiff against its competitors';

  // Every watched job, so one dropped from the step's pattern is seen.
  it.each([
    { reporter: 'compat', night: COMPAT, job: 'Node 24 · macos-latest', title: 'Nightly compatibility matrix failed' },
    { reporter: 'compat', night: COMPAT, job: FLOOR_CELL, title: 'Nightly compatibility matrix failed' },
    { reporter: 'compat', night: COMPAT, job: 'Affected packages', title: 'Nightly compatibility matrix failed' },
    { reporter: 'compat', night: COMPAT, job: "Ratchet · each host's suite against burgee", title: 'Nightly compatibility matrix failed' },
    ...Object.keys(BENCH).map((job) => ({ reporter: 'bench', night: BENCH, job, title: 'Nightly benchmarks failed' })),
  ])('a nightly job that never finished is reported: $job', ({ reporter, night, job, title }) => {
    const opened = reported(reporter, { ...night, [job]: 'cancelled' });
    expect(opened).toContain(`issue create --title ${title}`);
    expect(opened).toContain(`Did not finish: \`${job}\`.`);
    expect(opened).toContain('not a regression');
    expect(opened, 'an unfinished night reads as a failed one').not.toContain('` failed: ');
  });

  it('a second unfinished night comments on the open issue', () => {
    expect(reported('compat', { ...COMPAT, [FLOOR_CELL]: 'cancelled' }, '12')).toContain('issue comment 12 ');
  });

  it('an attempt about to be re-run opens nothing, and the last one does', () => {
    const night = { ...COMPAT, [FLOOR_CELL]: 'cancelled' };
    expect(reported('compat', night, '', 1)).toBe('');
    expect(reported('compat', night, '', 2)).toBe('');
    expect(reported('compat', night, '', 3)).toContain('issue create');
  });

  it('a first attempt with a real failure is reported at once: nothing re-runs it', () => {
    expect(reported('compat', { ...COMPAT, 'Node 24 · macos-latest': 'failure', [FLOOR_CELL]: 'cancelled' }, '', 1)).toContain('issue create');
  });

  it('a night with a failed job and an unfinished one says both', () => {
    const body = reported('compat', { ...COMPAT, 'Node 24 · macos-latest': 'failure', [FLOOR_CELL]: 'cancelled' });
    expect(body).toContain('` failed: Node 24 cells `failure`');
    expect(body).toContain(`Did not finish: \`${FLOOR_CELL}\`.`);
  });

  it('a night where only `affected` failed, so no cell ran, is reported', () => {
    const body = reported('compat', { 'Affected packages': 'failure', "Ratchet · each host's suite against burgee": 'success' });
    expect(body).toContain('issue create --title Nightly compatibility matrix failed');
    expect(body).toContain('`Affected packages` failed');
  });

  it('a failed ratchet is left to its own step, so one failure opens one issue', () => {
    expect(reported('compat', { ...COMPAT, "Ratchet · each host's suite against burgee": 'failure' })).toBe('');
  });

  it('a failed competitors job is reported, and nothing is said to be unfinished', () => {
    const body = reported('bench', { ...BENCH, [DIFF]: 'failure' });
    expect(body).toContain('contractdiff against its competitors `failure`');
    expect(body).not.toContain('Did not finish');
  });

  it('a night whose watched jobs are green or skipped opens nothing, whatever an unwatched job did', () => {
    expect(reported('compat', { ...COMPAT, 'Controls · Node 24 · macos-latest (informational)': 'cancelled' })).toBe('');
    expect(reported('bench', { ...BENCH, 'B1 agent cost (skips loudly without a credential)': 'cancelled' })).toBe('');
  });
});

describe('the gates stay on CI/CD', () => {
  it('a push to main still produces both gates release.yml waits for', () => {
    const release = readFileSync(join(REPO_ROOT, '.github/workflows/release.yml'), 'utf8');
    const checks = /CHECKS: "([^"]+)"/u.exec(release)?.[1]?.split('|') ?? [];
    expect(checks).toEqual(['Quality Gate', 'Quality (Full) Gate']);
    const push: Event = { event_name: 'push' };
    for (const [file, name] of [['quality.yml', 'Quality Gate'], ['quality-full.yml', 'Quality (Full) Gate']] as const) {
      const wf = read(file);
      const key = Object.keys(wf.jobs).find((k) => wf.jobs[k]?.name === name);
      expect(key, `${file} reports no \`${name}\``).toBeDefined();
      expect((wf.on['push'] as { branches?: string[] } | undefined)?.branches).toEqual(['main']);
      expect(runs(wf, key!, push), `${name} on a push to main`).toBe(true);
      for (const need of [wf.jobs[key!]?.needs ?? []].flat()) expect(runs(wf, need, push), `${name} needs ${need}, which no longer runs on a push`).toBe(true);
    }
  });

  it("the compatibility ratchet, a required check, still reports on every pull request and queue entry", () => {
    const wf = read('compat.yml');
    expect(wf.jobs['ratchet']?.name).toBe("Ratchet · each host's suite against burgee");
    for (const ev of CI_EVENTS.filter((e) => e.event_name !== 'push')) expect(runs(wf, 'ratchet', ev), JSON.stringify(ev)).toBe(true);
  });

  it('B4 weight, reliability and the floor gate the night, and a pull request that asks', () => {
    const wf = read('bench.yml');
    // A command is a step's own `run`, or the one it hands to the shared `run-with-summary` action.
    const commands = (key: string): string => (wf.jobs[key]?.steps ?? []).map((s) => s.run ?? s.with?.['run'] ?? '').join('\n');
    const night: Event = { event_name: 'schedule', schedule: '0 3 * * *' };
    for (const [key, axis] of [['cheap', 'weight'], ['cheap', 'reliability'], ['floor', 'floor']] as const) {
      expect(runs(wf, key, night), key).toBe(true);
      expect(commands(key)).toMatch(new RegExp(`npm run bench -- .*--axis ${axis}\\b.*--check`, 'u'));
    }
    expect(runs(wf, 'gate', { event_name: 'pull_request', labels: [] })).toBe(false);
    expect(runs(wf, 'gate', { event_name: 'pull_request', labels: ['run-full-ci'] })).toBe(true);
    // Runner-noisy axes measure milliseconds, which are a property of the box: those are nightly.
    expect(commands('gate')).not.toMatch(/--axis (?:perf|compat|runtime|agent)\b/u);
  });
});

describe("every check main's branch protection requires still reports on a pull request", () => {
  const PRS: Event[] = [
    { event_name: 'pull_request', labels: [] },
    { event_name: 'pull_request', labels: ['skip-changeset'] },
  ];

  for (const ev of PRS) {
    const produced = producedOn(ev);
    it.each(REQUIRED)(`%s (labels ${JSON.stringify(ev.labels)})`, (check) => {
      expect(produced.get(check), `no job that runs on a pull request reports \`${check}\` — a required check that never reports blocks every merge`).toBeDefined();
    });
  }

  it('reads the matrix: the compat cells are named per OS, and all three run on a pull request', () => {
    const produced = producedOn({ event_name: 'pull_request', labels: [] });
    for (const os of ['ubuntu-latest', 'macos-latest', 'windows-latest']) expect(produced.get(`Node 24 · ${os}`)).toBe('compat.yml → matrix');
  });

  it('is not blind: narrowing the compat matrix to Linux on a pull request drops two required checks', () => {
    const wf = read('compat.yml');
    const narrowed = "${{ fromJSON(github.event_name == 'pull_request' && '[\"ubuntu-latest\"]' || '[\"ubuntu-latest\",\"macos-latest\",\"windows-latest\"]') }}";
    const job = { ...wf.jobs['matrix']!, strategy: { matrix: { ...wf.jobs['matrix']!.strategy!.matrix, os: narrowed } } };
    const names = checkNames('matrix', job, { event_name: 'pull_request', labels: [] });
    expect(names).toEqual(['Node 24 · ubuntu-latest']);
  });
});

/** Runs one step of compat.yml with `gh`, `git` and `node` stubbed, and returns what it wrote to GITHUB_OUTPUT. */
function outputOf(job: string, id: string, env: Record<string, string>, stubs: Record<string, string>): string {
  const steps = (read('compat.yml').jobs[job]?.steps ?? []) as { id?: string; run?: string }[];
  const dir = scratchDir('compat-step-');
  for (const [name, out] of Object.entries(stubs)) {
    writeFileSync(join(dir, `${name}.out`), out);
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\ncat "${dir}/${name}.out"\n`);
    chmodSync(join(dir, name), 0o755);
  }
  writeFileSync(join(dir, 'step.sh'), String(steps.find((s) => s.id === id)?.run));
  const r = spawnSync('bash', ['step.sh'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}${delimiter}${process.env['PATH']}`, PR_NUMBER: '', GITHUB_REPOSITORY: 'o/r', GITHUB_OUTPUT: join(dir, 'output'), GITHUB_STEP_SUMMARY: join(dir, 'summary'), ...env },
  });
  expect(r.status, r.stderr).toBe(0);
  return readFileSync(join(dir, 'output'), 'utf8');
}

/** The ratchet's decision for a pull request that changes these paths. */
const controls = (changed: string[], env: Record<string, string> = {}, stubs = {}): string =>
  outputOf('grade', 'controls', { EVENT: 'pull_request', FULL: 'false', ...env }, { git: `${changed.join('\n')}\n`, ...stubs });

/** A workspace package's manifest, or undefined for a name that is not one. */
const manifest = (name: string): Record<string, Record<string, string> | undefined> | undefined => {
  const path = join(REPO_ROOT, 'packages', name, 'package.json');
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, Record<string, string>>) : undefined;
};

/** A shard's `results.json` holding these hosts. */
const grades = (names: string[]) => ({ measured: '2026-12-24T00:00:00.000Z', planned: [], grades: names.map((host) => ({ host })) });

/** The real packages' step, run with stubs: its exit status and the log the summary prints. */
const gradeReal = (lanes: string, failing: string): { status: number | null; log: string; ran: string[] } => {
  const step = (read('compat.yml').jobs['grade']?.steps ?? []).find((s) => /bin\.js --control\b/u.test(s.run ?? ''));
  const dir = scratchDir('real-step-');
  const stub = (name: string, body: string): void => {
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  stub('npx', `printf '${lanes}'`);
  stub('node', `shift 3; echo "graded $*"; [ "$*" != "${failing}" ]`);
  writeFileSync(join(dir, 'step.sh'), String(step?.run));
  const r = spawnSync('bash', ['-eo', 'pipefail', 'step.sh'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}${delimiter}${process.env['PATH']}`, PART: 'real slow' } });
  const log = readFileSync(join(dir, 'compat.log'), 'utf8');
  return { status: r.status, log, ran: log.trim().split('\n').sort() };
};

describe.skipIf(process.platform === 'win32')('compat.yml keeps its slow halves off a pull request (D-20261223-os-cells-and-controls-nightly)', () => {
  const set = { node: '{"full":true,"packages":["burgee"]}' };
  const cells = (env: Record<string, string>, stubs = {}): string => outputOf('affected', 'set', { FULL: 'false', HEAD_REF: 'fix/x', BASE: 'origin/main', ...env }, { ...set, ...stubs });

  it('a pull request does not run the OS cells, root changes included', () => {
    expect(cells({ EVENT: 'pull_request' })).toContain('cells=false');
  });

  it.each([
    ['the nightly run', { EVENT: 'schedule', HEAD_REF: '' }, {}],
    ['a queue entry', { EVENT: 'merge_group', HEAD_REF: '' }, {}],
    ['the release pull request', { EVENT: 'pull_request', HEAD_REF: 'changeset-release/main' }, {}],
    ['a pull request labelled run-full-ci', { EVENT: 'pull_request', FULL: 'true' }, {}],
    ['one labelled after it was opened', { EVENT: 'pull_request', PR_NUMBER: '7' }, { gh: 'true' }],
  ])('%s runs them', (_, env, stubs) => {
    expect(cells(env, stubs)).toContain('cells=true');
  });

  it('a cell that runs no suite takes a Linux runner; every other run takes its own OS', () => {
    const matrix = read('compat.yml').jobs['matrix'] as unknown as { 'runs-on': string; env: Record<string, string>; steps: { if?: string; run?: string }[] };
    expect(matrix['runs-on']).toBe("${{ needs.affected.outputs.cells == 'true' && matrix.os || 'ubuntu-latest' }}");
    const pr: Event = { event_name: 'pull_request', labels: [] };
    expect([evaluate(matrix.env['FULL']!, pr), evaluate(matrix.env['PACKAGES']!, pr)]).toEqual(['false', '[]']);
    const night: Event = { event_name: 'schedule' };
    expect([evaluate(matrix.env['FULL']!, night), evaluate(matrix.env['PACKAGES']!, night)]).toEqual(['true', '["compat-oracle","burgee"]']);
    expect(matrix.steps[0]).toMatchObject({ if: "needs.affected.outputs.cells != 'true'", run: expect.stringContaining('Nothing was tested on') });
  });

  it('a pull request grades burgee on four runners; the night and run-full-ci grade the real packages too', () => {
    const grade = read('compat.yml').jobs['grade']!;
    const parts = (ev: Event): string[] => checkNames('grade', grade, ev).map((n) => n.replace('Grade · ', '')).sort();
    const burgee = [...PARTS, 'burgee majors'].sort();
    const all = [...burgee, ...REAL_PARTS, 'real previous majors'].sort();
    expect(parts({ event_name: 'pull_request', labels: [] })).toEqual(burgee);
    expect(parts({ event_name: 'pull_request', labels: ['run-full-ci'] })).toEqual(all);
    for (const event_name of ['schedule', 'workflow_dispatch', 'merge_group']) expect(parts({ event_name }), event_name).toEqual(all);
  });

  // Paths no grade and no published row reads. `burgee rest` still builds, for the weight page.
  it('it skips burgee when nothing in the pull request can move a score or the page', () => {
    expect(controls(['packages/hookset/src/a.ts', 'apps/docs-hookset/content/docs/a.mdx', 'scripts/a.test.ts', 'scripts/lint-changed.mjs', 'vitest.root.config.ts', 'eslint.config.mjs', 'lefthook.yml', '.github/workflows/nightly-report.yml', '.changeset/a.md', '.sdlc/intents/a/spec.md', 'README.md'])).toContain('burgee=false');
  });

  it.each([
    'packages/burgee/src/run.ts',
    'packages/linegauge/src/index.ts',
    'packages/compat-oracle/vendor/yargs/test/a.mjs',
    'packages/hookset/package.json',
    'packages/a-new-package/src/index.ts',
    'package-lock.json',
    'scripts/compat-page.ts',
    'apps/docs/content/docs/compatibility.mdx',
    'apps/docs/content/docs/vs/yargs.mdx',
    'apps/docs-roundel/content/docs/coming-from/chalk.mdx',
    'apps/docs-chassis/src/config.ts',
    '.github/vercel-apps.json',
    '.github/workflows/compat.yml',
    '.github/actions/setup/action.yml',
  ])('it grades burgee when %s changes', (path) => {
    expect(controls(['README.md', path])).toContain('burgee=true');
  });

  it('it grades burgee at night and on a run-full-ci pull request', () => {
    expect(controls(['README.md'], { EVENT: 'schedule' })).toContain('burgee=true');
    expect(controls(['README.md'], { PR_NUMBER: '7' }, { gh: 'true' })).toContain('burgee=true');
  });

  it('no package it skips is one a host is graded against, or a dependency of one', () => {
    const graded = new Set<string>();
    const queue = ['compat-oracle', 'burgee', ...[...HOSTS, ...PREVIOUS_MAJORS].map((h) => h.target.split('/')[0] ?? '')];
    for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
      const m = manifest(name);
      if (m === undefined || graded.has(name)) continue;
      graded.add(name);
      queue.push(...['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(m[k] ?? {})));
    }
    expect(graded.size).toBeGreaterThan(5);
    const wrong = [...graded].filter((name) => controls([`packages/${name}/src/index.ts`]).includes('burgee=false'));
    expect(wrong).toEqual([]);
  });

  it('no root script it skips is one a build or the grade runs', () => {
    const { globalDependencies } = JSON.parse(readFileSync(join(REPO_ROOT, 'turbo.json'), 'utf8')) as { globalDependencies: string[] };
    const sources = [
      ...readdirSync(join(REPO_ROOT, 'packages')).map((name) => (manifest(name) as { scripts?: Record<string, string> } | undefined)?.scripts?.['build'] ?? ''),
      ...(read('compat.yml').jobs['grade']?.steps ?? []).map((s) => s.run ?? ''),
    ].join('\n');
    const used = new Set([...globalDependencies.filter((f) => f.startsWith('scripts/')), ...(sources.match(/scripts\/[a-z-]+\.m?[jt]s/gu) ?? []), 'scripts/compat-page.ts']);
    // A package's own `scripts/`, which its path already grades.
    const root = [...used].filter((f) => existsSync(join(REPO_ROOT, f)));
    expect(root.length).toBeGreaterThan(5);
    expect(root.filter((f) => controls([f]).includes('burgee=false'))).toEqual([]);
  });

  it('it grades burgee in both halves, and only the step that reads the paths may skip them', () => {
    const steps = (read('compat.yml').jobs['grade']?.steps ?? []).filter((s) => /bin\.js(?! .*--control)/u.test(s.run ?? ''));
    expect(steps.map((s) => s.if)).toEqual([
      "startsWith(matrix.part, 'burgee ') && matrix.part != 'burgee majors' && steps.controls.outputs.burgee == 'true'",
      "matrix.part == 'burgee majors' && steps.controls.outputs.burgee == 'true'",
    ]);
    expect(steps[1]?.run).toContain('bin.js --majors --progress');
  });

  it('the matrix runs every burgee shard and every real part, and no step asks for another', () => {
    const grade = read('compat.yml').jobs['grade'] as unknown as { strategy: { matrix: { part: string } }; steps: { if?: string }[] };
    const part = evaluate(grade.strategy.matrix.part, { event_name: 'schedule' }) as string[];
    expect([...part].sort()).toEqual([...PARTS, 'burgee majors', ...REAL_PARTS, 'real previous majors'].sort());
    const asked = grade.steps.flatMap((s) => [...(s.if ?? '').matchAll(/matrix\.part [!=]= '([^']+)'/gu)].map((m) => m[1]!));
    for (const name of asked) expect(part, `a step asks for \`${name}\``).toContain(name);
  });

  it('every active host is graded by exactly one burgee shard', () => {
    expect(PARTS.flatMap((p) => hostsOf(p)).sort()).toEqual(active().map((h) => h.name).sort());
    for (const p of PARTS) expect(hostsOf(p).length, `${p} names no host, so bin.js would grade them all`).toBeGreaterThan(0);
  });

  it('a real part builds what the oracle imports, not every package: it grades the real ones', () => {
    const builds = (read('compat.yml').jobs['grade']?.steps ?? []).filter((s) => /turbo run build/u.test(s.run ?? ''));
    expect(builds.map((s) => [s.if, s.run])).toEqual([
      ["matrix.part == 'burgee rest' || matrix.part == 'real previous majors' || (startsWith(matrix.part, 'burgee ') && steps.controls.outputs.burgee == 'true')", "npx turbo run build --filter='./packages/*'"],
      ["startsWith(matrix.part, 'real ') && matrix.part != 'real previous majors'", "npx turbo run build --filter='compat-oracle...'"],
    ]);
  });

  it('every active host is graded against its real package by exactly one lane of one part', () => {
    const lanes = REAL_PARTS.flatMap((p) => lanesOf(p));
    expect(lanes.flat().sort()).toEqual(active().map((h) => h.name).sort());
    for (const lane of lanes) expect(lane.length, 'an empty lane makes bin.js grade every host').toBeGreaterThan(0);
  });

  it.each([
    ['no lane fails', 'none', 0],
    ['the first lane fails', 'clack', 1],
    ['the last lane fails', 'execa extra', 1],
  ])('the real packages step waits for every lane and keeps its log: %s', (_, failing, status) => {
    const got = gradeReal('clack\\nexeca extra\\n', failing);
    expect([got.status, got.ran]).toEqual([status, ['graded clack', 'graded execa extra']]);
  });

  const everyRow = [...active(), ...PREVIOUS_MAJORS].map((h) => h.name);

  it('the shards merge to one row per host, and a missing or repeated host is refused', () => {
    expect(merge([grades(everyRow.slice(0, 3)), grades(everyRow.slice(3))], 'linux').grades.map((g) => g.host).sort()).toEqual([...everyRow].sort());
    expect(() => merge([grades(everyRow.slice(1))], 'linux')).toThrow(`no shard graded: ${everyRow[0]}`);
    expect(() => merge([grades(everyRow), grades(everyRow.slice(0, 1))], 'linux')).toThrow(`graded twice: ${everyRow[0]}`);
    expect(() => merge([], 'linux')).toThrow('no shard graded');
  });

  it('the required ratchet merges every shard and then checks the page, unless burgee was not graded', () => {
    const wf = read('compat.yml');
    const grade = wf.jobs['grade'] as unknown as { outputs: Record<string, string>; steps: { uses?: string; with?: Record<string, string> }[] };
    expect(grade.outputs['burgee']).toBe('${{ steps.controls.outputs.burgee }}');
    const upload = grade.steps.find((s) => /upload-artifact/u.test(s.uses ?? ''));
    expect(upload?.with?.['name']).toBe('compat-shard-${{ matrix.part }}');
    const steps = (wf.jobs['ratchet']?.steps ?? []) as { if?: string; uses?: string; run?: string; with?: Record<string, string> }[];
    const at = (needle: RegExp): number => steps.findIndex((s) => needle.test(`${s.uses ?? ''} ${s.run ?? ''}`));
    const order = [at(/\[ "\$GRADE" = success \]/u), at(/download-artifact/u), at(/compat-shards\.ts merge/u), at(/compat:page -- --check/u)];
    expect(order[0]).toBe(0);
    expect(order, 'a step is missing or out of order').toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
    expect(steps[order[1]!]?.with?.['pattern']).toBe('compat-shard-burgee *');
    // An empty output is not 'false': when unsure, the page is checked.
    for (const i of order.slice(1)) expect(steps[i]?.if).toBe("needs.grade.outputs.burgee != 'false'");
  });

  it.each([['success', 0], ['failure', 1], ['cancelled', 1], ['skipped', 1], ['', 1]])('the required ratchet reads the grades: %s exits %i', (result, status) => {
    const ratchet = read('compat.yml').jobs['ratchet'] as unknown as { needs: string; if: string; steps: { run: string; env: Record<string, string> }[] };
    expect([ratchet.needs, ratchet.if.includes('always()'), ratchet.steps[0]?.env['GRADE']]).toEqual(['grade', true, '${{ needs.grade.result }}']);
    const dir = scratchDir('ratchet-step-');
    writeFileSync(join(dir, 'step.sh'), String(ratchet.steps[0]?.run));
    expect(spawnSync('bash', ['-e', 'step.sh'], { cwd: dir, env: { ...process.env, GRADE: result } }).status).toBe(status);
  });
});
