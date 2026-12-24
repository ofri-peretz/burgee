/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: on Linux only quality-full.yml's four heavy jobs save the Turbo cache, and a job without
 * a cache of its own starts from `build`'s, which holds every workspace's build, docs apps included.
 *
 * Every job used to save one, about 300 MB each per commit. The repository went over GitHub's
 * 10 GB, caches were evicted within two hours, and the heavy jobs restored whichever small cache
 * was newest and rebuilt for three to five minutes (2026-12-22: 3 of 10 runs).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

interface Step {
  if?: string;
  uses?: string;
  with?: Record<string, string>;
}
const read = (path: string): unknown => loadYaml(readFileSync(join(ROOT, path), 'utf8'));
const { steps } = (read('.github/actions/setup/action.yml') as { runs: { steps: Step[] } }).runs;
const turbo = steps.filter((step) => step.with?.['path'] === '.turbo');
const savers = turbo.filter((step) => step.uses?.startsWith('actions/cache@'));
const readers = turbo.filter((step) => step.uses?.startsWith('actions/cache/restore@'));

const LIST = `contains(fromJSON('["test","build","typecheck","coverage"]'), github.job)`;

describe('the Turbo cache in the setup action', () => {
  it('is saved on Linux by the four heavy jobs only', () => {
    expect(savers.map((step) => step.if)).toEqual([`inputs.turbo-cache == 'true' && (runner.os != 'Linux' || ${LIST})`]);
  });

  it('is restored, not saved, by every other Linux job', () => {
    expect(readers.map((step) => step.if)).toEqual([`inputs.turbo-cache == 'true' && runner.os == 'Linux' && !${LIST}`]);
  });

  it('falls back to the cache of `build` before that of any other job', () => {
    expect(turbo.length).toBeGreaterThan(0);
    for (const step of turbo) {
      expect(step.with?.['restore-keys']?.trim().split('\n')).toEqual([
        'turbo-${{ runner.os }}-${{ github.job }}${{ inputs.turbo-cache-shard }}-',
        'turbo-${{ runner.os }}-build-',
        'turbo-${{ runner.os }}-',
      ]);
    }
  });

  it('saves and looks up each shard under a key of its own', () => {
    expect(turbo.length).toBeGreaterThan(0);
    for (const step of turbo) {
      expect(step.with?.['key']).toContain('-${{ github.job }}${{ inputs.turbo-cache-shard }}-');
    }
  });

  it('names jobs quality-full.yml has', () => {
    const { jobs } = read('.github/workflows/quality-full.yml') as { jobs: Record<string, unknown> };
    expect(Object.keys(jobs)).toEqual(expect.arrayContaining(['test', 'build', 'typecheck', 'coverage']));
  });
});

/** A pull request's copy serves that pull request alone; those copies were 883 MB on 2026-12-23. */
describe('the Next.js cache in the setup action', () => {
  const next = steps.filter((step) => step.with?.['path'] === 'apps/*/.next/cache');

  it('is saved on main only, and restored everywhere else', () => {
    expect(next.map((step) => [step.uses?.split('@')[0], step.if])).toEqual([
      ['actions/cache', `inputs.next-cache == 'true' && github.ref == 'refs/heads/main'`],
      ['actions/cache/restore', `inputs.next-cache == 'true' && github.ref != 'refs/heads/main'`],
    ]);
  });

  it('is restored under the keys main saves it with', () => {
    const [saver, reader] = next;
    expect(reader?.with).toEqual(saver?.with);
  });
});
