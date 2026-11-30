/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Spec gate lock: `auto-merge.yml` never arms auto-merge on a PR that adds or changes a
 * `.sdlc/**\/spec.md` unless a person labelled it `spec-accepted`.
 *
 * A human accepts a spec at the Design→Build gate (AI-SDLC rule 3). #1944 added
 * `.sdlc/intents/holdout-scenarios/spec.md`, `auto-merge.yml` armed it on open, and it merged the
 * moment its checks went green, with no one having accepted it.
 *
 * The "Arm, or leave for a person" step is lifted out of the parsed workflow and run under `bash`
 * with `gh` stubbed, as `bot-merge-hold-lock.test.ts` does. The workflow must also run on
 * `synchronize`, or a spec pushed after the PR was armed is never seen.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { scratchDirs } from './scratch-dir.js';

const scratchDir = scratchDirs();

const WORKFLOW = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), '.github/workflows/auto-merge.yml');

interface Workflow {
  on: { pull_request_target: { types: string[] } };
  jobs: Record<string, { steps: { name?: string; run?: string }[] }>;
}

const wf = loadYaml(readFileSync(WORKFLOW, 'utf8')) as Workflow;
const step = Object.values(wf.jobs)
  .flatMap((j) => j.steps)
  .find((s) => s.name === 'Arm, or leave for a person');

/** Run the step with `gh` answering from `files` (the PR's changed paths) and `labels`. */
function run(files: string[] | 'error', labels: string[] = []): string[] {
  const dir = scratchDir('auto-merge-spec-');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const log = join(dir, 'gh.log');
  writeFileSync(
    join(bin, 'gh'),
    [
      '#!/usr/bin/env bash',
      'printf "%s\\n" "$*" >> "$GH_LOG"',
      'for ((i = 1; i <= $#; i++)); do if [ "${!i}" = "--jq" ]; then j=$((i + 1)); expr="${!j}"; fi; done',
      'case "$1 $2" in',
      '  "pr view") printf "%s" "$PR_JSON" | jq -r "$expr" ;;',
      '  "api "*) if [ "$FILES" = ERROR ]; then echo "HTTP 502: Bad Gateway" >&2; exit 1; fi; printf "%s" "$FILES" ;;',
      'esac',
      '',
    ].join('\n'),
  );
  chmodSync(join(bin, 'gh'), 0o755);
  writeFileSync(log, '');
  writeFileSync(join(dir, 'step.sh'), step!.run!);
  const r = spawnSync('bash', [join(dir, 'step.sh')], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${bin}${delimiter}${process.env['PATH'] ?? ''}`,
      HOME: dir,
      GH_LOG: log,
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
      PR_URL: 'https://github.com/ofri-peretz/burgee/pull/1944',
      PR_API: 'https://api.github.com/repos/ofri-peretz/burgee/pulls/1944',
      TITLE: 'docs(docs): spec holdout scenarios, piloted on hookset',
      DRAFT: 'false',
      FILES: files === 'error' ? 'ERROR' : files.join('\n'),
      PR_JSON: JSON.stringify({ labels: labels.map((name) => ({ name })), autoMergeRequest: { enabledBy: { is_bot: true } } }),
    },
  });
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  return readFileSync(log, 'utf8').split('\n').filter(Boolean);
}

const arms = (calls: string[]): boolean => calls.some((c) => /^pr merge --auto\b/.test(c));
const executes = it.skipIf(process.platform === 'win32');

describe('auto-merge.yml: the Design→Build gate', () => {
  it('has the step it gates', () => {
    expect(step?.run).toEqual(expect.any(String));
  });

  it('runs on synchronize, so a spec pushed after arming is seen', () => {
    expect(wf.on.pull_request_target.types).toContain('synchronize');
  });

  executes('does not arm #1944: a new .sdlc spec with no `spec-accepted`, and turns off a bot-armed auto-merge', () => {
    const calls = run(['.sdlc/intents/holdout-scenarios/spec.md', '.sdlc/intents/holdout-scenarios/intent.md']);
    expect(arms(calls), calls.join('\n')).toBe(false);
    expect(calls).toContain(`pr merge --disable-auto https://github.com/ofri-peretz/burgee/pull/1944`);
  });

  executes('does not arm a PR that changes a top-level .sdlc/spec.md', () => {
    expect(arms(run(['.sdlc/spec.md']))).toBe(false);
  });

  executes('does not arm when the changed files cannot be read (fails closed)', () => {
    expect(arms(run('error'))).toBe(false);
  });

  executes('arms the same PR once a person adds `spec-accepted`', () => {
    expect(arms(run(['.sdlc/intents/holdout-scenarios/spec.md'], ['spec-accepted']))).toBe(true);
  });

  executes('arms a PR with no spec in it', () => {
    expect(arms(run(['.sdlc/intents/holdout-scenarios/intent.md', 'docs/spec.md', 'packages/hookset/src/index.ts']))).toBe(true);
  });
});
