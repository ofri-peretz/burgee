#!/usr/bin/env node
// ESLint for the `lint` job: a pull request lints the files it changed, everything else lints the
// whole tree (D-20261225-lint-changed-files). CI checks out the merge of the pull request into main,
// so its first parent is main.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Files that can change the verdict on a file the pull request did not touch. */
const EVERYTHING =
  /^(?:eslint\.config\.mjs|eslint-suppressions\.json|package-lock\.json|\.nvmrc|\.npmrc|packages\/truepass\/.+|scripts\/lint-changed\..+|\.github\/workflows\/quality\.yml|\.github\/actions\/setup\/.+)$|(?:^|\/)(?:package|tsconfig[^/]*)\.json$/;
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** What to lint: `.` for everything, else the changed files ESLint reads (none is an empty list). */
export function targets(changed) {
  if (changed.length === 0 || changed.some((file) => EVERYTHING.test(file))) return ['.'];
  return changed.filter((file) => LINTED.test(file));
}

const git = (...args) =>
  spawnSync('git', ['diff', '-z', '--no-renames', '--name-only', ...args, 'HEAD^1', 'HEAD'], { encoding: 'utf8' });

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  // A deleted file still counts for EVERYTHING, but ESLint cannot open it.
  const all = process.argv[2] === 'changed' ? git() : { status: 1 };
  const gone = new Set(all.status === 0 ? git('--diff-filter=D').stdout.split('\0') : []);
  const files = targets(all.status === 0 ? all.stdout.split('\0').filter(Boolean) : []).filter((file) => !gone.has(file));
  console.log(files[0] === '.' ? 'Linting the whole tree.' : `Linting ${files.length} changed file(s):\n${files.join('\n')}`);
  if (files.length > 0) {
    const flags = files[0] === '.' ? ['--concurrency', '4'] : ['--no-warn-ignored'];
    const run = spawnSync('node_modules/.bin/eslint', ['--max-warnings', '0', ...flags, '--', ...files], { stdio: 'inherit' });
    process.exitCode = run.status ?? 1;
  }
}
