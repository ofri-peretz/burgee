/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — the required Windows cell keeps its temp directory on the checkout's drive, and the
 * nightly Windows cells keep the default one.
 *
 * The first half is the cell's time: the root locks that install the packed family write to the
 * temp directory, and on C: they were most of the root suite. The second is coverage: a temp
 * directory on another drive than the checkout is what a Windows user has, so it must still run.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

interface Step {
  if?: string;
  run?: string;
}

const WORKFLOW = join(import.meta.dirname, '..', '.github', 'workflows', 'compat.yml');
const { jobs } = loadYaml(readFileSync(WORKFLOW, 'utf8')) as { jobs: Record<string, { steps?: Step[] } | undefined> };
const stepsOf = (job: string): Step[] => jobs[job]?.steps ?? [];
const movesTemp = (s: Step): boolean => /TEMP=.*RUNNER_TEMP.*GITHUB_ENV/su.test(s.run ?? '');

describe('compat.yml: where Windows puts its temp directory', () => {
  it('the required cell moves it to the checkout drive before anything installs', () => {
    const steps = stepsOf('matrix');
    const at = steps.findIndex((s) => movesTemp(s));
    expect(at, 'matrix no longer moves TEMP: the install-heavy locks are back on C:').toBeGreaterThan(-1);
    expect(steps[at]?.if).toContain("runner.os == 'Windows'");
    expect(at).toBeLessThan(steps.findIndex((s) => /^npm ci/u.test(s.run ?? '')));
  });

  it.each(['floor', 'controls'])('the nightly %s cells keep the default, on another drive', (job) => {
    expect(stepsOf(job).length, `compat.yml has no ${job} job`).toBeGreaterThan(0);
    expect(stepsOf(job).some((s) => movesTemp(s))).toBe(false);
  });
});
