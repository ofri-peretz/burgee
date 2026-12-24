/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — a scheduled run that fails on `main` opens an issue. A slow check can only move to a
 * schedule if nothing it finds goes unseen: every workflow with a `schedule:` trigger is followed
 * by `nightly-report.yml`. Those in `REPORTS_ITSELF` also open an issue from their own step, which a
 * job that hit its time limit or was cancelled never reaches: the reporter stays silent only for a
 * job whose own step ran and succeeded, so one failure opens one issue.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readWorkflow, triggers, type Workflow, workflowFiles } from './required-checks.mjs';
import { scratchDirs } from './scratch-dir.js';

/** Workflows with a job that opens its own issue on failure: that job, and its step that does. */
const REPORTS_ITSELF = [
  { file: 'control-bands.yml', key: 'watch', step: 'Open an issue if the watcher itself broke' },
  { file: 'evals.yml', key: 'evals', step: 'Open an issue on a scheduled failure' },
];

/** Followed by `nightly-report.yml`, each with a job of its own there. */
const OWN_JOB = ['Compatibility', 'Benchmarks'];

const REPORTER = 'nightly-report.yml';
const nameOf = (file: string): string => (readWorkflow(file) as Workflow & { name?: string }).name ?? file;
const followed = (readWorkflow(REPORTER).on['workflow_run'] as { workflows: string[] }).workflows;
const scheduled = workflowFiles().filter((f) => triggers(readWorkflow(f)).includes('schedule'));
const job = readWorkflow(REPORTER).jobs['scheduled'] as unknown as
  | { if: string; permissions: Record<string, string>; steps: { uses?: string; run: string; env: Record<string, string> }[] }
  | undefined;

describe('a failed scheduled run opens an issue', () => {
  it.each(scheduled)('%s is followed by the reporter', (file) => {
    expect(followed, `${file} fails unseen. fix: add \`${nameOf(file)}\` to on.workflow_run.workflows in ${REPORTER}`).toContain(nameOf(file));
  });

  it('every name the reporter follows is a scheduled workflow', () => {
    expect(followed.filter((n) => !scheduled.map(nameOf).includes(n))).toEqual([]);
  });

  it.each(REPORTS_ITSELF)('$file → $key opens its own issue on failure, from the step the reporter knows', ({ file, key, step }) => {
    const own = (readWorkflow(file).jobs[key]?.steps ?? []).find((s) => (s as { name?: string }).name === step) as { if?: string; run?: string } | undefined;
    expect(own?.if, `${file} → ${key} has no step \`${step}\``).toContain('failure()');
    expect(own?.run).toContain('gh issue create');
    expect(JSON.parse(job!.steps[0]!.env['SELF_REPORTS'] ?? '[]'), `${REPORTER} would report ${file} twice`).toContain(step);
  });

  it('the generic job takes a scheduled failure, leaves the two with their own job alone, and runs no code from the run', () => {
    expect(job, `${REPORTER} has no \`scheduled\` job`).toBeDefined();
    for (const name of OWN_JOB) expect(job!.if).toContain(`github.event.workflow_run.name != '${name}'`);
    expect(job!.if).toContain("github.event.workflow_run.event == 'schedule'");
    expect(job!.if).toContain(`contains(fromJSON('["failure","cancelled","timed_out"]'), github.event.workflow_run.conclusion)`);
    expect(job!.permissions).toEqual({ actions: 'read', issues: 'write' });
    expect(job!.steps.filter((s) => s.uses !== undefined)).toEqual([]);
    expect(job!.steps[0]!.run).not.toContain('${{');
  });
});

interface Concurrency {
  group?: string;
  'cancel-in-progress'?: boolean | string;
}

/** Events whose runs are never on the default branch, so never in a scheduled run's per-ref group. */
const OFF_MAIN = ['pull_request', 'merge_group'];

/** The `cancel-in-progress` values that are false for every event on the default branch. */
const KEEPS_MAIN = [undefined, false, "${{ github.event_name == 'pull_request' }}"];

describe('a run of another event does not cancel a scheduled run', () => {
  it.each(scheduled)('%s', (file) => {
    const wf = readWorkflow(file) as Workflow & { concurrency?: Concurrency };
    if (triggers(wf).every((t) => t === 'schedule' || OFF_MAIN.includes(t))) return;
    const blocks = [wf, ...Object.values(wf.jobs)].map((b) => (b as { concurrency?: Concurrency }).concurrency);
    for (const c of blocks) {
      if (c === undefined || KEEPS_MAIN.includes(c['cancel-in-progress'])) continue;
      expect(
        c.group,
        `${file}: another event's run cancels the scheduled one. fix: add \`\${{ github.event_name }}\` to its concurrency group`,
      ).toContain('${{ github.event_name }}');
    }
  });
});

// D-20261224-runtime-smoke-nightly
describe('bun and deno run at night, where they can fail, and take no runner on a pull request', () => {
  const smoke = readWorkflow('runtime-smoke.yml');

  it.each(['bun', 'deno'])('%s', (key) => {
    const own = smoke.jobs[key] as unknown as { if?: string; name: string; 'continue-on-error'?: boolean };
    expect(own.name, 'the required check reports under this name').toBe(`${key} runs the demos`);
    expect(own.if).toBe("github.event_name != 'pull_request'");
    expect(own['continue-on-error'], 'a red night must fail the run, or nothing opens the issue').toBeUndefined();
    expect(triggers(smoke)).toEqual(expect.arrayContaining(['schedule', 'pull_request']));
  });
});

const scratchDir = scratchDirs();

interface RunJob {
  name: string;
  conclusion: string;
  steps?: { name: string; conclusion: string }[];
}

const SCORECARD: RunJob[] = [
  { name: 'Score the checks', conclusion: 'timed_out' },
  { name: 'A green one', conclusion: 'success' },
];

/** The `gh` writes the step makes; `gh issue list` answers with `open`, filtered by the step's own `--jq`. */
function calls(open: { number: number; title: string }[], jobs = SCORECARD, workflow = 'Verification Scorecard'): string {
  const dir = scratchDir('scheduled-report-');
  writeFileSync(join(dir, 'jobs.fixture'), jobs.map((j) => JSON.stringify(j)).join('\n'));
  writeFileSync(join(dir, 'issues.fixture'), JSON.stringify(open));
  writeFileSync(
    join(dir, 'gh'),
    '#!/usr/bin/env bash\nif [ "$1" = api ]; then cat jobs.fixture; elif [ "$2" = list ]; then jq -r "${@: -1}" issues.fixture; else echo "$*" >> calls.txt; fi\n',
  );
  chmodSync(join(dir, 'gh'), 0o755);
  writeFileSync(join(dir, 'step.sh'), job!.steps[0]!.run);
  const r = spawnSync('bash', ['step.sh'], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      // The step's literal values; the `${{ … }}` ones are given below.
      ...Object.fromEntries(Object.entries(job!.steps[0]!.env).filter(([, v]) => !v.includes('${{'))),
      PATH: `${dir}${delimiter}${process.env['PATH']}`,
      GH_REPO: 'o/r',
      WORKFLOW: workflow,
      CONCLUSION: 'failure',
      RUN_ID: '7',
      RUN_URL: 'https://example.test/7',
      SHA: 'abc',
    },
  });
  expect(r.status, r.stderr).toBe(0);
  const out = join(dir, 'calls.txt');
  return existsSync(out) ? readFileSync(out, 'utf8') : '';
}

describe.skipIf(process.platform === 'win32')('what a failed scheduled run opens', () => {
  const TITLE = 'Scheduled run failed: Verification Scorecard';

  it('creates the label, then one issue naming the failed jobs, the commit and the run', () => {
    const made = calls([]);
    expect(made).toMatch(/^label create ci-failure .*--force\nissue create /u);
    expect(made).toContain(`issue create --title ${TITLE} --label ci-failure`);
    expect(made).toContain('- `Score the checks`: timed_out');
    expect(made).not.toContain('A green one');
    expect(made).toContain('`abc`');
    expect(made).toContain('[Run](https://example.test/7)');
  });

  it('comments on the open issue instead of opening a second', () => {
    expect(calls([{ number: 12, title: TITLE }])).toMatch(/^issue comment 12 /u);
  });

  it('does not take an issue whose title only resembles it', () => {
    expect(calls([{ number: 12, title: `${TITLE} on Windows` }])).toContain(`issue create --title ${TITLE}`);
  });
});

const jobName = (file: string, key: string): string => readWorkflow(file).jobs[key]!.name!;

describe.skipIf(process.platform === 'win32')('a workflow that reports itself, when its own step did not', () => {
  const RECORD: RunJob = { name: jobName('evals.yml', 'record'), conclusion: 'failure' };

  describe.each(REPORTS_ITSELF)('$file → $key', ({ file, key, step }) => {
    const ran = (conclusion: string, own: string): RunJob[] => [{ name: jobName(file, key), conclusion, steps: [{ name: step, conclusion: own }] }];
    const report = (jobs: RunJob[]): string => calls([], jobs, nameOf(file));

    it.each([
      ['hit its time limit or was cancelled', 'cancelled', 'skipped'],
      ['failed and so did its own reporter', 'failure', 'failure'],
    ])('a job that %s is reported', (_, conclusion, own) => {
      expect(report(ran(conclusion, own))).toContain(`issue create --title Scheduled run failed: ${nameOf(file)}`);
    });

    it('a job whose own step opened the issue gets no second one', () => {
      expect(report(ran('failure', 'success'))).toBe('');
    });
  });

  it('a failed `record` job is reported, and only it, beside an eval job that reported itself', () => {
    const evals = { name: jobName('evals.yml', 'evals'), conclusion: 'failure', steps: [{ name: REPORTS_ITSELF[1]!.step, conclusion: 'success' }] };
    const made = calls([], [evals, RECORD], 'Agent Evals');
    expect(made).toContain(`- \`${RECORD.name}\`: failure`);
    expect(made).not.toContain(evals.name);
  });

  it('a run cancelled before any job started is reported', () => {
    expect(calls([], [], 'Control Bands')).toContain('issue create --title Scheduled run failed: Control Bands');
  });
});
