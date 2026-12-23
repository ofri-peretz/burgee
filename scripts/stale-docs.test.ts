import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildSha, type Evidence, reasonFor, type Site } from './stale-docs.mjs';

/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Which docs sites a scheduled release deploys (D-20261223-docs-release-twice-a-day). Too many is
 * paid build time; too few is a site that silently stops matching the code. Each case names the
 * exact set of sites one changed file reaches, over the real table.
 *
 * Proven red, one mutation at a time (2026-12-23):
 *
 * | mutation | fails |
 * | :-- | :-- |
 * | `startsWith(`${site.dir}/`)` loses its slash | a site's own page, and its package's source, reach only that site |
 * | the `evidence.shared &&` guard deleted | a lockfile bump waits for the weekly run |
 * | the `site.familyPages &&` guard deleted | another package's manifest reaches its site and the front door |
 * | the `TEST` filter deleted | a file no site shows reaches none |
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { apps } = JSON.parse(readFileSync(join(ROOT, '.github', 'vercel-apps.json'), 'utf8')) as { apps: Record<string, Site> };
const KEYS = Object.keys(apps);
const FRONT = KEYS.find((key) => apps[key]!.familyPages)!;
const SIBLING = KEYS.find((key) => !apps[key]!.familyPages)!;
const sibling = apps[SIBLING]!;

const NONE: Evidence = { grades: [], sizeChanged: false, shared: false };
const reached = (file: string, evidence: Partial<Evidence> = {}): string[] => KEYS.filter((key) => reasonFor(apps[key]!, [file], { ...NONE, ...evidence }) !== undefined);

describe('the sites one changed file reaches', () => {
  it('nothing changed reaches none', () => {
    expect(KEYS.filter((key) => reasonFor(apps[key]!, [], { ...NONE, shared: true }) !== undefined)).toEqual([]);
  });

  it.each(['benchmarks/results/b4.json', '.github/workflows/compat.yml', 'README.md', 'packages/compat-oracle/src/run.ts', `packages/${sibling.package}/src/index.test.ts`, `${sibling.dir}/tests/site.test.ts`, '.sdlc/bands/artifact-size-baseline.json', 'packages/compat-oracle/baseline/chalk.json'])('a file no site shows reaches none: %s', (file) => {
    expect(reached(file)).toEqual([]);
  });

  it('the front door’s own page reaches only the front door, whose directory is a prefix of every other', () => {
    expect(reached(`${apps[FRONT]!.dir}/content/docs/index.mdx`)).toEqual([FRONT]);
  });

  it('a site’s own page, and its package’s source, reach only that site', () => {
    expect(reached(`${sibling.dir}/content/docs/index.mdx`)).toEqual([SIBLING]);
    expect(reached(`packages/${sibling.package}/src/index.ts`)).toEqual([SIBLING]);
  });

  it('another package’s manifest reaches its site and the front door, which lists every package', () => {
    expect(reached(`packages/${sibling.package}/package.json`).toSorted()).toEqual([FRONT, SIBLING].toSorted());
    expect(reached(`${sibling.dir}/content/docs/coming-from/x.mdx`).toSorted()).toEqual([FRONT, SIBLING].toSorted());
  });

  it.each(['apps/docs-chassis/src/site.ts', '.github/vercel-apps.json'])('what every site is built from reaches every site: %s', (file) => {
    expect(reached(file)).toEqual(KEYS);
  });

  it('a lockfile bump waits for the weekly run', () => {
    expect(reached('package-lock.json')).toEqual([]);
    expect(reached('package-lock.json', { shared: true })).toEqual(KEYS);
  });

  it('a number the home shows counts when it is this package’s', () => {
    const grade = 'packages/compat-oracle/baseline/chalk.json';
    expect(reasonFor(sibling, [grade], { ...NONE, grades: [grade] })).toBe(grade);
    const sizes = '.sdlc/bands/artifact-size-baseline.json';
    expect(reasonFor(sibling, [sizes], { ...NONE, sizeChanged: true })).toBe(sizes);
  });
});

describe('the commit a live page names', () => {
  const sha = 'a'.repeat(40);

  it('is read whichever way round the attributes are', () => {
    expect(buildSha(`<head><meta name="x-build-sha" content="${sha}"/></head>`)).toBe(sha);
    expect(buildSha(`<meta content="${sha}" name="x-build-sha">`)).toBe(sha);
  });

  it('is absent from an error page, a development build and another tag’s sha', () => {
    expect(buildSha('TypeError: fetch failed')).toBeUndefined();
    expect(buildSha('<meta name="x-build-sha" content="dev"/>')).toBeUndefined();
    expect(buildSha(`<meta name="x-build-sha" content="dev"/><meta name="x" content="${sha}"/>`)).toBeUndefined();
  });
});
