/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: quality-full.yml's `test` and `coverage` jobs are split across runners, and the split
 * loses nothing. Every workspace's suite runs in exactly one shard, every shard is in the matrix,
 * a shard that fails fails `Quality (Full) Gate`, and each shard keeps a Turbo cache of its own.
 *
 * One runner took about 390 s for a full `test` and 160 to 200 s for a full `coverage`
 * (2026-12-23); the budget for a pull request job is 150 s.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { affected } from './affected.mts';
import { SHARDS, shard } from './ci-shards.mjs';
import { scratchDirs } from './scratch-dir.js';

const ROOT = resolve(import.meta.dirname, '..');
const scratchDir = scratchDirs();
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

interface Step {
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
}
interface Job {
  name?: string;
  needs?: string[];
  strategy?: { 'fail-fast'?: boolean; matrix?: { shard?: string[] } };
  steps?: Step[];
}
const { jobs } = loadYaml(read('.github/workflows/quality-full.yml')) as { jobs: Record<string, Job> };
const steps = (job: string): Step[] => jobs[job]?.steps ?? [];
const step = (job: string, pattern: RegExp): Step | undefined => steps(job).find((s) => pattern.test(`${s.name ?? ''}\n${s.uses ?? ''}\n${s.run ?? ''}`));

const everything = affected({ root: ROOT, event: 'push' });
const LANES = [
  ['test', everything.workspaces],
  ['coverage', everything.packages],
] as const;

describe.each(LANES)('the %s shards', (lane, names) => {
  const shards = Object.keys(SHARDS[lane]);

  it('put every workspace in exactly one of them', () => {
    expect(names.length).toBeGreaterThan(0);
    // The docs sites no `test` shard takes are `Build (Turbo)`'s.
    const placed = [...shards.flatMap((s) => shard(lane, s, [...names])), ...(lane === 'test' ? shard('sites', 'build', [...names]) : [])];
    expect(placed.toSorted()).toEqual([...names].toSorted());
  });

  it('are exactly the matrix, and one failing does not cancel the others', () => {
    expect(jobs[lane]?.strategy?.matrix?.shard).toEqual(shards);
    expect(jobs[lane]?.strategy?.['fail-fast']).toBe(false);
  });

  it('report to the required gate, which fails unless every shard passed', () => {
    const gate = jobs['quality-full-gate']!;
    expect(gate.needs).toContain(lane);
    const env = steps('quality-full-gate')[0]!.env!;
    const variable = Object.keys(env).find((k) => env[k] === `\${{ needs.${lane}.result }}`);
    expect(variable).toBeDefined();
    expect(steps('quality-full-gate')[0]!.run).toContain(`"$${variable!}"`);
  });

  it('each take their names from the script, in a step that fails when the script does', () => {
    const run = step(lane, /names=.*ci-shards\.mjs/u)?.run ?? '';
    expect(run).toMatch(new RegExp(`^\\s*names=\\$\\(node scripts/ci-shards\\.mjs ${lane} "\\$SHARD" <<<"\\$set_json"\\)$`, 'mu'));
    expect(step(lane, /names=.*ci-shards\.mjs/u)?.env?.['SHARD']).toBe('${{ matrix.shard }}');
  });

  it('exit 0 without calling turbo when a shard is empty', () => {
    const stubs = `node() { if [ "$1" = scripts/affected.mts ]; then echo '{"workspaces":[],"packages":[]}'; else "$REAL_NODE" "$@"; fi; }
npx() { echo CALLED-TURBO; exit 3; }
`;
    const script = join(scratchDir('ci-shard-step-'), 'step.sh');
    writeFileSync(script, stubs + step(lane, /names=.*ci-shards\.mjs/u)!.run!);
    for (const SHARD of shards) {
      const env = { PATH: process.env['PATH'], REAL_NODE: process.execPath, SHARD, EVENT: 'push', BASE: '', FULL: 'false', PR_NUMBER: '' };
      const r = spawnSync('bash', [script], { cwd: ROOT, env, encoding: 'utf8' });
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).not.toContain('CALLED-TURBO');
      expect(r.stdout).toContain(`of the ${SHARD} shard changed`);
    }
  });

  it('each keep a Turbo cache of their own', () => {
    const input = step(lane, /actions\/setup$/mu)?.with?.['turbo-cache-shard'];
    expect(input).toBe(`\${{ matrix.shard != '${shards[0]!}' && format('.{0}', matrix.shard) || '' }}`);
  });
});

/** The turbo filters the script prints for one half of the docs sites. */
const filters = (id: string): string => spawnSync(process.execPath, [join(ROOT, 'scripts/ci-shards.mjs'), 'sites', id], { encoding: 'utf8' }).stdout;

/** What a workflow step's script asks npx to run. */
const calls = (run: string): string[] => {
  const script = join(scratchDir('ci-sites-step-'), 'step.sh');
  writeFileSync(script, `npx() { echo "$*"; }\n${run}`);
  const r = spawnSync('bash', ['-e', script], { cwd: ROOT, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim().split('\n');
};

describe('the shard script', () => {
  const apps = readdirSync(join(ROOT, 'apps')).map((dir) => (JSON.parse(read(`apps/${dir}/package.json`)) as { name: string }).name);

  it('puts every docs app in the docs shard or the build job, about half in each', () => {
    const [docs, build] = [shard('sites', 'docs', apps), shard('sites', 'build', apps)];
    expect([...docs, ...build].toSorted()).toEqual(apps.toSorted());
    expect(shard('test', 'docs', apps)).toEqual(docs);
    expect(Math.abs(docs.length - build.length)).toBeLessThanOrEqual(3);
  });

  it('prints them as turbo filters', () => {
    for (const id of ['docs', 'build']) expect(filters(id).split(' ')).toEqual(shard('sites', id, apps).map((name) => `--filter=${name}`));
    expect(filters('')).toBe('');
  });

  it.each([
    ['test', 'docs'],
    ['build', 'build'],
  ])('has the %s job build, typecheck and test the %s sites, with a Next.js cache of their own', (job, id) => {
    const selected = filters(id);
    expect(calls(step(job, /turbo run build typecheck/u)!.run!)).toEqual([
      `turbo run build typecheck ${id === 'docs' ? selected : filters('docs').replaceAll('=', '=!')} --concurrency=4`,
    ]);
    if (job === 'build') expect(calls(step(job, /turbo run test/u)!.run!)).toEqual([`turbo run test ${selected} --concurrency=4`]);
    expect(step(job, /actions\/setup$/mu)?.with?.['docs-sites']).toBe(job === 'build' ? 'build' : "${{ matrix.shard == 'docs' && 'docs' || '' }}");
  });

  it('exits non-zero for a shard it does not have, rather than selecting nothing', () => {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/ci-shards.mjs'), 'test', 'nope'], { input: '{"workspaces":["burgee"]}', encoding: 'utf8' });
    expect(r.status).not.toBe(0);
  });
});

describe('what a shard needs to run its suites', () => {
  it('installs zsh and fish, and requires them, in the shard that has every suite reading REQUIRE_SHELLS', () => {
    const readers = readdirSync(join(ROOT, 'packages')).filter((pkg) =>
      readdirSync(join(ROOT, 'packages', pkg), { recursive: true, encoding: 'utf8' }).some(
        (f) => /^src[/\\].*\.test\.ts$/u.test(f) && read(`packages/${pkg}/${f}`).includes('REQUIRE_SHELLS'),
      ),
    );
    expect(readers).toEqual(['burgee']);
    expect(shard('coverage', 'burgee', readers)).toEqual(readers);
    const shells = step('coverage', /\/apt-install@/u);
    expect(shells?.with?.['packages']).toBe('zsh fish');
    expect(shells?.if).toBe("matrix.shard == 'burgee'");
    expect(step('coverage', /turbo run coverage/u)?.env?.['REQUIRE_SHELLS']).toBe('1');
  });

  it('builds oxmutate’s native core, or restores the one built from the same sources', () => {
    const cache = step('test', /actions\/cache@/u);
    expect(cache?.if).toBe("matrix.shard == 'oxmutate'");
    expect(cache?.with?.['path']).toBe('packages/oxmutate/binding');
    for (const source of ['native/Cargo.lock', 'native/Cargo.toml', 'native/build.rs', 'native/src/**', 'scripts/copy-binding.mjs']) {
      expect(cache?.with?.['key']).toContain(`'packages/oxmutate/${source}'`);
    }
    expect(cache?.with?.['restore-keys'], 'a core built from other sources must never be restored').toBeUndefined();
    const run = step('test', /names=.*ci-shards\.mjs/u)?.run ?? '';
    expect(run).toContain('npm run build:native -w oxmutate');
    expect(run).toContain('export OXMUTATE_REQUIRE_NATIVE=1');
  });
});
