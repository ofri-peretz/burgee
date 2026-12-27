/**
 * A pull request lints the files it changed (D-20261225-lint-changed-files). This holds what still
 * lints the whole tree: a change that can move the verdict on an untouched file, and every run
 * that is not the first attempt of a pull request.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { shards, targets } from './lint-changed.mjs';

const root = path.resolve(import.meta.dirname, '..');

interface Step {
  run?: string;
  uses?: string;
  with?: Record<string, unknown>;
}

describe('what a pull request lints', () => {
  it('is the changed files ESLint reads', () => {
    const page = 'apps/burgee-docs/app/[[...slug]]/page.tsx';
    expect(targets(['docs/guide.md', 'packages/burgee/src/run.ts', page, 'scripts/a.mjs'])).toEqual(['packages/burgee/src/run.ts', page, 'scripts/a.mjs']);
  });

  it('is nothing when no changed file is JavaScript or TypeScript', () => {
    expect(targets(['docs/guide.md', '.github/workflows/bench.yml'])).toEqual([]);
  });

  it('is the whole tree when the changed files are unknown', () => {
    expect(targets([])).toEqual(['.']);
  });

  it.each([
    'oxlint.config.mts',
    'scripts/oxlint-plugin.mjs',
    'package.json',
    'package-lock.json',
    'packages/burgee/package.json',
    'tsconfig.base.json',
    'packages/burgee/tsconfig.json',
    'packages/truepass/src/index.ts',
    'scripts/lint-changed.mjs',
    '.nvmrc',
    '.github/workflows/quality.yml',
    '.github/actions/setup/action.yml',
  ])('is the whole tree when %s changed', (file) => {
    expect(targets(['packages/burgee/src/run.ts', file])).toEqual(['.']);
  });
});

describe('how the files are split over Oxlint processes', () => {
  const files = Array.from({ length: 1001 }, (_, index) => `f${index}.ts`);

  it('gives every file to exactly one process, one process per core', () => {
    expect(shards(files, 4)).toHaveLength(4);
    expect(shards(files, 4).flat().toSorted()).toEqual(files.toSorted());
  });

  it('starts one process for a small change and none for no files', () => {
    expect(shards(['a.ts', 'b.ts'], 4)).toEqual([['a.ts', 'b.ts']]);
    expect(shards([], 4)).toEqual([]);
  });
});

describe('the lint job', () => {
  const workflow = loadYaml(readFileSync(path.join(root, '.github/workflows/quality.yml'), 'utf8')) as { jobs: Record<string, { steps: Step[] }> };
  const steps = workflow.jobs['lint']?.steps ?? [];

  it('narrows only the first attempt of a pull request', () => {
    const runs = steps.flatMap((step) => (step.run?.includes('lint-changed.mjs') === true ? [step.run] : []));
    expect(runs).toEqual(["node scripts/lint-changed.mjs ${{ github.event_name == 'pull_request' && github.run_attempt == '1' && 'changed' || 'all' }}"]);
  });

  it('checks out the parent the changed files are compared with', () => {
    expect(steps.find((step) => step.uses?.startsWith('actions/checkout@') === true)?.with?.['fetch-depth']).toBe(2);
  });
});
