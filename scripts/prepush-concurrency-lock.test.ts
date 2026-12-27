/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — pre-push builds and typechecks two tasks at a time, and runs no suite.
 *
 * Ten tasks at once (turbo's default) starve a machine whose endpoint scanner inspects every new
 * process and file: a git process cost 2.5 to 22 s and the cases that spawn one timed out at 30 s,
 * on 24 pushes in one day (2026-11-23). `vitest-timeouts.config.ts` measured two tasks at a time
 * clean on 2 of 2 runs, at +37 s. The battery still runs every task; only how many run together
 * is bounded.
 *
 * The suites moved to the PR's own checks (D-20261227-push-hook-without-suites): a push waited a
 * median of 90 minutes for one of the machine's two test slots, for tests CI repeats in two.
 *
 * What fails here: the flag dropped from either turbo run, a suite or the mutation lane back in the
 * hook, or quality-full.yml no longer running the suites the hook gave up. The battery is two
 * sequential runs (packages built up front, then typecheck of what the push changed), never two
 * parallel ones, so no two of them share a .next directory.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

describe('the pre-push battery', () => {
  const hook = (loadYaml(readFileSync(join(ROOT, 'lefthook.yml'), 'utf8')) as { 'pre-push': { commands: Record<string, { run: string }> } })['pre-push'];
  const run = hook.commands['battery']?.run ?? '';

  const turbos = run.split('&&').filter((c) => c.includes('turbo run'));

  it('builds the packages, then typechecks what the push changed, one run after the other', () => {
    expect(turbos).toHaveLength(2);
    expect(turbos[0]).toMatch(/turbo run build --filter='\.\/packages\/\*' /);
    expect(turbos[1]).toMatch(/turbo run typecheck --affected /);
    expect(run).not.toMatch(/[^&]&[^&]/);
  });

  it('runs two tasks at a time in each run', () => {
    for (const t of turbos) expect(t).toMatch(/ --concurrency=2(\s|$)/);
  });

  it('runs no suite and no mutants: CI does the first, the owner the second by hand', () => {
    const suites = Object.entries(hook.commands).filter(([, c]) => /\bvitest\b|turbo run [^&|]*\btest\b|npm (?:run )?test\b|root-suite-changed|mutation/u.test(c.run));
    expect(suites.map(([name]) => name)).toEqual([]);
  });

  it('quality-full.yml runs, on every PR, each suite the hook gave up', () => {
    const { jobs } = loadYaml(readFileSync(join(ROOT, '.github/workflows/quality-full.yml'), 'utf8')) as { jobs: Record<string, { steps?: { run?: string }[] }> };
    const runs = Object.values(jobs).flatMap((j) => (j.steps ?? []).map((s) => s.run ?? ''));
    for (const suite of [/turbo run test\b/u, /vitest run --config vitest\.root\.config\.ts/u, /scripts\/case-budget\.ts/u]) {
      expect(runs.some((r) => suite.test(r)), String(suite)).toBe(true);
    }
  });
});
