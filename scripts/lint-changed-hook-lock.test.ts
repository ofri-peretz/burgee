/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — a lint finding on a changed file fails the push, not only CI's separate lint job.
 *
 * `npm run lint` is not part of `ci:local`, and until 2026-11-24 CLAUDE.md carried a line asking
 * the agent to run it too. Pre-push now lints the files the push changes with the same oxlint
 * (warnings fail, as in `npm run lint`) and markdownlint, so that line is gone.
 *
 * `npx --no --`: without the `--`, npm reads `--deny-warnings` and the flags after it as its own
 * config and the linter never sees them (a warning then passed, 2026-11-24).
 *
 * `{files}` from the branch diff, not `{push_files}`: on a first push lefthook diffs `{push_files}`
 * against the first remote's main, a stale `archive` remote here (1,236 files, 71s; 2026-12-17).
 *
 * What fails here: pre-push dropping either step, oxlint tolerating warnings, or the steps running
 * before the battery has built the packages the lint config imports.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

type Command = {
  run: string;
  priority?: number;
  glob?: string;
  files?: string;
};
const BRANCH_DIFF = 'git diff --name-only --diff-filter=d origin/main...HEAD';

describe('pre-push lints the files a push changes', () => {
  const hook = (
    loadYaml(read('lefthook.yml')) as {
      'pre-push': { commands: Record<string, Command> };
    }
  )['pre-push'];
  const lint = (loadYaml(read('package.json')) as { scripts: Record<string, string> }).scripts['lint'];

  it('with the oxlint `npm run lint` runs, at zero warnings', () => {
    expect(lint).toContain('oxlint --deny-warnings --report-unused-disable-directives');
    const step = hook.commands['lint-changed'];
    expect(step?.run).toBe(
      'npx --no -- oxlint --deny-warnings --report-unused-disable-directives --no-error-on-unmatched-pattern {files}',
    );
    expect(step?.files).toBe(BRANCH_DIFF);
    expect(step?.glob).toContain('ts');
  });

  it('with the markdownlint `npm run lint:md` runs', () => {
    expect(read('package.json')).toContain('"lint:md": "markdownlint-cli2');
    expect(hook.commands['lint-changed-md']?.run).toBe('npx --no -- markdownlint-cli2 {files}');
    expect(hook.commands['lint-changed-md']?.files).toBe(BRANCH_DIFF);
  });

  it('after the battery, which builds the packages the lint config imports', () => {
    const battery = hook.commands['battery']?.priority ?? 0;
    expect(hook.commands['lint-changed']?.priority).toBeGreaterThan(battery);
    expect(hook.commands['lint-changed-md']?.priority).toBeGreaterThan(battery);
  });
});
