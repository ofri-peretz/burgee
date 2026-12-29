/**
 * Z1 / U7 — the shape lock. A working program is ONE file: `npm i caique`, write it, run it.
 * No build step, no config, no directory convention.
 *
 * It installs the real packed tarballs — caique's and the same-repo packages it depends
 * on — rather than importing from source, because importing from source would not prove that
 * a stranger can do this. Mirrors `flagstaff/src/shape.test.ts`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { discard } from './__fixtures__/scratch-dir.js';

/** npm on Windows is `npm.cmd`, which Node will only spawn through a shell. */
const WINDOWS = process.platform === 'win32';
function npm(args: string[], options: Parameters<typeof execFileSync>[2]): string {
  return String(execFileSync(WINDOWS ? 'npm.cmd' : 'npm', args, { ...options, shell: WINDOWS }));
}

const pkgRoot = fileURLToPath(new URL('..', import.meta.url));
const bellpullRoot = resolve(pkgRoot, '../bellpull');
const closeoutRoot = resolve(pkgRoot, '../closeout');
const linegaugeRoot = resolve(pkgRoot, '../linegauge');
const paratextRoot = resolve(pkgRoot, '../paratext');
const roundelRoot = resolve(pkgRoot, '../roundel');

/**
 * The whole program: the decision a CLI makes before it prompts. With no terminal a missing
 * required value is a usage error that names the flag; with one, it is a prompt. `tty` on
 * argv declares the terminal, which is how both paths are proven from a test that is a pipe.
 */
const ONE_FILE = `import { decide } from 'caique/decide';

const tty = process.argv[2] === 'tty';
const verdict = decide({
  value: undefined,
  spec: { kind: 'text', message: 'Where should it go?' },
  option: 'output-dir',
  runtime: { env: {}, isTTY: { stdin: tty } },
  required: true,
});
process.stdout.write(\`\${verdict.action} \${verdict.code ?? '-'} \${verdict.message ?? ''}\\n\`);
`;

let dir: string;

function node(file: string, ...argv: string[]): string {
  return execFileSync(process.execPath, [file, ...argv], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'caique-shape-'));
  // One `npm pack` for all of them: npm starts once and prints a tarball per line, in order.
  const tarballs = npm(['pack', '--silent', '--pack-destination', dir, bellpullRoot, closeoutRoot, linegaugeRoot, paratextRoot, roundelRoot, pkgRoot], { cwd: pkgRoot, encoding: 'utf8' })
    .trim()
    .split(/\r?\n/u)
    .map((tarball) => join(dir, tarball.trim()));
  npm(['install', '--no-audit', '--no-fund', '--silent', ...tarballs], { cwd: dir, stdio: 'ignore' });
  writeFileSync(join(dir, 'cli.mjs'), ONE_FILE);
}, 120_000);

/** Every assertion spawns; see `roundel/src/shape.test.ts` for why a spawn needs 30 s under turbo. */
const SPAWN = 30_000;

// Teardown gets setup's clock, not a spawn's. It is one `rmSync` of a small install, and under
// the pre-push battery — every package's suite at once — it still ran past 30 s: vitest
// reported "Hook timed out in 30000ms", and this was the only hook declaring 30 s.
afterAll(() => discard(dir), 120_000);

describe('Z1 — one file, npm i, no build step', { timeout: SPAWN }, () => {
  it('with no terminal, a missing required value is a usage error that names the flag', () => {
    expect(node('cli.mjs')).toBe('error USAGE --output-dir is required when there is no terminal\n');
  });

  it('on a terminal, the same call is a prompt', () => {
    expect(node('cli.mjs', 'tty')).toBe('prompt - \n');
  });

  it('the user authored exactly one file, and never ran a build', () => {
    const authored = readdirSync(dir).filter(
      (f) => !['node_modules', 'package.json', 'package-lock.json'].includes(f) && !f.endsWith('.tgz'),
    );
    expect(authored).toEqual(['cli.mjs']);
  });

  it('is consumable from CommonJS too — the same ESM file, through require(esm) (K2)', () => {
    const cjs = join(dir, 'probe.cjs');
    writeFileSync(
      cjs,
      [
        "const { ask, decide, processRuntime } = require('caique');",
        "const clack = require('caique/clack');",
        "const inquirer = require('caique/inquirer');",
        "process.stdout.write([ask, decide, processRuntime, clack.limitOptions, inquirer.createPrompt].map((f) => typeof f).join(' '));",
      ].join('\n'),
    );
    try {
      expect(node(cjs)).toBe('function function function function function');
    } finally {
      rmSync(cjs, { force: true }); // the one-file assertion above must stay true
    }
  });

  // bellpull since 2026-10-20: `caique/inquirer/prompts`' `editor` starts the user's editor
  // through `bellpull/cross-spawn`, the family's spawn, rather than `node:child_process` by hand.
  it('the package it installed depends on bellpull, closeout, linegauge, paratext and roundel and on nothing else (U6: 0 external, 5 same-repo)', () => {
    const installed = JSON.parse(readFileSync(join(dir, 'node_modules/caique/package.json'), 'utf8')) as { dependencies?: Record<string, string> };
    expect(Object.keys(installed.dependencies ?? {}).toSorted()).toEqual(['bellpull', 'closeout', 'linegauge', 'paratext', 'roundel']);
    expect(existsSync(join(dir, 'node_modules/bellpull/package.json'))).toBe(true);
    expect(existsSync(join(dir, 'node_modules/closeout/package.json'))).toBe(true);
    expect(existsSync(join(dir, 'node_modules/linegauge/package.json'))).toBe(true);
    expect(existsSync(join(dir, 'node_modules/paratext/package.json'))).toBe(true);
    expect(existsSync(join(dir, 'node_modules/roundel/package.json'))).toBe(true);
    expect(existsSync(join(dir, 'node_modules/caique/node_modules'))).toBe(false);
  });
});
