/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Mutation lock — the parts of `scripts/mutation.ts` that decide a verdict, and the files it
 * reads (.sdlc/intents/mutation-tested/, R1–R8).
 *
 * Stryker itself is not run here: one run is tens of seconds, and the lane's red-then-green
 * proof is recorded in the intent instead. What is held here is everything between Stryker's
 * report and the exit code — which lines are mutated, how a report is scored, when a report is
 * refused as measuring nothing — and the committed state: every `// Stryker disable` carries a
 * reason, and the ratchet file only moves up.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { readDecisions } from './ledgers.js';
import { widenTestNamePattern } from './mutation-vitest-setup.js';
import {
  alive,
  changedDiffArgs,
  claimRun,
  changedReport,
  disableProblems,
  floorOf,
  type FullResult,
  isMutationSource,
  laneContainer,
  mergeShards,
  mutateSpecs,
  oxmutateConfig,
  parseChangedLines,
  parseShard,
  RATCHETS_FILE,
  type RatchetsDoc,
  record,
  removeWrapper,
  type ReportMutant,
  shardOf,
  SKIPPED_TESTS,
  summarise,
  wrapperConfig,
  writeWrapper,
} from './mutation.js';
import { decisionNumber } from './ratchet-steps.js';
import { discard, scratchDirs } from './scratch-dir.js';


const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGES = readdirSync(join(REPO_ROOT, 'packages'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(REPO_ROOT, 'packages', d.name, 'package.json')))
  .map((d) => d.name)
  .toSorted();
const doc = JSON.parse(readFileSync(join(REPO_ROOT, RATCHETS_FILE), 'utf8')) as RatchetsDoc;

const mutant = (over: Partial<ReportMutant> & Pick<ReportMutant, 'status'>): ReportMutant => ({
  id: '1',
  mutatorName: 'ArithmeticOperator',
  replacement: 'a - b',
  location: { start: { line: 10, column: 3 }, end: { line: 10, column: 8 } },
  ...over,
});

describe('which lines a pull request changed (R1)', () => {
  const diff = [
    'diff --git a/packages/roundel/src/contrast.ts b/packages/roundel/src/contrast.ts',
    '--- a/packages/roundel/src/contrast.ts',
    '+++ b/packages/roundel/src/contrast.ts',
    '@@ -10,0 +11,3 @@ export function channels',
    '+a',
    '@@ -40 +44 @@',
    '-b',
    '+c',
    '@@ -60,2 +63,0 @@',
    'diff --git a/packages/roundel/src/gone.ts b/packages/roundel/src/gone.ts',
    '--- a/packages/roundel/src/gone.ts',
    '+++ /dev/null',
    '@@ -1,3 +0,0 @@',
    'diff --git a/packages/roundel/src/contrast.test.ts b/packages/roundel/src/contrast.test.ts',
    '+++ b/packages/roundel/src/contrast.test.ts',
    '@@ -1 +1,2 @@',
  ].join('\n');

  it('reads the new side of each hunk, skips pure deletions and deleted files', () => {
    expect(Object.fromEntries(parseChangedLines(diff))).toEqual({
      'packages/roundel/src/contrast.ts': [[11, 13], [44, 44]],
      'packages/roundel/src/contrast.test.ts': [[1, 2]],
    });
  });

  it('turns them into Stryker ranges for source files of affected packages only', () => {
    const changed = parseChangedLines(diff);
    expect(Object.fromEntries(mutateSpecs(changed, new Set(['roundel'])))).toEqual({ roundel: ['src/contrast.ts:11-13', 'src/contrast.ts:44-44'] });
    expect(mutateSpecs(changed, new Set(['burgee'])).size).toBe(0);
  });

  it('a moved file contributes only the lines it edits, not every line (burgee#1751)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-rename-'));
    try {
      const git = (...a: string[]): string => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' });
      git('init', '-q', '-b', 'main');
      mkdirSync(join(dir, 'packages', 'old', 'src'), { recursive: true });
      const body = Array.from({ length: 40 }, (_, i) => `export const v${String(i)} = ${String(i)};`);
      writeFileSync(join(dir, 'packages', 'old', 'src', 'a.ts'), `${body.join('\n')}\n`);
      git('add', '.');
      git('commit', '-q', '-m', 'base');
      git('mv', 'packages/old', 'packages/new');
      body[19] = 'export const v19 = 190;';
      writeFileSync(join(dir, 'packages', 'new', 'src', 'a.ts'), `${body.join('\n')}\n`);
      git('add', '.');
      git('commit', '-q', '-m', 'move');
      const diff = git(...changedDiffArgs('HEAD~1...HEAD'), '--', 'packages/');
      expect(Object.fromEntries(parseChangedLines(diff))).toEqual({ 'packages/new/src/a.ts': [[20, 20]] });
    } finally {
      discard(dir);
    }
  });

  it('mutates what coverage measures, and nothing else', () => {
    expect(isMutationSource('src/contrast.ts')).toBe(true);
    expect(isMutationSource('src/deep/dir/x.mts')).toBe(true);
    for (const no of ['src/contrast.test.ts', 'src/types.d.ts', 'src/__fixtures__/tar.ts', 'src/chalk.ts', 'src/commander/command.ts', 'scripts/gen.ts', 'src/schema.json', 'README.md']) {
      expect(isMutationSource(no), no).toBe(false);
    }
  });
});

describe('the vitest 5 name-filter shim', () => {
  // What the runner sends for `describe('contrast') > it('accepts short hex and rejects nonsense')`.
  const sent = /contrast accepts short hex and rejects nonsense|fly \u2014 the contrast gate \(R5\) rejects/;
  it('matches the full name vitest 5 compares it to, and still the plain one', () => {
    const widened = widenTestNamePattern(sent);
    expect(sent.test('contrast > accepts short hex and rejects nonsense')).toBe(false);
    expect(widened.test('contrast > accepts short hex and rejects nonsense')).toBe(true);
    expect(widened.test('contrast accepts short hex and rejects nonsense')).toBe(true);
    expect(widened.test('contrast > matches the WCAG reference values')).toBe(false);
  });

  it('keeps the runner flags and accepts a string pattern', () => {
    expect(widenTestNamePattern(/a b/i).flags).toBe('i');
    expect(widenTestNamePattern('a b').test('a > b')).toBe(true);
  });
});

describe('scoring a report (R2)', () => {
  it('scores detected over detected + undetected, leaving ignored and invalid mutants out', () => {
    const s = summarise({
      files: {
        'src/a.ts': {
          mutants: [
            mutant({ status: 'Killed' }),
            mutant({ status: 'Killed' }),
            mutant({ status: 'Timeout' }),
            mutant({ status: 'Survived', testsCompleted: 4, coveredBy: ['t1'] }),
            mutant({ status: 'NoCoverage' }),
            mutant({ status: 'Ignored' }),
            mutant({ status: 'CompileError' }),
          ],
        },
      },
    }, 'packages/x/');
    expect(s).toMatchObject({ killed: 2, timeout: 1, survived: 1, noCoverage: 1, ignored: 1, invalid: 1, score: 60 });
    expect(s.undetected.map((u) => [u.file, u.status])).toEqual([['packages/x/src/a.ts', 'Survived'], ['packages/x/src/a.ts', 'NoCoverage']]);
    expect(s.silentSurvivors).toEqual([]);
  });

  it('has no score when nothing could be scored', () => {
    expect(summarise({ files: { 'src/a.ts': { mutants: [mutant({ status: 'Ignored' })] } } }).score).toBeNull();
  });

  // The signature of @stryker-mutator/vitest-runner@10.0.0 under vitest 5, read off the real
  // report for roundel/src/contrast.ts:74 on 2026-10-18: covered by two tests, ran none.
  it('refuses a covered survivor that ran no test — the runner measured nothing', () => {
    const s = summarise({ files: { 'src/contrast.ts': { mutants: [mutant({ status: 'Survived', mutatorName: 'StringLiteral', testsCompleted: 0, coveredBy: ['25', '115'] })] } } });
    expect(s.silentSurvivors).toHaveLength(1);
    // A survivor no test covers is NoCoverage, and a static one ran tests: neither is silent.
    expect(summarise({ files: { 'src/a.ts': { mutants: [mutant({ status: 'Survived', testsCompleted: 159, coveredBy: [] })] } } }).silentSurvivors).toEqual([]);
  });
});

describe('`// Stryker disable` carries a reason (R4)', () => {
  it('accepts a mutator and a reason, and refuses one without', () => {
    expect(disableProblems('a.ts', '// Stryker disable next-line StringLiteral: the message is not part of the contract')).toEqual([]);
    expect(disableProblems('a.ts', '/* Stryker disable all: generated table, checked by its generator */')).toEqual([expect.stringContaining('a.ts:1: this Stryker directive sits in a block comment')]);
    expect(disableProblems('a.ts', '/**\n * Stryker disable all: generated table, checked by its generator\n */\nconst a = 1;')).toEqual([expect.stringContaining('a.ts:2: this Stryker directive sits in a block comment')]);
    expect(disableProblems('a.ts', '/** Stryker reads these from the config below */\nconst a = 1;')).toEqual([]);
    expect(disableProblems('a.ts', '// Stryker restore all')).toEqual([]);
    for (const bad of ['// Stryker disable next-line StringLiteral', '// Stryker disable all', '// Stryker disable next-line Regex: flaky', '// Stryker disable next-line: no mutator named here at all']) {
      expect(disableProblems('a.ts', `const x = 1;\n${bad}`), bad).toEqual([expect.stringMatching(/^a\.ts:2: /u)]);
    }
  });

  // Stryker reads a directive only as the leading comment of the next node. One above a closing
  // bracket leads nothing, so Stryker never sees it: four `restore all` comments in compat-oracle's
  // hosts.ts sat above a row's `},`, and each `disable all` before them ran to the end of the file,
  // so Stryker dropped 1,298 mutants its report never mentioned (oxmutate sc8-profile.md).
  it('refuses a disable or restore comment that leads no code, which Stryker never reads', () => {
    for (const lost of ['  name: 1,\n  // Stryker restore all\n},', 'f(\n  // Stryker disable all: the arguments are read only by the logger\n);']) {
      expect(disableProblems('a.ts', lost), lost).toEqual([expect.stringMatching(/^a\.ts:2: .*leads no code/u)]);
    }
    expect(disableProblems('a.ts', '},\n// Stryker restore all\n{')).toEqual([]);
    expect(disableProblems('a.ts', '  // Stryker restore all\n  // a note between\n  runner: "mocha",')).toEqual([]);
    expect(disableProblems('a.ts', '// Stryker disable next-line StringLiteral: the message is not part of the contract\n}')).toEqual([expect.stringMatching(/leads no code/u)]);
  });

  it('every disable comment in a package source has one', () => {
    const files = execFileSync('git', ['ls-files', '--', 'packages/*/src/**'], { cwd: REPO_ROOT, encoding: 'utf8' }).split('\n').filter((f) => /\.[cm]?[jt]sx?$/u.test(f));
    const problems = files.flatMap((f) => disableProblems(f, readFileSync(join(REPO_ROOT, f), 'utf8')));
    expect(problems).toEqual([]);
  });
});

describe('the suites a mutation run skips', () => {
  it.each(Object.entries(SKIPPED_TESTS).flatMap(([pkg, files]) => Object.entries(files).map(([f, why]) => [pkg, f, why] as const)))('%s/%s exists and says why', (pkg, file, why) => {
    expect(existsSync(join(REPO_ROOT, 'packages', pkg, file))).toBe(true);
    expect(why.length).toBeGreaterThan(30);
  });
});

describe('the mutation ratchets (R5–R7)', () => {
  it('name every package, and nothing else', () => {
    expect(Object.keys(doc.ratchets).toSorted()).toEqual(PACKAGES);
  });

  // The weekly run is local since D-20261101-no-mutation-in-gha: `npm run mutation:weekly` reads
  // the packages from this file, so its plan is what is measured.
  it.skipIf(process.platform === 'win32')('are what the local weekly run measures', () => {
    const r = spawnSync('bash', ['scripts/mutation-weekly.sh', '--dry-run', '--worktree', join(tmpdir(), `mutation-weekly-plan-${String(process.pid)}`)], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: { ...process.env, MUTATION_WEEKLY_LOG: '/dev/null' },
    });
    // The script sends stderr through stdout to its log, so stdout says why a plan failed.
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    const planned = [...r.stdout.matchAll(/scripts\/mutation\.ts full --package (\S+)/gu)].map((m) => m[1]);
    expect(planned.toSorted()).toEqual(PACKAGES);
  });

  const decisions: ReadonlySet<string> = new Set(readDecisions(REPO_ROOT).entries.map((d) => d.id));

  it.each(Object.entries(doc.ratchets))('%s is measured with a floor that only rises, or says why it is not', (pkg, r) => {
    if (r.status === 'unmeasured') {
      expect(r.reason.length, `${pkg}: an unmeasured package says why`).toBeGreaterThan(30);
      return;
    }
    expect(r.history.length).toBeGreaterThan(0);
    expect(r.floor, `${pkg}: the floor is the last history step`).toBe(r.history.at(-1)!.floor);
    expect(r.observations.length, `${pkg}: a floor with no measurement behind it`).toBeGreaterThan(0);
    r.history.forEach((step, i) => {
      expect(step.why.length).toBeGreaterThan(20);
      expect(step.setOn).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      const before = r.history[i - 1];
      if (!before || step.floor >= before.floor) return;
      expect(step.decision && decisions.has(step.decision), `${pkg} step ${String(i)} lowers the floor without a decision in .sdlc/decisions/`).toBe(true);
      expect(decisionNumber(step.decision!) > decisionNumber(before.decision ?? 'D-000')).toBe(true);
    });
    // A floor is never above what was measured when it was set.
    const first = r.observations[0]!;
    expect(r.history[0]!.floor).toBeLessThanOrEqual(first.score);
  });

  it('keeps the committed history — steps and observations are appended, never rewritten', () => {
    let before: RatchetsDoc;
    try {
      before = JSON.parse(execFileSync('git', ['show', `HEAD:${RATCHETS_FILE}`], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as RatchetsDoc;
    } catch {
      return; // the commit that introduces the file has nothing to compare
    }
    for (const [pkg, old] of Object.entries(before.ratchets)) {
      const now = doc.ratchets[pkg];
      expect(now, `${pkg} was removed`).toBeDefined();
      if (old.status !== 'measured') continue;
      expect(now?.status, `${pkg} went back to unmeasured`).toBe('measured');
      if (now?.status !== 'measured') continue;
      old.history.forEach((s, i) => expect(now.history[i], `${pkg} history ${String(i)}`).toEqual(s));
      old.observations.forEach((o, i) => expect(now.observations[i], `${pkg} observation ${String(i)}`).toEqual(o));
    }
  });
});

/** One package's weekly result, 7 killed and 3 survived around `score`. */
const res = (pkg: string, score: number | null, ok = true): FullResult => ({
  pkg,
  commit: 'abc',
  ok,
  minutes: 1,
  summary: { killed: 7, timeout: 0, survived: 3, noCoverage: 0, invalid: 0, ignored: 0, score, undetected: [], silentSurvivors: [] },
});

describe('recording a weekly run (R6)', () => {
  const base: RatchetsDoc = {
    $comment: '',
    ratchets: {
      a: { status: 'measured', floor: 70, history: [{ floor: 70, setOn: '2026-10-01', why: 'first full run, recorded by hand' }], observations: [] },
      b: { status: 'unmeasured', reason: 'never run' },
    },
  };
  it('raises a floor the run beat, rounded down to one decimal', () => {
    const out = record(base, [res('a', 75.47)], '2026-10-24');
    expect(out.breaches).toEqual([]);
    expect(out.doc.ratchets.a).toMatchObject({ floor: 75.4, observations: [{ score: 75.47, date: '2026-10-24' }] });
    expect(floorOf(75.47)).toBe(75.4);
  });

  it('records a run below the floor and reports the breach, without lowering it', () => {
    const out = record(base, [res('a', 69.9)], '2026-10-24');
    expect(out.breaches).toHaveLength(1);
    expect(out.doc.ratchets.a).toMatchObject({ floor: 70, observations: [{ score: 69.9 }] });
  });

  it('sets a first floor when an unmeasured package is measured', () => {
    expect(record(base, [res('b', 50.05)], '2026-10-24').doc.ratchets.b).toMatchObject({ status: 'measured', floor: 50 });
  });

  it('a measured package that produced no score is a breach; an unmeasured one records why', () => {
    const out = record(base, [{ ...res('a', null, false), error: 'dry run failed' }, { ...res('b', null, false), error: 'dry run failed' }], '2026-10-24');
    expect(out.breaches).toEqual([expect.stringContaining('a: ')]);
    expect(out.doc.ratchets.b).toMatchObject({ status: 'unmeasured', reason: expect.stringContaining('dry run failed') });
  });
});

/** Shard `index`/`of` of package `a`: `killed` killed, `survived` survived, one timeout. */
const part = (index: number, of: number, [killed, survived]: readonly [number, number], ok = true): FullResult => ({
  pkg: 'a', commit: 'abc', ok, minutes: 2, shard: { index, of },
  summary: { killed, timeout: 1, survived, noCoverage: 0, invalid: 0, ignored: 0, score: null, undetected: [], silentSurvivors: [] },
});

describe('a package measured in shards', () => {

  it('reads k/n and refuses anything else', () => {
    expect(parseShard('2/4')).toEqual({ index: 2, of: 4 });
    expect(parseShard('4/4')).toEqual({ index: 4, of: 4 });
    expect([parseShard('0/4'), parseShard('5/4'), parseShard('2'), parseShard(undefined), parseShard('a/b')]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('splits the sources so every file is in exactly one shard', () => {
    const files = ['a', 'b', 'c', 'd', 'e'];
    const shards = [1, 2, 3].map((index) => shardOf(files, { index, of: 3 }));
    expect(shards).toEqual([['a', 'd'], ['b', 'e'], ['c']]);
  });

  it('records a complete set once, as the sum of its shards', () => {
    const { results, notes } = mergeShards([part(1, 2, [90, 9]), part(2, 2, [8, 1])]);
    expect(notes).toEqual([]);
    expect(results).toEqual([expect.objectContaining({ pkg: 'a', ok: true, minutes: 4, summary: expect.objectContaining({ killed: 98, timeout: 2, survived: 10, score: 90.91 }) })]);
    expect(results[0]).not.toHaveProperty('shard');
    expect(record({ $comment: '', ratchets: { a: { status: 'unmeasured', reason: 'never run' } } }, results, '2026-11-25').doc.ratchets.a).toMatchObject({ floor: 90.9, observations: [{ killed: 98 }] });
  });

  it('leaves out a set missing a shard or counting one twice, and fails a set with a failed shard', () => {
    expect(mergeShards([part(1, 3, [9, 0]), part(3, 3, [9, 0])])).toEqual({ results: [], notes: ['a@abc/3: 2 of 3 shards present in 2 results, not recorded'] });
    expect(mergeShards([part(1, 2, [9, 0]), part(1, 2, [9, 0]), part(2, 2, [9, 0])])).toEqual({ results: [], notes: ['a@abc/2: 2 of 2 shards present in 3 results, not recorded'] });
    const failed = mergeShards([part(1, 2, [9, 0]), { ...part(2, 2, [0, 0], false), error: 'dry run failed' }]).results;
    expect(failed).toEqual([expect.objectContaining({ ok: false, error: 'shard 2/2: dry run failed' })]);
  });

  it('passes a whole-package result through untouched', () => {
    const whole = res('b', 50);
    expect(mergeShards([whole]).results).toEqual([whole]);
  });
});

describe('a changed range with no mutant in it', () => {
  // #1361 changed one type-only line, an interface's call signature. Stryker scored nothing and
  // passed; oxmutate refused its dry run as having no test to run, and the lane went red.
  const o = { pkg: 'hookset', host: true, vitestConfig: 'v.config.ts', mutate: ['src/types.ts:90-92'], concurrency: 2, timeoutMS: 1000, dryRunTimeoutMinutes: 5, reportFile: 'r.json' };

  it('is scored as nothing, not refused, under oxmutate as under Stryker', () => {
    expect(oxmutateConfig(o)).toEqual({
      mutate: ['src/types.ts:90-92'],
      allowEmpty: true,
      vitest: { configFile: 'v.config.ts' },
      concurrency: 2,
      timeoutMS: 1000,
      dryRunTimeoutMinutes: 5,
      reporters: ['clear-text', 'json'],
      jsonReporter: { fileName: 'r.json' },
      container: false,
      resources: { workerMemoryLimit: '25%' },
    });
  });

  it('keeps verdicts between runs under oxmutate when given a file for them (roadmap 3.2)', () => {
    expect(oxmutateConfig({ ...o, incrementalFile: '.mutation/i.json' })).toMatchObject({ incremental: true, incrementalFile: '.mutation/i.json' });
    // A host run (the weekly ratchet) stays on the host: a machine-wide OXMUTATE_CONTAINER must not send it to a container.
    expect(oxmutateConfig(o)).toMatchObject({ container: false });
    expect(oxmutateConfig(o)).not.toHaveProperty('incremental');
  });
});

describe('the changed lane runs in oxmutate\'s container, not on the host', () => {
  // Host-side builds, cargo and mutant processes drove the endpoint agents to 420–460% CPU (2026-11-23).
  const o = { pkg: 'hookset', vitestConfig: '.mutation/vitest.config.ts', mutate: ['src/core.ts:236-236'], concurrency: 2, timeoutMS: 1000, dryRunTimeoutMinutes: 5, reportFile: '.mutation/report.json' };

  it('carries the lane container unless the run asks for the host', () => {
    expect(oxmutateConfig(o)['container']).toEqual(laneContainer('hookset'));
    expect(oxmutateConfig({ ...o, host: false })['container']).toEqual(laneContainer('hookset'));
  });

  it('builds and runs this checkout\'s oxmutate inside, and sends the run\'s gitignored configs', () => {
    const c = laneContainer('hookset');
    expect(c).toMatchObject({
      command: 'node ../oxmutate/dist/bin.js',
      setup: 'sh src/scripts/mutation-container.sh setup',
      install: expect.stringMatching(/^sh scripts\/mutation-container\.sh install [\da-f]{12}$/u),
      include: ['packages/hookset/.mutation/*'],
      volume: expect.stringMatching(/^burgee-mutation-[\da-f]{12}$/u),
    });
    expect(c['image']).toBe(`node:${process.versions.node.split('.')[0]!}-bookworm`);
  });

  it('fills, in the install that has the network, each runner cache a compat-oracle suite installs', () => {
    // The run step has no network: a suite missing here retries npm until the dry run's limit (2026-12-21).
    const line = readFileSync(join(REPO_ROOT, 'scripts/mutation-container.sh'), 'utf8').split('\n').find((l) => l.includes('vitest run --root packages/compat-oracle')) ?? '';
    const only = new RegExp(/ -t '([^']+)'/u.exec(line)?.[1] ?? '$^', 'u');
    const src = join(REPO_ROOT, 'packages/compat-oracle/src');
    const cached = readdirSync(src).filter((f) => f.endsWith('.test.ts')).flatMap((f) => [...readFileSync(join(src, f), 'utf8').matchAll(/'compat-oracle-(\w+)-runner'/gu)].map((m) => ({ f, runner: m[1]! })));
    expect(cached.length).toBeGreaterThan(0);
    for (const { f, runner } of cached) {
      expect(line, `${f} installs the ${runner} runner; add it to the install step of scripts/mutation-container.sh`).toContain(`src/${f}`);
      expect(`the ${runner} runner`).toMatch(only);
      expect(readFileSync(join(src, f), 'utf8'), 'the filter names a describe title').toMatch(new RegExp(`^describe.*'the ${runner} runner`, 'mu'));
    }
  });

  it('builds, before those suites run, each workspace package their runners load', () => {
    // A fresh volume has no dist: the suites died on `linegauge/strip`, then on bellpull behind `spawn.ts`,
    // in every new worktree (2026-12-22). So this follows the relative imports; `spawn.ts` requires
    // bellpull at run time, and names it in an `import type`.
    const [before = '', suites = ''] = readFileSync(join(REPO_ROOT, 'scripts/mutation-container.sh'), 'utf8').split('npx vitest run --root packages/compat-oracle');
    const src = join(REPO_ROOT, 'packages/compat-oracle/src');
    const packages = new Set(readdirSync(join(REPO_ROOT, 'packages')));
    const files = new Set([...suites.split('\n')[0]!.matchAll(/src\/(\w+\.test\.ts)/gu)].map((m) => join(src, m[1]!)));
    const loaded = new Set<string>();
    // A Set visits what is added while it is walked.
    for (const file of files) {
      for (const [, name] of readFileSync(file, 'utf8').matchAll(/^(?:import .*|\} )from '([^']+)'/gmu)) {
        if (name!.startsWith('.')) files.add(join(dirname(file), name!.replace(/\.js$/u, '.ts')));
        else if (packages.has(name!.split('/')[0]!)) loaded.add(name!.split('/')[0]!);
      }
    }
    expect([...loaded].sort()).toEqual(expect.arrayContaining(['bellpull', 'linegauge']));
    const built = [...before.matchAll(/--workspace (\S+)/gu)].map((m) => m[1]);
    expect(built, 'build what the compat-oracle suites load, before them, in scripts/mutation-container.sh').toEqual(expect.arrayContaining([...loaded]));
  });

  it('names every path in the run\'s files relative to the package, so they hold inside', () => {
    expect(oxmutateConfig(o)).toMatchObject({ vitest: { configFile: '.mutation/vitest.config.ts' }, jsonReporter: { fileName: '.mutation/report.json' } });
    const wrapper = wrapperConfig('/host/repo/packages/hookset', []);
    expect(wrapper).not.toContain('/host/repo');
    expect(wrapper).toContain("new URL('..', import.meta.url)");
  });

  it('passes the lane with no score', () => {
    expect(summarise({ files: { 'src/types.ts': { mutants: [] } } })).toMatchObject({ score: null, undetected: [], silentSurvivors: [] });
  });
});

describe('the lane report', () => {
  const gap = { file: 'packages/roundel/src/contrast.ts', line: 95, column: 21, mutator: 'MethodExpression', replacement: 'Math.min(a, b)', status: 'Survived' as const };
  const summary = { killed: 2, timeout: 0, survived: 1, noCoverage: 0, invalid: 0, ignored: 0, score: 66.67, undetected: [gap], silentSurvivors: [] };
  const specs = new Map([['roundel', ['src/contrast.ts:93-96']]]);

  it('names each undetected mutant on a changed line', () => {
    const text = changedReport(specs, [{ pkg: 'roundel', ok: true, summary, minutes: 0.1 }]).join('\n');
    expect(text).toContain('`packages/roundel/src/contrast.ts:95:21` | MethodExpression | Survived');
    expect(text).not.toContain('✅');
  });

  it('lists no gaps for a run refused as measuring nothing, and says why it was refused', () => {
    const text = changedReport(specs, [{ pkg: 'roundel', ok: false, error: 'ran no test', summary: { ...summary, silentSurvivors: [gap] }, minutes: 0.1 }]).join('\n');
    expect(text).toContain('❌ **roundel**: ran no test');
    expect(text).not.toContain('MethodExpression');
  });

  it('passes when every mutant is detected', () => {
    expect(changedReport(specs, [{ pkg: 'roundel', ok: true, summary: { ...summary, survived: 0, undetected: [] }, minutes: 0.1 }]).at(-1)).toMatch(/^✅/u);
  });
});

describe('the verdict cache outlives a lane run (roadmap 3.2)', () => {
  const scratch = scratchDirs();

  it('removes the generated vitest config and keeps the incremental file', () => {
    const packageDir = scratch('mutation-wrapper-');
    const first = writeWrapper(packageDir, []);
    writeFileSync(first.incrementalFile, '{"version":1,"mutants":{}}');
    removeWrapper(first);
    expect(existsSync(first.vitestConfig)).toBe(false);
    expect(existsSync(first.incrementalFile)).toBe(true);
    // The next run reads it from the same place.
    const second = writeWrapper(packageDir, []);
    expect(second.incrementalFile).toBe(first.incrementalFile);
    expect(readFileSync(second.incrementalFile, 'utf8')).toBe('{"version":1,"mutants":{}}');
  });
});

describe('one mutation run at a time per package', () => {
  const scratch = scratchDirs();

  it('refuses a second run while the first holds the package, and frees it on release', () => {
    const packageDir = scratch('mutation-claim-');
    const first = claimRun(packageDir);
    expect('release' in first).toBe(true);
    // A run beside it would overwrite the first's configs and report.
    expect(claimRun(packageDir)).toEqual({ busy: process.pid });
    if ('release' in first) first.release();
    const again = claimRun(packageDir);
    expect('release' in again).toBe(true);
    if ('release' in again) again.release();
    expect(existsSync(join(packageDir, '.mutation', 'run.lock'))).toBe(false);
  });

  it('takes over a lock its owner left behind when it died', () => {
    const packageDir = scratch('mutation-claim-');
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
    const pid = Number(dead.stdout);
    expect(alive(pid)).toBe(false);
    mkdirSync(join(packageDir, '.mutation'), { recursive: true });
    writeFileSync(join(packageDir, '.mutation', 'run.lock'), String(pid));
    const claim = claimRun(packageDir);
    expect('release' in claim).toBe(true);
    expect(readFileSync(join(packageDir, '.mutation', 'run.lock'), 'utf8')).toBe(String(process.pid));
    if ('release' in claim) claim.release();
  });

  it('reads a pid only as a positive whole number', () => {
    expect(alive(process.pid)).toBe(true);
    expect(alive(0)).toBe(false);
    expect(alive(-1)).toBe(false);
    expect(alive(Number.NaN)).toBe(false);
    expect(alive(1.5)).toBe(false);
  });
});
