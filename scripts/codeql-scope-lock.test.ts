/**
 * A pull request's CodeQL run is narrowed two ways, and each is held here: it is skipped when the
 * diff touches nothing the scan reads (the required `CodeQL` check then comes from an empty
 * upload), and it leaves tests to the nightly run, which must fail on a new alert.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scratchDirs } from './scratch-dir.js';

const scratch = scratchDirs();

const read = (file: string): string => readFileSync(join(import.meta.dirname, '..', file), 'utf8');
const workflow = read('.github/workflows/codeql.yml').replace(/^\s*#.*$\n/gmu, '');

const items = (part: string): string[] => [...part.matchAll(/^ {2}- "?([^"\n]+?)"?$/gmu)].map((m) => m[1] as string);

const lists = (yml: string): { paths: string[]; ignore: string[] } => {
  const [head = '', tail = ''] = yml.split('paths-ignore:');
  return { paths: items(head), ignore: items(tail) };
};

describe('codeql.yml narrows a pull request without losing a finding', () => {
  it('repeats the config file and leaves out only tests besides', () => {
    const file = lists(read('.github/codeql/codeql-config.yml'));
    const inline = /config: \$\{\{ github\.event_name != 'schedule' && '(\{.*\})' \|\| '' \}\}/u.exec(workflow)?.[1];
    expect(JSON.parse(inline ?? '{}')).toEqual({ paths: file.paths, 'paths-ignore': [...file.ignore, '**/*.test.*', '**/__tests__/**'] });
  });

  it('scans those nightly, in a category of its own, and fails on a new alert', () => {
    expect(workflow).toMatch(/cron: "17 3 \* \* \*"/u);
    expect(workflow).toMatch(/CODEQL_OVERLAY_DATABASE_MODE: \$\{\{ github\.event_name == 'schedule' && 'none' \|\| '' \}\}/u);
    expect(workflow).toMatch(/category: "[^"\n]*'\/nightly'[^"\n]*"/u);
    expect(workflow).toMatch(/if: github\.event_name == 'schedule'\n[\s\S]*test ! -s new-alerts\.txt/u);
  });

  it('skips a pull request only when nothing it changes is scanned', () => {
    const script = /id: scope\n[\s\S]*?run: \|\n((?: {10}.*\n|\n)+)/u.exec(workflow)?.[1]?.replace(/^ {10}/gmu, '') ?? 'exit 1';
    expect(script).toMatch(/git diff --name-only --no-renames HEAD\^1 HEAD/u);
    expect(workflow).toMatch(/fetch-depth: 2\n/u);
    const temp = scratch('codeql-scope-');
    const GITHUB_OUTPUT = join(temp, 'out');
    // `git` stands in for the diff, so a case is one shell.
    const step = join(temp, 'step.sh');
    writeFileSync(step, `git() { printf '%s' "$FILES"; }\n${script}`);
    const scans = (paths: string[], event = 'pull_request'): boolean => {
      writeFileSync(GITHUB_OUTPUT, '');
      execFileSync('bash', ['-e', step], { env: { ...process.env, FILES: paths.join('\n'), GITHUB_EVENT_NAME: event, GITHUB_OUTPUT, RUNNER_TEMP: temp } });
      return readFileSync(GITHUB_OUTPUT, 'utf8').trim() === 'scan=true';
    };
    for (const path of ['README.md', '.changeset/a.md', '.sdlc/a.json', '.github/workflows/quality.yml', 'packages/a/a.test.ts']) expect([path, scans([path])]).toEqual([path, false]);
    for (const path of ['packages/a/a.ts', 'apps/a.json', 'package.json', '.github/workflows/codeql.yml', '.github/codeql/c.yml', 'new-dir/a.ts']) expect([path, scans([path])]).toEqual([path, true]);
    expect(scans(['README.md', 'packages/a/a.ts'])).toBe(true);
    expect(scans([])).toBe(true);
    expect(scans(['README.md'], 'push')).toBe(true);
  });

  it('runs the analysis unless the skip is certain, and reports the check when it is', () => {
    expect(workflow).toMatch(/codeql-action\/init@[^\n]*\n +if: [^\n]*steps\.scope\.outputs\.scan != 'false'/u);
    expect(workflow).toMatch(/codeql-action\/analyze@[^\n]*\n +if: [^\n]*steps\.scope\.outputs\.scan != 'false'/u);
    expect(workflow).toMatch(/if: steps\.scope\.outputs\.scan == 'false'\n +uses: github\/codeql-action\/upload-sarif@/u);
  });
});
