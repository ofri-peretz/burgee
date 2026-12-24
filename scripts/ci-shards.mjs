#!/usr/bin/env node

/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * ci-shards.mjs — which of the affected workspaces each quality-full.yml runner takes.
 *
 * `affected.mts` says what a pull request can have changed; this says where each of those runs.
 * The last shard of a lane in this table is never a list: it is whatever no other shard took, so
 * a new workspace runs without being named here. `scripts/ci-shards-lock.test.ts` holds it.
 *
 *   node scripts/ci-shards.mjs <test|coverage> <shard>   < affected.mts output
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import url from 'node:url';

const docs = (name) => /^docs(-|$)/u.test(name);
const oxmutate = (name) => name === 'oxmutate';
const burgee = (name) => name === 'burgee';

/** The first shard of each lane keeps the lane's own check name and Turbo cache. */
export const SHARDS = {
  test: { packages: (name) => !docs(name) && !oxmutate(name), docs, oxmutate },
  coverage: { rest: (name) => !burgee(name), burgee },
};

/** The names `id` of `lane` takes. Throws for a shard that does not exist: none would be a green run of nothing. */
export function shard(lane, id, names) {
  const takes = SHARDS[lane]?.[id];
  if (!takes) throw new Error(`ci-shards: no shard ${lane}/${id}`);
  return names.filter(takes);
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  const [lane, id] = process.argv.slice(2);
  const set = JSON.parse(readFileSync(0, 'utf8'));
  const names = lane === 'coverage' ? set.packages : set.workspaces;
  process.stdout.write(shard(lane, id, names).join('\n'));
}
