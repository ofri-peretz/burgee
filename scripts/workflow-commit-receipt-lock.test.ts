/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: every commit a workflow writes carries a provedone receipt.
 *
 * The data workflows (evals, bench, citation probe, compat refresh, control bands) open their
 * PRs with RELEASE_BOT_PAT, so the PR author is the owner, not a `[bot]`, and the `provedone
 * receipts` gate in quality.yml reads every commit. A commit made with `git commit -m "$TITLE"`
 * alone has no `Verified-by:` line, so each of those PRs went red and sat open (burgee#1908,
 * #1888). Each `git commit` in `.github/workflows` must pass a message that provedone's own
 * `verdict` accepts, built the way git builds it: one paragraph per `-m`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// eslint-disable-next-line import-next/no-relative-packages -- by path, as intent-evidence-workflow-lock does: a bare `provedone` resolves from another checkout's dist/ in an uninstalled worktree
import { verdict } from '../packages/provedone/src/receipt.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOWS = join(ROOT, '.github', 'workflows');

/** Each `git commit` line in the workflows, with the file it is in. */
const commits = readdirSync(WORKFLOWS)
  .filter((name) => /\.ya?ml$/u.test(name))
  .flatMap((name) =>
    readFileSync(join(WORKFLOWS, name), 'utf8')
      .split('\n')
      .filter((line) => /^\s*git commit\b/u.test(line))
      .map((line) => ({ name, line: line.trim() })),
  );

/** Steps that hand the commit to the shared action, which writes the receipt itself (tested in its own repo). */
const shared = readdirSync(WORKFLOWS)
  .filter((name) => /\.ya?ml$/u.test(name))
  .flatMap((name) => [...readFileSync(join(WORKFLOWS, name), 'utf8').matchAll(/^\s*(?:- )?uses: ofri-peretz\/ts-monorepo-ci\/commit-via-pr@(\S+)/gmu)].map((m) => ({ name, ref: m[1] ?? '' })));

/** The message git would write: each `-m "<text>"` is one paragraph, variables filled with samples. */
const message = (line: string): string =>
  [...line.matchAll(/-m\s+"([^"]*)"/gu)]
    .map((m) => (m[1] ?? '').replaceAll('$TITLE', 'chore(workspace): record data').replaceAll(/\$\{?GITHUB_RUN_ID\}?/gu, '123'))
    .join('\n\n');

describe('workflow commits carry a receipt', () => {
  it('finds the workflow commits it guards', () => {
    expect(commits.length + shared.length).toBeGreaterThanOrEqual(6);
  });

  it.each(shared)('$name pins the shared commit action to a full commit', ({ ref }) => {
    expect(ref).toMatch(/^[0-9a-f]{40}$/u);
  });

  it.each(commits)('$name: $line', ({ line }) => {
    const v = verdict(message(line));
    expect(v.ok, `${v.reason}. fix: add -m "Verified-by: none (data a workflow recorded: run $GITHUB_RUN_ID)"`).toBe(true);
  });

  it('refuses a commit with only a title, so the lock still bites', () => {
    expect(verdict(message('git commit -m "$TITLE"')).ok).toBe(false);
  });
});
