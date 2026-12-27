/**
 * windows-lane-holds R3c — a test file that drives a real shell runs after the parallel pool,
 * one file at a time, never inside it.
 *
 * The same `pwsh` completion call took 13.7–59.7 s (median 22.0 s, n = 15) on the full
 * `windows-latest` cells of 2026-10-18, and 0.9–2.3 s (n = 22) on the lighter "published suites"
 * cells: same image, same pwsh, same script, different load. Its 120 s failures (#1092, #1094)
 * were the tail of that distribution. So `packages/burgee/vitest.config.ts` splits one run into
 * two groups, `pool` then `shells`, and this lock holds the split: the `shells` project exists,
 * runs after `pool` with file parallelism off, and lists every file that spawns a shell.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

const PACKAGE = fileURLToPath(new URL('../packages/burgee/', import.meta.url));

/** A test file that hands a shell's name to a spawn, directly or as a call's `file`. */
const SPAWNS_A_SHELL = /(?:spawn|exec)[A-Za-z]*\(\s*'(?:bash|zsh|fish|pwsh|sh)'|\bfile: '(?:bash|zsh|fish|pwsh|sh)'/;

/** Every `<folder>/*.test.ts` under `dir` that spawns a shell, as the config spells a path. */
export function shellDriving(dir: string, folder = 'src'): string[] {
  return readdirSync(join(dir, folder))
    .filter((name) => name.endsWith('.test.ts'))
    .filter((name) => SPAWNS_A_SHELL.test(readFileSync(join(dir, folder, name), 'utf8')))
    .map((name) => `${folder}/${name}`)
    .sort();
}

const ROOT = fileURLToPath(new URL('../', import.meta.url));

interface Project {
  extends?: boolean;
  test?: { name?: string; include?: string[]; exclude?: string[]; fileParallelism?: boolean; sequence?: { groupOrder?: number } };
}

async function projects(): Promise<Project[]> {
  // eslint-disable-next-line node-security/no-dynamic-dependency-loading -- importing is the assertion: the evaluated config is what vitest reads, and the path is a fixed file in this repo
  const mod = (await import(pathToFileURL(join(PACKAGE, 'vitest.config.ts')).href)) as { default: { test?: { projects?: Project[] } } };
  return mod.default.test?.projects ?? [];
}

describe('windows-lane-holds R3c — shell-driving files run outside the parallel pool', () => {
  it('finds the shell-driving files, so this cannot pass by reading nothing', () => {
    expect(shellDriving(PACKAGE)).toEqual(expect.arrayContaining(['src/completions-shells.test.ts', 'src/completions-dynamic.test.ts']));
  });

  it('R3 — shell-driving cases run outside the parallel pool', async () => {
    const all = await projects();
    const pool = all.find((p) => p.test?.name === 'pool');
    const shells = all.find((p) => p.test?.name === 'shells');
    expect(pool, 'packages/burgee/vitest.config.ts needs a `pool` project').toBeDefined();
    expect(shells, 'packages/burgee/vitest.config.ts needs a `shells` project').toBeDefined();
    // After the pool, never beside it, and one file at a time.
    expect(shells?.test?.sequence?.groupOrder ?? 0).toBeGreaterThan(pool?.test?.sequence?.groupOrder ?? 0);
    expect(shells?.test?.fileParallelism).toBe(false);
    // Every file that spawns a shell is in the `shells` group and out of the pool.
    const driving = shellDriving(PACKAGE);
    expect([...(shells?.test?.include ?? [])].sort(), 'a test file spawns a shell and is not in SHELL_DRIVING').toEqual(driving);
    expect(pool?.test?.exclude ?? []).toEqual(expect.arrayContaining(driving));
  });
});

/** The root config's `test` block as `platform` evaluates it. */
async function rootTest(platform: NodeJS.Platform): Promise<{ projects?: Project[]; maxWorkers?: number | string }> {
  const real = Object.getOwnPropertyDescriptor(process, 'platform')!;
  vi.resetModules();
  Object.defineProperty(process, 'platform', { ...real, value: platform });
  try {
    // eslint-disable-next-line node-security/no-dynamic-dependency-loading -- importing is the assertion: the evaluated config is what vitest reads, and the path is a fixed file in this repo
    const mod = (await import(pathToFileURL(join(ROOT, 'vitest.root.config.ts')).href)) as { default: { test?: { projects?: Project[]; maxWorkers?: number | string } } };
    return mod.default.test ?? {};
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
}

describe('the root locks hold the same split: off Linux, shell-driving files run after the pool, one at a time', () => {
  it.each(['win32', 'darwin', 'linux'] as const)('%s: every shell-driving root lock is in the `shells` group and out of the pool', async (platform) => {
    const driving = shellDriving(ROOT, 'scripts');
    expect(driving).toContain('scripts/changelog-section.test.ts');
    const root = await rootTest(platform);
    const all = root.projects ?? [];
    const pool = all.find((p) => p.test?.name === 'the-pool');
    const shells = all.find((p) => p.test?.name === 'shells');
    expect([...(shells?.test?.include ?? [])].sort(), 'a root lock spawns a shell and is not in SHELL_DRIVING (vitest.root.config.ts)').toEqual(driving);
    expect(pool?.test?.exclude ?? []).toEqual(expect.arrayContaining(driving));
    const beside = platform === 'linux';
    // Every core of a CI runner; Vitest's own default leaves one idle.
    expect(root.maxWorkers).toBe(beside ? '100%' : undefined);
    expect(shells?.test?.fileParallelism).toBe(beside);
    expect((shells?.test?.sequence?.groupOrder ?? 0) > (pool?.test?.sequence?.groupOrder ?? 0)).toBe(!beside);
    // Vitest starts projects of one group in name order: the long shell-driving files go first.
    expect(shells!.test!.name! < pool!.test!.name!).toBe(true);
  });
});
