/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — pre-push regenerates the weight page whenever the branch could change it, and only then.
 *
 * `weight-page` took 155 s alone on a warm tree (2026-11-26), the largest step of a pre-push that
 * ran 383-675 s and once outlived the SSH connection carrying the push
 * (`.sdlc/intents/pre-push-under-three-minutes/`). It now runs only when the branch changes one
 * of the page's inputs since `origin/main`. CI's ratchet runs it on every PR regardless.
 *
 * Not a lefthook `glob`: on a branch's first push there is no upstream, lefthook inspects every
 * tracked file, and the step never skipped (measured 2026-11-26: weight-page 110 s on a push that
 * touched none of its inputs). So the gate is `git diff --quiet origin/main...HEAD`, run for real
 * below against a throwaway repository.
 *
 * What fails here: the gate dropping an input (a package change would push a stale page and fail
 * CI, the six-cycle week of 2026-11-23 again), or skipping when it cannot tell what changed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { discard } from './scratch-dir.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

const CHECK = 'npm run weight:page -- --check';
type Hook = { 'pre-push': { commands: Record<string, { run: string }> } };
const run = (loadYaml(read('lefthook.yml')) as Hook)['pre-push'].commands['weight-page']?.run ?? '';
const gate = run.split(' && ')[0] ?? '';

let repo = '';
const git = (args: string[], input?: string): string => execFileSync('git', args, { cwd: repo, encoding: 'utf8', input });

const INPUTS = ['packages/a/src/i.ts', 'apps/docs/content/docs/weight.mdx', 'scripts/subpath-weight.ts', 'package-lock.json'];
const RUNS = [...INPUTS, 'packages/b/package.json'];
const SKIPS = ['docs/readme.md', 'packages/a/CHANGELOG.md', 'packages/a/src/i.test.ts'];
const CHANGED = [...RUNS, ...SKIPS];

/** One `git fast-import` commit on `ref`, on top of `from` if given, writing `text` to each of `files`. */
const commit = (ref: string, files: string[], text: string, from = ''): string =>
  `commit ${ref}\ncommitter lock <lock@example.invalid> 0 +0000\ndata 0\n${from}${files.map((f) => `M 100644 inline ${f}\ndata ${String(text.length)}\n${text}\n`).join('')}\n`;

// One throwaway repo for the file: `origin/main` holding every input, and a branch per case that
// changes one file. The gate compares commits only, so `fast-import` writes them all in one
// process and a case runs no git but the gate. A case used to run four, and beside the locks that
// pack every package one took 40 s against its 30 s timeout (2026-12-21).
beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'weight-gate-'));
  git(['init', '-q', '-b', 'main']);
  const base = commit('refs/remotes/origin/main', [...INPUTS, 'docs/readme.md'], 'v1');
  const branches = CHANGED.map((file, i) => commit(`refs/heads/case-${String(i)}`, [file], 'v2', 'from refs/remotes/origin/main\n'));
  git(['fast-import', '--quiet'], [base, ...branches].join(''));
});
afterAll(() => {
  if (repo !== '') discard(repo);
});

/** Puts HEAD on the branch off `origin/main` that changes `file`. */
function branchChanging(file: string): void {
  writeFileSync(join(repo, '.git/HEAD'), `ref: refs/heads/case-${String(CHANGED.indexOf(file))}\n`);
}

/**
 * The gate's exit status: 0 skips the check, anything else runs it. The gate is one `git`
 * command whose paths hold no spaces, so it runs as an argument array with no shell between,
 * after removing the single quotes the shell would (the exclude pathspec needs them for its
 * parentheses; passed with the quotes, Windows git exits 128 and POSIX git excludes nothing).
 */
function gateStatus(): number | null {
  const [program, ...args] = gate.split(' ').map((arg) => arg.replace(/^'(.*)'$/, '$1'));
  expect(program).toBe('git');
  return spawnSync('git', args, { cwd: repo }).status;
}

describe('pre-push weight-page', () => {
  it('falls through to the check CI runs', () => {
    expect(run.endsWith(`|| ${CHECK}`)).toBe(true);
    expect(gate.startsWith('git diff --quiet origin/main...HEAD -- ')).toBe(true);
  });

  it.each(RUNS)('runs the check when the branch changes %s', (file) => {
    branchChanging(file);
    // 1 is "differs"; git's own errors are 128, which would also run the check.
    expect(gateStatus()).toBe(1);
  });

  it.each(SKIPS)('skips it when the branch changes only %s', (file) => {
    branchChanging(file);
    expect(gateStatus()).toBe(0);
  });

  // Last: it deletes the ref every case above compares against.
  it('runs the check when it cannot tell, with no origin/main', () => {
    branchChanging('docs/readme.md');
    expect(gateStatus(), 'skipped while origin/main is there').toBe(0);
    git(['update-ref', '-d', 'refs/remotes/origin/main']);
    expect(gateStatus()).not.toBe(0);
  });
});
