/**
 * `git diff --name-only` is parsed with `.split('\n')`. A CR a native Windows build of git
 * leaves on each line survives into the path string, so it never matches a path `head.tests`
 * built with `path.join`: the changed test file is silently dropped and the frozen oracle scores
 * the change as if nothing had changed. `top`, a single value, already survives this (`.trim()`
 * strips a trailing CR); `diff`'s per-line list did not.
 */
import path from 'node:path';

import { run as spawn } from 'bellpull';
import { expect, it, vi } from 'vitest';

import { run, type RunResult } from './coordinator.js';
import { frozenOracle } from './frozen.js';

vi.mock('bellpull', () => ({ run: vi.fn(), ambientRuntime: vi.fn() }));
vi.mock('./coordinator.js', () => ({ run: vi.fn() }));

it('finds a changed test file even when git prints its diff listing CRLF-terminated', async () => {
  const top = '/repo';
  const file = path.join(top, 'packages/ui/x.test.ts');
  const head = { root: top, options: {}, tests: [{ file }], mutants: [], score: { mutationScore: 100 } } as unknown as RunResult;

  const stdoutByCommand: Record<string, string> = { 'rev-parse': `${top}\r\n`, diff: 'packages/ui/x.test.ts\r\n' };
  vi.mocked(spawn).mockImplementation(async (_command, args) => {
    const stdout = stdoutByCommand[(args as string[])[0] ?? ''] ?? '';
    return { ok: true, stdout } as Awaited<ReturnType<typeof spawn>>;
  });
  vi.mocked(run).mockResolvedValue(head);

  expect((await frozenOracle(head, 'HEAD')).changedTests).toEqual(['packages/ui/x.test.ts']);
});
