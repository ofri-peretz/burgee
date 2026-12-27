/**
 * burgee runs truepass on itself: the four rules at error over its tests, each accepted finding
 * an inline disable with its reason, and `truepass diff` as a pre-push step.
 * Each assertion below goes red if one of those is unwired.
 *
 * Oxlint reads `oxlint.config.mts` from the directory it runs in, so each workspace lints its src
 * from the root instead of from itself.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

describe('truepass is dogfooded', () => {
  it('the lint config turns on truepass.recommended over test files', () => {
    const config = read('oxlint.config.mts');
    expect(config).toContain('import { configs as truepass } from "truepass/eslint";');
    expect(config).toMatch(/rules: truepass\.recommended\.rules,\s*\n\s*files: \["\*\*\/\*\.test\./);
  });

  it('an accepted truepass finding says why, and a disable nothing needs fails the lint', () => {
    const files = execFileSync('git', ['grep', '-hE', 'oxlint-disable[a-z-]* truepass/', '--', 'packages/*.ts', 'examples/*.mjs'], { cwd: root, encoding: 'utf8' });
    const disables = files.split('\n').filter(Boolean);
    expect(disables.length).toBeGreaterThan(0);
    for (const line of disables) expect(line).toMatch(/ -- \S/);
    expect(read('scripts/lint-changed.mjs')).toContain('--report-unused-disable-directives');
  });

  it('CI and `npm run lint` build truepass before Oxlint loads it', () => {
    expect(read('.github/workflows/quality.yml')).toMatch(/- run: npm run lint:prereq\n(?:\s+#.*\n)*\s+- run: node scripts\/lint-changed\.mjs /);
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    expect(scripts['lint']).toMatch(/^npm run lint:prereq && oxlint --deny-warnings --report-unused-disable-directives &&/);
    expect(scripts['lint:prereq']).toContain('--filter=truepass');
  });

  it('each workspace lints from the root, where the config is', () => {
    const dirs = ['packages', 'apps'].flatMap((parent) => readdirSync(path.join(root, parent)).map((name) => `${parent}/${name}`));
    const linted = dirs.flatMap((dir) => {
      let manifest: { scripts?: Record<string, string> };
      try {
        manifest = JSON.parse(read(`${dir}/package.json`)) as typeof manifest;
      } catch {
        return [];
      }
      const lint = manifest.scripts?.['lint'];
      return lint === undefined ? [] : [[dir, lint]];
    });
    expect(linted.length).toBeGreaterThan(0);
    for (const [dir, lint] of linted) expect(lint, dir).toBe(`cd ../.. && oxlint --deny-warnings ${dir}/src`);
  });

  it('turbo lint builds truepass first and reruns when the root config or its plugin changes', () => {
    const turbo = JSON.parse(read('turbo.json')) as { tasks: Record<string, { dependsOn?: string[]; inputs?: string[] }> };
    const lint = turbo.tasks['lint'];
    expect(lint?.dependsOn).toContain('truepass#build');
    expect(lint?.inputs).toEqual(expect.arrayContaining(['$TURBO_DEFAULT$', '$TURBO_ROOT$/oxlint.config.mts', '$TURBO_ROOT$/scripts/oxlint-plugin.mjs']));
  });

  it('pre-push runs truepass diff against origin/main', () => {
    expect(read('lefthook.yml')).toContain('run: node packages/truepass/dist/bin.js diff --base origin/main');
  });
});
