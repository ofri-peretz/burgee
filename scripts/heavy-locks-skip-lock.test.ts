/**
 * The four heaviest root locks run on a pull request only when it changes something they read
 * (D-20261224-heavy-locks-by-change, D-20261225-heavy-locks-ci-files). This holds the rule to that: what each lock reads keeps it,
 * and everywhere but an unlabelled pull request the whole suite runs.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { heavyLocks, skippable } from './heavy-locks-skip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const all = Object.keys(heavyLocks());
const INK = 'scripts/ink-alias-lock.test.ts';
const kept = (file: string): string[] => all.filter((lock) => !skippable([file]).includes(lock));

describe('the heavy locks a pull request may skip', () => {
  it('are files that exist, so a rename cannot leave the rule naming nothing', () => {
    expect(all.filter((lock) => !existsSync(resolve(root, lock)))).toEqual([]);
  });

  it.each([
    'docs/guide.md',
    'apps/burgee-docs/content/index.mdx',
    '.sdlc/decisions/D-001.md',
    'scripts/other-lock.test.ts',
    'packages/burgee/src/run.test.ts',
    'vitest.root.config.ts',
    '.github/workflows/quality-full.yml',
    '.github/actions/setup/action.yml',
  ])(
    'are all four when only %s changed',
    (file) => {
      expect(kept(file)).toEqual([]);
    },
  );

  it.each([
    'package.json',
    'package-lock.json',
    'turbo.json',
    'tsconfig.base.json',
    'scripts/schema-to-dist.mjs',
    'scripts/declaration-reach.mts',
    'scripts/scratch-dir.ts',
    'scripts/heavy-locks-skip.mjs',
  ])('are none when %s changed', (file) => {
    expect(kept(file)).toEqual(all);
  });

  it('are none when a package ink-alias-lock packs changed, its README included', () => {
    for (const file of ['packages/controlroom/README.md', 'packages/linegauge/src/index.ts']) expect(kept(file), file).toEqual(all);
  });

  it('keep the lock whose own file changed, and ink-alias-lock for an example', () => {
    for (const lock of all) expect(kept(lock), lock).toEqual([lock]);
    expect(kept('examples/chat-cli-ink/package.json')).toEqual([INK]);
  });

  it('keep the three package locks for a package ink-alias-lock does not pack', () => {
    expect(kept('packages/oxmutate/src/index.ts')).toEqual(all.filter((lock) => lock !== INK));
  });

  it('are kept by one file that needs them among many that do not', () => {
    expect(skippable(['docs/guide.md', 'package-lock.json'])).toEqual([]);
  });
});

describe('the Repository Locks job', () => {
  const { jobs } = loadYaml(readFileSync(resolve(root, '.github/workflows/quality-full.yml'), 'utf8')) as {
    jobs: Record<string, { steps: { name?: string; run?: string; env?: Record<string, string> }[] }>;
  };
  const step = jobs['locks']?.steps.find(({ name }) => name === "The repository's own locks");

  it('skips by change only on the first run of a pull request without run-full-ci', () => {
    expect(step?.env?.['BY_CHANGE']).toBe(
      "${{ github.event_name == 'pull_request' && github.run_attempt == '1' && !contains(github.event.pull_request.labels.*.name, 'run-full-ci') }}",
    );
    expect(step?.run).toMatch(/if \[ "\$BY_CHANGE" = true \] && \[ "\$\(gh pr view "\$PR_NUMBER" .*"run-full-ci"\)'\)" != true \]; then\n\s+ROOT_SUITE_SKIP=\$\(node scripts\/heavy-locks-skip\.mjs\)/u);
  });

  it('says in its summary what it skipped', () => {
    expect(step?.run).toContain('$GITHUB_STEP_SUMMARY');
  });
});
