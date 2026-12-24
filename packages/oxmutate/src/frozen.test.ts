/** Which tests the frozen oracle takes from the base ref. The runs are stubbed: whole ones are in e2e.test.ts. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, expect, it, vi } from 'vitest';

import { discard } from './__fixtures__/scratch-dir.js';
import { run, type RunResult } from './coordinator.js';
import { frozenOracle } from './frozen.js';

vi.mock('./coordinator.js', () => ({ run: vi.fn() }));

/** The environment without git's own variables: lefthook's pre-push exports `GIT_DIR`, and a scratch `git init` must not inherit it (scripts/git-env-lock.test.ts). */
const withoutGit = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

// Not the real path, on purpose: git spells the top level its own way (macOS's tmpdir is a link, a
// Windows runner's is a short 8.3 name), and the oracle has to match the caller's spelling.
const repo = mkdtempSync(path.join(tmpdir(), 'oxmutate-frozen-'));
afterAll(() => discard(repo));
const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', env: withoutGit() });

it('finds the changed tests of a project in a subdirectory under diff.relative=true', async () => {
  const root = path.join(repo, 'packages/ui');
  const file = path.join(root, 'x.test.ts');
  mkdirSync(root, { recursive: true });
  writeFileSync(file, 'base\n');
  git('init', '-q');
  git('config', 'diff.relative', 'true');
  git('add', '.');
  git('commit', '-qm', 'base');
  writeFileSync(file, 'changed\n');

  const head = { root, options: {}, tests: [{ file }], mutants: [], score: { mutationScore: 100 } } as unknown as RunResult;
  vi.mocked(run).mockResolvedValue(head);
  expect((await frozenOracle(head, 'HEAD')).changedTests).toEqual(['x.test.ts']);
  expect(vi.mocked(run).mock.calls[0]?.[0].testOverrides).toEqual({ [file]: 'base\n' });
});
