#!/usr/bin/env node
// Oxlint for the `lint` job: a pull request lints the files it changed, everything else lints the
// whole tree (D-20261225-lint-changed-files). CI checks out the merge of the pull request into main,
// so its first parent is main.
import { execFile, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

/** Files that can change the verdict on a file the pull request did not touch. */
const EVERYTHING =
  /^(?:oxlint\.config\.mts|scripts\/oxlint-plugin\.mjs|package-lock\.json|\.nvmrc|\.npmrc|packages\/truepass\/.+|scripts\/lint-changed\..+|\.github\/workflows\/quality\.yml|\.github\/actions\/setup\/.+)$|(?:^|\/)(?:package|tsconfig[^/]*)\.json$/;
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** What to lint: `.` for everything, else the changed files Oxlint reads (none is an empty list). */
export function targets(changed) {
  if (changed.length === 0 || changed.some((file) => EVERYTHING.test(file))) return ['.'];
  return changed.filter((file) => LINTED.test(file));
}

/** Below this many files a second process costs more to start than it saves. */
const FILES_PER_PROCESS = 100;

/**
 * The files each Oxlint process gets. Oxlint runs JavaScript plugin rules on one thread, and all of
 * ours are, so the whole tree takes 61 s in one process and 22 s in four.
 */
export function shards(files, cores) {
  const count = Math.min(cores, Math.ceil(files.length / FILES_PER_PROCESS));
  return Array.from({ length: count }, (_, shard) => files.filter((_file, index) => index % count === shard));
}

const oxlint = (files) =>
  new Promise((resolve) => {
    // Unmatched: every file may be one the config ignores.
    const flags = ['--deny-warnings', '--report-unused-disable-directives', '--no-error-on-unmatched-pattern'];
    execFile('node_modules/.bin/oxlint', [...flags, '--', ...files], { maxBuffer: Infinity }, (error, stdout, stderr) => {
      process.stdout.write(stdout + stderr);
      resolve(error === null);
    });
  });

const git = (...args) =>
  spawnSync('git', ['diff', '-z', '--no-renames', '--name-only', ...args, 'HEAD^1', 'HEAD'], { encoding: 'utf8' });

/** Every tracked file Oxlint reads. An empty list means git failed, which must not pass as clean. */
function tracked() {
  const files = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: Infinity }).stdout.split('\0').filter((file) => LINTED.test(file));
  if (files.length === 0) throw new Error('git ls-files listed nothing to lint');
  return files;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  // A deleted file still counts for EVERYTHING, but Oxlint cannot open it.
  const all = process.argv[2] === 'changed' ? git() : { status: 1 };
  const gone = new Set(all.status === 0 ? git('--diff-filter=D').stdout.split('\0') : []);
  const files = targets(all.status === 0 ? all.stdout.split('\0').filter(Boolean) : []).filter((file) => !gone.has(file));
  console.log(files[0] === '.' ? 'Linting the whole tree.' : `Linting ${files.length} changed file(s):\n${files.join('\n')}`);
  const linted = files[0] === '.' ? tracked() : files;
  const passed = await Promise.all(shards(linted, availableParallelism()).map(oxlint));
  process.exitCode = passed.every(Boolean) ? 0 : 1;
}
