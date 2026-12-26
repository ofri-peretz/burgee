#!/usr/bin/env node
// The heavy root locks a pull request cannot have moved, for `ROOT_SUITE_SKIP` (D-20261224-heavy-locks-by-change).
// Prints a comma-separated list. When git cannot say what changed it prints nothing, so everything runs.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Files every heavy lock depends on, beyond what turbo.json names as feeding every build
 * (`globalDependencies`): the root's manifest and Node version, what the locks import, this rule.
 * The CI job, its setup action and Vitest's configuration change how a lock is run, not what it
 * reads; the push to main runs them all after such a change (D-20261225-heavy-locks-ci-files).
 */
const SHARED =
  /^(?:package\.json|turbo\.json|\.nvmrc|\.npmrc|scripts\/(?:scratch-dir|heavy-locks-skip)\..+)$/;
const globalDependencies = () => JSON.parse(readFileSync('turbo.json', 'utf8')).globalDependencies;

/** `roots` and the family packages they depend on: what ink-alias-lock packs. */
function family(roots) {
  const seen = new Set();
  const queue = [...roots];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    const manifest = `packages/${name}/package.json`;
    if (seen.has(name) || !existsSync(manifest)) continue;
    seen.add(name);
    queue.push(...Object.keys(JSON.parse(readFileSync(manifest, 'utf8')).dependencies ?? {}));
  }
  return [...seen];
}

const DOCS_APPS = '.github/vercel-apps.json';
/** What `scripts/family-install.ts` reads to pack and install the family. */
const FAMILY_INSTALL = ['packages/', 'scripts/family-install.ts', 'apps/docs-chassis/src/packages.ts', 'apps/docs-chassis/src/config.ts', DOCS_APPS];
/** What deploy-lock runs or reads: the two deploy workflows, each site's settings, the page the release band names. */
const deployInputs = () => [
  '.github/workflows/deploy-docs.yml',
  '.github/workflows/scheduled-release.yml',
  DOCS_APPS,
  'vercel.json',
  ...Object.values(JSON.parse(readFileSync(DOCS_APPS, 'utf8')).apps).map(({ dir }) => `${dir}/vercel.json`),
  '.sdlc/bands/scoreboard-public.json',
  'apps/docs/content/docs/compatibility.mdx',
];

/** Each heavy lock, and the paths beyond SHARED and its own file that can change its verdict. */
export const heavyLocks = () => ({
  'scripts/ink-alias-lock.test.ts': ['examples/', ...family(['controlroom']).map((name) => `packages/${name}/`)],
  'scripts/typescript-matrix.test.ts': ['packages/'],
  'scripts/declaration-reach.test.ts': ['packages/'],
  'scripts/pack-list-lock.test.ts': ['packages/'],
  'scripts/bin-help-lock.test.ts': ['packages/'],
  'scripts/independence-install-lock.test.ts': FAMILY_INSTALL,
  'scripts/install-graph-lock.test.ts': [...FAMILY_INSTALL, 'scripts/install-graph.ts', 'README.md', 'benchmarks/install-graph.json', 'apps/docs/content/docs/supply-chain.mdx'],
  'scripts/deploy-lock.test.ts': deployInputs(),
});

/** The heavy locks none of `changed` can move. */
export function skippable(changed, locks = heavyLocks(), builds = globalDependencies()) {
  // A package's own tests reach neither its tarball nor its declarations.
  const files = changed.filter((f) => !/^packages\/.+\.test\.tsx?$/.test(f));
  return Object.entries(locks)
    .filter(([lock, own]) => !files.some((f) => f === lock || builds.includes(f) || SHARED.test(f) || own.some((path) => f.startsWith(path))))
    .map(([lock]) => lock);
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  // CI checks out the merge of the pull request into main: its first parent is main.
  const diff = spawnSync('git', ['diff', '--name-only', process.argv[2] ?? 'HEAD^1', 'HEAD'], { encoding: 'utf8' });
  const changed = diff.status === 0 ? diff.stdout.split('\n').filter(Boolean) : [];
  if (changed.length > 0) process.stdout.write(skippable(changed).join(','));
}
