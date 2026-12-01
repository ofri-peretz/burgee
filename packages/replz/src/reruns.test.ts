import { describe, expect, it } from 'vitest';

import { type CiRun, firing, firingText, passK, passKMeasure, parseRuns, PASS_K, runQueries, SLICE_HOURS, WAITED, waitQueries } from './reruns.js';

const green = (workflow: string, attempt: number): CiRun => ({ workflow, attempt, conclusion: 'success' });
const red = (workflow: string): CiRun => ({ workflow, attempt: 1, conclusion: 'failure' });

describe('runQueries', () => {
  it('reads the window in slices of SLICE_HOURS, so no slice reaches the API cap of 1,000 runs', () => {
    const queries = runQueries('o/r', '2026-11-29', new Date('2026-11-29T06:00:00Z'));
    expect(SLICE_HOURS).toBe(3);
    expect(queries.map((query) => query[2])).toEqual([
      'repos/o/r/actions/runs?per_page=100&status=completed&created=2026-11-29T00:00:00Z..2026-11-29T02:59:59Z',
      'repos/o/r/actions/runs?per_page=100&status=completed&created=2026-11-29T03:00:00Z..2026-11-29T05:59:59Z',
      'repos/o/r/actions/runs?per_page=100&status=completed&created=2026-11-29T06:00:00Z..2026-11-29T08:59:59Z',
    ]);
    expect(queries[0]).toEqual(['api', '--paginate', queries[0]?.[2], '--jq', '.workflow_runs[] | {id, workflow: .path, attempt: .run_attempt, conclusion, unread: (.conclusion == "failure" and .run_started_at == .updated_at)}']);
  });

  it('keeps each slice exactly SLICE_HOURS long over a long window', () => {
    const queries = runQueries('o/r', '2026-01-01', new Date('2026-07-20T00:00:00Z'));
    expect(queries.at(-1)?.[2]).toContain('created=2026-07-20T00:00:00Z..2026-07-20T02:59:59Z');
  });

  it('asks for nothing when the window starts after now', () => {
    expect(runQueries('o/r', '2026-11-30', new Date('2026-11-29T23:59:59Z'))).toEqual([]);
  });
});

describe('waitQueries', () => {
  it("asks for the conclusion of each attempt before a green run's last one", () => {
    expect(WAITED).toBe('action_required');
    expect(waitQueries('o/r', { id: 7, workflow: 'ci.yml', attempt: 3, conclusion: 'success' })).toEqual([
      ['api', 'repos/o/r/actions/runs/7/attempts/1', '--jq', '.conclusion'],
      ['api', 'repos/o/r/actions/runs/7/attempts/2', '--jq', '.conclusion'],
    ]);
  });

  it('asks nothing of a run with no id, one that did not pass, or a first attempt', () => {
    expect(waitQueries('o/r', green('ci.yml', 2))).toEqual([]);
    expect(waitQueries('o/r', { id: 7, workflow: 'ci.yml', attempt: 2, conclusion: 'failure' })).toEqual([]);
    expect(waitQueries('o/r', { id: 7, workflow: 'ci.yml', attempt: 1, conclusion: 'success' })).toEqual([]);
  });
});

describe('parseRuns', () => {
  it('reads one run per line and skips blank lines', () => {
    expect(parseRuns('{"workflow":"a.yml","attempt":2,"conclusion":"success"}\n  \n{"workflow":"b.yml","attempt":1,"conclusion":null}\n')).toEqual([
      green('a.yml', 2),
      { workflow: 'b.yml', attempt: 1, conclusion: null },
    ]);
  });

  it('names a slice that holds the API cap, since the runs past it are lost', () => {
    const line = '{"workflow":"a.yml","attempt":1,"conclusion":"success"}\n';
    expect(() => parseRuns(line.repeat(1000), 'repos/o/r/actions/runs?created=x')).toThrow(
      'repos/o/r/actions/runs?created=x returned 1000 runs, the most the API lists. fix: read a shorter window (--days), or lower SLICE_HOURS in replz',
    );
    expect(() => parseRuns(line.repeat(1000))).toThrow(/^a runs query returned 1000 runs/u);
    expect(parseRuns(line.repeat(999))).toHaveLength(999);
  });
});

describe('passK', () => {
  it('scores each check on its green runs: every attempt before the passing one failed on code that passed', () => {
    const runs = [green('ci.yml', 1), green('ci.yml', 1), green('ci.yml', 2), green('e2e.yml', 3), green('lint.yml', 1)];
    expect(passK(runs)).toEqual([
      { workflow: 'e2e.yml', runs: 1, attempts: 3, reruns: 2, passK: 0.037 },
      { workflow: 'ci.yml', runs: 3, attempts: 4, reruns: 1, passK: 0.422 },
      { workflow: 'lint.yml', runs: 1, attempts: 1, reruns: 0, passK: 1 },
    ]);
  });

  it('counts only the attempts that ran: one that waited for approval is not a failure', () => {
    const runs: CiRun[] = [{ ...green('ci.yml', 3), waited: 1 }, { ...green('ci.yml', 2), waited: 1 }];
    expect(passK(runs)).toEqual([{ workflow: 'ci.yml', runs: 2, attempts: 3, reruns: 1, passK: 0.296 }]);
  });

  it('leaves out runs that never passed, were cancelled or skipped: they say nothing about a flake', () => {
    const runs: CiRun[] = [green('ci.yml', 1), { workflow: 'ci.yml', attempt: 2, conclusion: 'failure' }, { workflow: 'x.yml', attempt: 1, conclusion: 'cancelled' }, { workflow: 'y.yml', attempt: 1, conclusion: 'skipped' }];
    expect(passK(runs)).toEqual([{ workflow: 'ci.yml', runs: 1, attempts: 1, reruns: 0, passK: 1 }]);
  });

  it('takes k from the caller, PASS_K by default, and breaks ties by name', () => {
    expect(PASS_K).toBe(3);
    expect(passK([green('b.yml', 2), green('a.yml', 2)], 1)).toEqual([
      { workflow: 'a.yml', runs: 1, attempts: 2, reruns: 1, passK: 0.5 },
      { workflow: 'b.yml', runs: 1, attempts: 2, reruns: 1, passK: 0.5 },
    ]);
  });
});

describe('firing', () => {
  it('counts, per check, the runs that ended red: each one a time the check stopped a change', () => {
    const runs = [green('ci.yml', 1), red('ci.yml'), red('ci.yml'), green('lint.yml', 2), red('lint.yml'), green('docs.yml', 1)];
    expect(firing(runs)).toEqual([
      { workflow: 'ci.yml', runs: 3, failed: 2, unread: 0 },
      { workflow: 'lint.yml', runs: 2, failed: 1, unread: 0 },
      { workflow: 'docs.yml', runs: 1, failed: 0, unread: 0 },
    ]);
  });

  it('leaves out cancelled, skipped and approval-held runs: none of them ran the check to an end', () => {
    const runs: CiRun[] = [{ workflow: 'ci.yml', attempt: 1, conclusion: 'cancelled' }, { workflow: 'ci.yml', attempt: 1, conclusion: 'skipped' }, { workflow: 'ci.yml', attempt: 1, conclusion: WAITED }, { workflow: 'ci.yml', attempt: 1, conclusion: null }];
    expect(firing(runs)).toEqual([]);
  });

  it('breaks ties by name', () => {
    expect(firing([red('b.yml'), red('a.yml')]).map((check) => check.workflow)).toEqual(['a.yml', 'b.yml']);
  });

  it('keeps a run GitHub failed before any job started apart: the workflow file did not parse, so the check never ran', () => {
    const unread: CiRun = { workflow: 'review.yml', attempt: 1, conclusion: 'failure', unread: true };
    expect(firing([green('review.yml', 1), unread, unread, red('review.yml')])).toEqual([{ workflow: 'review.yml', runs: 2, failed: 1, unread: 2 }]);
    expect(firing([unread])).toEqual([{ workflow: 'review.yml', runs: 0, failed: 0, unread: 1 }]);
  });
});

describe('firingText', () => {
  it('lists each check as failed / ran, and names the checks that never failed as the ones to prune or prove', () => {
    const text = firingText([
      { workflow: 'ci.yml', runs: 3, failed: 2, unread: 0 },
      { workflow: 'docs.yml', runs: 4, failed: 0, unread: 0 },
      { workflow: 'pages.yml', runs: 1, failed: 0, unread: 0 },
    ]);
    expect(text).toEqual([
      '',
      'CI checks in the window (failed / ran):',
      '  ci.yml: 2 / 3',
      '  docs.yml: 0 / 4',
      '  pages.yml: 0 / 1',
      'never failed in the window: docs.yml, pages.yml. next: prove each can fail (break what it guards and watch it go red), or drop it',
    ]);
  });

  it('names five checks that never failed and counts the rest', () => {
    const silent = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => ({ workflow: `${name}.yml`, runs: 1, failed: 0, unread: 0 }));
    expect(firingText(silent).at(-1)).toBe('never failed in the window: a.yml, b.yml, c.yml, d.yml, e.yml and 2 more. next: prove each can fail (break what it guards and watch it go red), or drop it');
    expect(firingText(silent.slice(0, 5)).at(-1)).toMatch(/^never failed in the window: a\.yml, b\.yml, c\.yml, d\.yml, e\.yml\. next/u);
  });

  it('names the checks whose runs never started, with the fix', () => {
    expect(firingText([{ workflow: 'review.yml', runs: 27, failed: 1, unread: 16 }])).toEqual([
      '',
      'CI checks in the window (failed / ran):',
      '  review.yml: 1 / 27, 16 never started',
      'never started (GitHub failed the run before any job, as it does for a workflow file it cannot read): review.yml. next: fix the file; `actionlint` names the error',
    ]);
  });

  it('marks and names every check with even one run that never started', () => {
    const text = firingText([
      { workflow: 'a.yml', runs: 2, failed: 1, unread: 1 },
      { workflow: 'b.yml', runs: 3, failed: 1, unread: 1 },
    ]);
    expect(text.slice(2)).toEqual([
      '  a.yml: 1 / 2, 1 never started',
      '  b.yml: 1 / 3, 1 never started',
      'never started (GitHub failed the run before any job, as it does for a workflow file it cannot read): a.yml, b.yml. next: fix the file; `actionlint` names the error',
    ]);
  });

  it('does not call a check whose every run never started one that never failed: it never ran', () => {
    expect(firingText([{ workflow: 'review.yml', runs: 0, failed: 0, unread: 3 }]).join('\n')).not.toContain('never failed');
  });

  it('says nothing when CI was not read, and leaves out the never-failed line when every check failed once', () => {
    expect(firingText([])).toEqual([]);
    expect(firingText([{ workflow: 'ci.yml', runs: 1, failed: 1, unread: 0 }])).toEqual(['', 'CI checks in the window (failed / ran):', '  ci.yml: 1 / 1']);
  });
});

describe('passKMeasure', () => {
  it('is unmeasured until CI is read, and says how to read it', () => {
    expect(passKMeasure(undefined)).toEqual({ value: null, of: 'CI not read', next: 'run `replz scorecard --ci` to read the CI runs and their re-runs through gh' });
    expect(passKMeasure([])).toEqual({ value: null, of: '0 green CI runs', next: 'no green CI run in the window: nothing to score' });
  });

  it('scores every green run together and names the checks that needed a re-run, the least reliable first', () => {
    const checks = passK([green('ci.yml', 1), green('ci.yml', 2), green('e2e.yml', 2), green('lint.yml', 1)]);
    expect(passKMeasure(checks)).toEqual({
      value: 0.296,
      of: '2 re-runs across 4 green CI runs (6 attempts)',
      next: 'find why each fails and then passes on the same commit, and fix the test or the runner: e2e.yml (1 re-run), ci.yml (1 re-run)',
    });
  });

  it('lists five checks and counts the rest, and keeps the checks when none needed a re-run', () => {
    const many = passK(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name, index) => green(`${name}.yml`, index + 2)));
    expect(passKMeasure(many).next).toBe(
      'find why each fails and then passes on the same commit, and fix the test or the runner: g.yml (7 re-runs), f.yml (6 re-runs), e.yml (5 re-runs), d.yml (4 re-runs), c.yml (3 re-runs) and 2 more',
    );
    expect(passKMeasure(passK([green('a.yml', 1), green('a.yml', 1)]))).toEqual({ value: 1, of: '0 re-runs across 2 green CI runs (2 attempts)', next: 'no check needed a re-run: keep the checks' });
  });

  it('lists exactly five checks with nothing more to count', () => {
    const five = passK(['a', 'b', 'c', 'd', 'e'].map((name) => green(`${name}.yml`, 2)));
    expect(passKMeasure(five).next).toBe('find why each fails and then passes on the same commit, and fix the test or the runner: a.yml (1 re-run), b.yml (1 re-run), c.yml (1 re-run), d.yml (1 re-run), e.yml (1 re-run)');
  });

  it('counts each extra attempt as a re-run', () => {
    expect(passKMeasure(passK([green('a.yml', 2), green('a.yml', 3)])).next).toBe('find why each fails and then passes on the same commit, and fix the test or the runner: a.yml (3 re-runs)');
  });
});
