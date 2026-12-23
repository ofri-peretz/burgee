#!/usr/bin/env node

/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * stale-docs.mts — which docs sites a scheduled release has to deploy
 * (`.github/workflows/scheduled-release.yml`, D-20261223-docs-release-twice-a-day).
 *
 * Every deploy is paid Vercel build time, so a site is deployed only when something it shows
 * changed. Each site says which commit it serves (`<meta name="x-build-sha">`); this diffs that
 * commit against HEAD and keeps the site if a file it reads is in the diff ({@link reasonFor}).
 * The live site is the record: a run that failed or never fired is caught up by the next one.
 *
 * turbo cannot answer this: the root workspace devDepends on several packages, so
 * `--filter=...[sha]` reports every workspace changed (D-059).
 *
 * A site that does not say what it serves, or names a commit git does not have, is deployed.
 *
 * Plain Node (type stripping, builtins only), so the job needs no install.
 *
 *   node scripts/stale-docs.mts [--app <key>] [--shared]
 *
 * `--app` adds one site whatever its diff says; `--shared` also counts {@link SHARED}. Prints the
 * app keys as a JSON array on stdout and one line per site on stderr.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import url from 'node:url';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const TABLE = '.github/vercel-apps.json';
const SIZES = '.sdlc/bands/artifact-size-baseline.json';
const FETCH_TIMEOUT_MS = 20_000;
const MAX_DIFF_BYTES = 67_108_864;

export interface Site {
  package: string;
  dir: string;
  productionUrl: string;
  familyPages: boolean;
}

/** What {@link reasonFor} reads about one site besides the diff. */
export interface Evidence {
  /** The compat baselines the package's `capabilities.json` cites; the home shows their totals. */
  grades: readonly string[];
  /** The package's own row in the pack-size ratchet changed; the home shows the size. */
  sizeChanged: boolean;
  /** Count {@link SHARED} too. */
  shared: boolean;
}

/**
 * Build inputs every site shares and almost none shows: a lockfile bump alone would redeploy all
 * of them. They wait for the weekly run, or ride along with the next real change.
 */
const SHARED = new Set(['package-lock.json', 'package.json', 'turbo.json', 'tsconfig.base.json', '.nvmrc', 'vercel.json']);

/** Tests ship in no build. */
const TEST = /^apps\/[^/]+\/tests\/|\.test\.[cm]?tsx?$/u;

/**
 * The first changed file that `site` renders, or undefined when it renders none of them.
 *
 * ponytail: a package's own dependencies are not followed. A family dependency's release bumps
 * the dependent's `package.json`, which is in the diff; follow them if that stops being true.
 */
export function reasonFor(site: Site, files: readonly string[], evidence: Evidence): string | undefined {
  const reads = (file: string): boolean =>
    file.startsWith(`${site.dir}/`) ||
    file.startsWith(`packages/${site.package}/`) ||
    file.startsWith('apps/docs-chassis/') ||
    file === TABLE ||
    evidence.grades.includes(file) ||
    (file === SIZES && evidence.sizeChanged) ||
    (evidence.shared && SHARED.has(file)) ||
    // The front door lists every package, and every package's migration guides.
    (site.familyPages && /^packages\/[^/]+\/package\.json$|^apps\/[^/]+\/content\/docs\/coming-from\//u.test(file));
  return files.find((file) => !TEST.test(file) && reads(file));
}

/** The commit a page says it was built from. */
export function buildSha(page: string): string | undefined {
  const tag = /<meta[^>]*name="x-build-sha"[^>]*>/u.exec(page)?.[0] ?? '';
  return /content="([0-9a-f]{40})"/u.exec(tag)?.[1];
}

function git(...args: string[]): string | undefined {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: MAX_DIFF_BYTES });
  return r.status === 0 ? r.stdout : undefined;
}

function evidenceFor(site: Site, sha: string, shared: boolean): Evidence {
  const capabilities = path.join(ROOT, 'packages', site.package, 'capabilities.json');
  const cited = existsSync(capabilities) ? readFileSync(capabilities, 'utf8').matchAll(/"grade":\s*"([^"]+)"/gu) : [];
  const size = (json: string | undefined): string => JSON.stringify((JSON.parse(json ?? '{}') as Record<string, unknown>)[site.package]);
  return { grades: [...cited].map((m) => m[1] ?? ''), sizeChanged: size(git('show', `${sha}:${SIZES}`)) !== size(git('show', `HEAD:${SIZES}`)), shared };
}

/** Why `site` must be deployed, or undefined when what it serves is current. */
async function verdict(site: Site, shared: boolean): Promise<string | undefined> {
  const page = await fetch(site.productionUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).then((r) => r.text(), String);
  const sha = buildSha(page);
  if (sha === undefined) return 'the live site does not say which commit it serves';
  const files = git('diff', '--name-only', '--no-renames', sha, 'HEAD');
  if (files === undefined) return `it serves ${sha}, which git does not have`;
  return reasonFor(site, files.split('\n').filter(Boolean), evidenceFor(site, sha, shared));
}

async function main(argv: string[]): Promise<void> {
  const at = argv.indexOf('--app');
  const forced = at === -1 ? undefined : argv[at + 1];
  const { apps } = JSON.parse(readFileSync(path.join(ROOT, TABLE), 'utf8')) as { apps: Record<string, Site> };
  if (at !== -1 && (forced === undefined || !Object.keys(apps).includes(forced))) throw new Error(`no app "${String(forced)}" in ${TABLE}. Known: ${Object.keys(apps).join(', ')}`);
  const verdicts = await Promise.all(
    Object.entries(apps).map(async ([key, site]) => [key, key === forced ? 'asked for by name' : await verdict(site, argv.includes('--shared'))] as const),
  );
  for (const [key, why] of verdicts) process.stderr.write(`${why === undefined ? 'current' : 'DEPLOY '}  ${key}${why === undefined ? '' : ` — ${why}`}\n`);
  process.stdout.write(`${JSON.stringify(verdicts.filter(([, why]) => why !== undefined).map(([key]) => key))}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
