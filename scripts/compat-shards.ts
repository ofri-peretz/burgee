/**
 * Which runner grades which host in compat.yml's `grade` job, and the merge that puts their
 * `results.json` files back together for the required `ratchet` job (D-20261224-ratchet-shards).
 *
 *   tsx scripts/compat-shards.ts hosts "burgee rest"    the hosts that shard names to bin.js
 *   tsx scripts/compat-shards.ts merge <dir> <out>      every results.json under <dir>, as one
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// eslint-disable-next-line import-next/no-relative-packages -- by path, never by name: a bare `compat-oracle/*` resolves from another checkout's dist/ in an uninstalled worktree (compat-oracle R6)
import { active, PREVIOUS_MAJORS } from '../packages/compat-oracle/src/hosts.js';

/**
 * The current hosts' three shards, balanced by the seconds CI logged (run of #2168, 2026-12-24,
 * `bin.js --progress`): `ink` alone 136, the four in `burgee slow` 83, every other one 67.
 * `--majors`, a part of its own, 102. `REST` is computed, so a new host is graded without an edit
 * here.
 */
const NAMED: Record<string, readonly string[]> = { 'burgee ink': ['ink'], 'burgee slow': ['clack', 'signal-exit', 'dotenv', 'inkjs-ui'] };
const REST = 'burgee rest';
export const PARTS: readonly string[] = [...Object.keys(NAMED), REST];

export function hostsOf(part: string): string[] {
  if (part === REST) {
    const named = new Set(Object.values(NAMED).flat());
    return active().flatMap((h) => (named.has(h.name) ? [] : [h.name]));
  }
  const hosts = NAMED[part];
  if (hosts === undefined) throw new Error(`no burgee shard is called "${part}"`);
  return [...hosts];
}

export interface Results {
  measured: string;
  planned: string[];
  grades: { host: string }[];
}

/** One results file from the shards', refusing a host that no shard graded or that two did. */
export function merge(shards: Results[], platform: NodeJS.Platform = process.platform): Results {
  const grades = shards.flatMap((s) => s.grades);
  const seen = new Set<string>();
  for (const { host } of grades) {
    if (seen.has(host)) throw new Error(`graded twice: ${host}`);
    seen.add(host);
  }
  const missing = [...active(), ...PREVIOUS_MAJORS].filter((h) => h.notGradedOn?.platforms.includes(platform) !== true && !seen.has(h.name));
  if (missing.length > 0) throw new Error(`no shard graded: ${missing.map((h) => h.name).join(', ')}`);
  const measured = shards.map((s) => s.measured).sort().at(-1) ?? '';
  return { measured, planned: shards[0]?.planned ?? [], grades };
}

function main([command, first = '', out = '']: string[]): void {
  if (command === 'hosts') {
    process.stdout.write(`${hostsOf(first).join(' ')}\n`);
    return;
  }
  if (command !== 'merge') throw new Error(`unknown command "${command ?? ''}": use hosts or merge`);
  const files = readdirSync(first, { recursive: true, encoding: 'utf8' }).filter((f) => basename(f) === 'results.json');
  const merged = merge(files.map((f) => JSON.parse(readFileSync(join(first, f), 'utf8')) as Results));
  writeFileSync(out, `${JSON.stringify(merged, null, 2)}\n`);
  process.stdout.write(`merged ${String(merged.grades.length)} grades from ${String(files.length)} shard(s)\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
