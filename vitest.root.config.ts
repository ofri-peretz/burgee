import { defineConfig } from 'vitest/config';

import { dropGitEnv } from './vitest-git-env-setup.js';
import { timeouts } from './vitest-timeouts.config.js';

// The setup file below clears pre-push's GIT_* in each worker; this clears it in the main process
// too, so a globalSetup or any child it spawns cannot `git init` into the developer's repository.
dropGitEnv();

// Files `test:changed` runs in its second pass (scripts/root-suite-changed.mjs), so the first skips them.
const SKIP = process.env.ROOT_SUITE_SKIP?.split(',').filter(Boolean) ?? [];

/**
 * The root locks that drive a real shell (`bash`, `pwsh`, …), as `scripts/vitest-pool-lock.test.ts`
 * finds them. On the full `windows-latest` cell a shell spawned beside the install-heavy locks
 * (`ink-alias-lock`, `install-graph-lock`: minutes of npm each) is slow by load alone:
 * `changelog-section.test.ts`'s first `bash` call took 19.0 s, then 96.6 s, on #1755, where its
 * other cases take 0.1 s. `packages/burgee/vitest.config.ts` measured the same for `pwsh`
 * (windows-lane-holds R3c), and this is its fix: these files run after the pool, one at a time.
 * On Linux they run beside the pool (BESIDE_POOL) and start first: Vitest starts projects of one
 * group in name order, and `deploy-lock`, the longest file, used to finish 9 s after all others.
 */
export const SHELL_DRIVING = [
  'scripts/auto-merge-spec-gate-lock.test.ts',
  'scripts/bot-merge-hold-lock.test.ts',
  'scripts/changelog-section.test.ts',
  'scripts/ci-shards-lock.test.ts',
  'scripts/codeql-scope-lock.test.ts',
  'scripts/deploy-lock.test.ts',
  'scripts/heavy-ci-nightly-lock.test.ts',
  'scripts/mutation-changed-lock.test.ts',
  'scripts/mutation-local-only-lock.test.ts',
  'scripts/mutation-lock.test.ts',
  'scripts/release-order-lock.test.ts',
  'scripts/release-verify-lock.test.ts',
  'scripts/scheduled-failure-report-lock.test.ts',
  'scripts/specs-workflow-lock.test.ts',
  'scripts/triggerlist-review-action-lock.test.ts',
  'scripts/vercel-apps-lock.test.ts',
];

/** Where the shell-driving files join the pool: the slow shells were measured on Windows only. */
const BESIDE_POOL = process.platform === 'linux';

/** Root project: the SDLC locks and the evals. Package suites run through turbo. */
export default defineConfig({
  // Same pinning as every package: a root lock that renders colour must not depend on the
  // shell it was run from either.
  test: {
    ...timeouts,
    // Vitest's default is one worker fewer than the cores: 3 of a CI runner's 4. Linux only, so a Mac keeps a core free.
    ...(BESIDE_POOL ? { maxWorkers: '100%' } : {}),
    setupFiles: ['./vitest-git-env-setup.ts', './vitest-colour-setup.ts'],
    // One `vitest run`, two groups, as in `packages/burgee/vitest.config.ts`: `include` lives in
    // each project, since `extends: true` concatenates arrays.
    projects: [
      { extends: true, test: { name: 'the-pool', include: ['scripts/**/*.test.ts'], exclude: [...SHELL_DRIVING, ...SKIP], sequence: { groupOrder: 0 } } },
      { extends: true, test: { name: 'shells', include: [...SHELL_DRIVING], exclude: SKIP, fileParallelism: BESIDE_POOL, sequence: { groupOrder: BESIDE_POOL ? 0 : 1 } } },
    ],
  },
});
