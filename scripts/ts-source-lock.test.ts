import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Lock — the Ratchet job's two scripts run with nothing installed.
 *
 * The job stopped running `npm ci` because these scripts import only this repo's own files. One
 * package import added anywhere they reach would pass every other test and fail only in that job;
 * `ts-source.mjs` refuses it here too, so it fails in this file first.
 */
const ROOT = resolve(import.meta.dirname, '..');
const BROKEN = /needs an install|ERR_[A-Z_]+/;

function run(...args: string[]): string {
  const { stdout, stderr } = spawnSync(process.execPath, ['--import', './scripts/ts-source.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });
  return `${stdout}${stderr}`;
}

describe('the Ratchet scripts, with nothing installed', () => {
  it('refuses a package import, installed or not', () => {
    expect(run('--input-type=module', '-e', "import 'vitest'")).toMatch(/'vitest' needs an install/);
  });

  // Each stops at its own first complaint, which it can only reach once every import has loaded.
  it('loads compat-shards.ts', () => {
    const nowhere = join(tmpdir(), 'ts-source-no-such-folder');
    expect(run('scripts/compat-shards.ts', 'merge', nowhere, join(nowhere, 'out.json'))).not.toMatch(BROKEN);
  });

  it('loads compat-page.ts', () => {
    expect(run('scripts/compat-page.ts', '--check')).not.toMatch(BROKEN);
  });
});
