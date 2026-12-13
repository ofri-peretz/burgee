/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — contract-properties end state, second half: every published package with a contract
 * imports the arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * A package "has a contract" when its `exports` publish a `*schema.json`. Each one is in exactly
 * one table: `ADOPTED` (its generated module is committed, still what `--emit` writes today, and a
 * test in the package imports it) or `PENDING` (scheduled, not forgotten). Like
 * `extension-surface-lock.test.ts`, this does not fail on the pending rows; it fails when a row
 * drifts: a new published schema in neither table, a generated module edited by hand or left
 * stale after its schema changed, or an adopted package whose tests stopped importing it.
 *
 * Seen red before the first adoption: with `packages/flagstaff/src/__fixtures__/plugin-arbitraries.ts`
 * absent, the freshness case failed for flagstaff (4 others passed); with it, 5 passed.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// eslint-disable-next-line import-next/no-relative-packages -- by path, the source `props --emit` runs: a bare `contractdiff` resolves to a dist/ that may not be built
import { noGit, readContract } from '../packages/contractdiff/src/command-diff.js';
// eslint-disable-next-line import-next/no-relative-packages -- as above
import { emitArbitraries } from '../packages/contractdiff/src/props-emit.js';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

interface Adopted {
  /** The schema the package's own validator reads, relative to the repository root. */
  readonly contract: string;
  /** Where `props --emit` writes its arbitraries: under `__fixtures__/`, so it never ships. */
  readonly module: string;
}

/**
 * flagstaff validates against `plugin.schema.json`, its slice of the family schema it publishes
 * as `./schema.json`, so the slice is the contract its arbitraries come from. paratext is the same:
 * `capabilityProblems` reads `capability.schema.json`, the capability slice. bellpull has no slice:
 * its `validate` reads the resolver, so its arbitraries come from the family schema it publishes.
 * burgee publishes three schemas; the one a check of its own holds input to is
 * `locale-pack-schema.json` (`checkLocales`). caique is like bellpull: its `validate` reads the
 * family schema's `widgets`, so its arbitraries come from the family schema it publishes. closeout
 * is the same: its `validate` reads the family schema's `handlers` (`$defs/handler`), and so is
 * controlroom, whose `validate` reads `keymaps` and `panes` (`$defs/keymap`, `$defs/pane`), and
 * roundel, whose `validate` reads the family schema's `tokens`, seniority, whose `validate`
 * reads `sources` (`$defs/source`), and linegauge, whose `validate` reads `widths`
 * (`$defs/widthOverride`).
 */
const ADOPTED: Readonly<Record<string, Adopted>> = {
  flagstaff: { contract: 'packages/flagstaff/src/plugin.schema.json', module: 'packages/flagstaff/src/__fixtures__/plugin-arbitraries.ts' },
  paratext: { contract: 'packages/paratext/src/capability.schema.json', module: 'packages/paratext/src/__fixtures__/capability-arbitraries.ts' },
  bellpull: { contract: 'packages/bellpull/src/schema.json', module: 'packages/bellpull/src/__fixtures__/plugin-arbitraries.ts' },
  burgee: { contract: 'packages/burgee/src/locale-pack-schema.json', module: 'packages/burgee/src/__fixtures__/locale-pack-arbitraries.ts' },
  caique: { contract: 'packages/caique/src/schema.json', module: 'packages/caique/src/__fixtures__/plugin-arbitraries.ts' },
  closeout: { contract: 'packages/closeout/src/schema.json', module: 'packages/closeout/src/__fixtures__/plugin-arbitraries.ts' },
  controlroom: { contract: 'packages/controlroom/src/schema.json', module: 'packages/controlroom/src/__fixtures__/plugin-arbitraries.ts' },
  linegauge: { contract: 'packages/linegauge/src/schema.json', module: 'packages/linegauge/src/__fixtures__/plugin-arbitraries.ts' },
  roundel: { contract: 'packages/roundel/src/schema.json', module: 'packages/roundel/src/__fixtures__/plugin-arbitraries.ts' },
  seniority: { contract: 'packages/seniority/src/schema.json', module: 'packages/seniority/src/__fixtures__/plugin-arbitraries.ts' },
};

/** Published with a contract, arbitraries not imported yet: one loop iteration per row. */
const PENDING: readonly string[] = [];

const emitCommand = (row: Adopted): string => `node packages/contractdiff/dist/bin.js props ${row.contract} --emit ${row.module}`;

/** Every published package whose `exports` include a JSON Schema. */
const withContract = (): string[] =>
  readdirSync(join(REPO_ROOT, 'packages'))
    .filter((name) => existsSync(join(REPO_ROOT, 'packages', name, 'package.json')))
    .filter((name) => {
      const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'packages', name, 'package.json'), 'utf8')) as { private?: boolean; exports?: Record<string, unknown> };
      return pkg.private !== true && Object.keys(pkg.exports ?? {}).some((key) => key.endsWith('schema.json'));
    })
    .sort();

/** Test files under a package's `src/`, recursively. */
const testsOf = (pkg: string): string[] => {
  const src = join(REPO_ROOT, 'packages', pkg, 'src');
  return readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.test.ts'))
    .map((file) => join(src, file));
};

describe('every published package with a contract is adopted or pending', () => {
  it('the two tables cover exactly the published packages that export a schema', () => {
    const declared = [...Object.keys(ADOPTED), ...PENDING].sort();
    expect(declared, 'a package that publishes a *schema.json goes in ADOPTED or PENDING in this file').toEqual(withContract());
  });

  it('no package is in both tables', () => {
    expect(PENDING.filter((name) => name in ADOPTED)).toEqual([]);
  });
});

describe.each(Object.entries(ADOPTED))('%s imports its generated arbitraries', (pkg, row) => {
  it('the committed module is what `props --emit` writes from the contract today', () => {
    const file = join(REPO_ROOT, row.module);
    const expected = emitArbitraries(readContract(row.contract, REPO_ROOT, noGit).contract, row.contract).text;
    const actual = existsSync(file) ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : undefined;
    expect(actual, `regenerate it: ${emitCommand(row)}`).toBe(expected);
  });

  it('the module sits under __fixtures__/, so the build leaves it out of the tarball', () => {
    expect(row.module).toMatch(new RegExp(`^packages/${pkg}/src/(?:.+/)?__fixtures__/[^/]+\\.ts$`));
  });

  it('at least one test in the package imports it', () => {
    const name = row.module.split('/').at(-1)?.replace(/\.ts$/, '.js') ?? '';
    const imports = (file: string): boolean => {
      const text = readFileSync(file, 'utf8');
      return [`__fixtures__/${name}'`, `__fixtures__/${name}"`].some((specifier) => text.includes(specifier));
    };
    const importing = testsOf(pkg).filter(imports);
    expect(importing.length, `import ${name} in a test of ${pkg} (see flagstaff's plugin-arbitraries.test.ts)`).toBeGreaterThan(0);
  });
});
