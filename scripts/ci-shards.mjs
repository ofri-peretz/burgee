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
 *   node scripts/ci-shards.mjs sites <build|docs|"">     the turbo filters of the docs sites it builds; "" is no filter
 */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import url from 'node:url';

const docs = (name) => /^docs(-|$)/u.test(name);
const oxmutate = (name) => name === 'oxmutate';
const burgee = (name) => name === 'burgee';

/** The docs sites the `docs` shard builds, typechecks and tests; `Build (Turbo)` does the others. Half each. */
const docsShard = (name) => name === 'docs' || (docs(name) && name > 'docs-m');

/** The first shard of each lane keeps the lane's own check name and Turbo cache. */
export const SHARDS = {
  test: { packages: (name) => !docs(name) && !oxmutate(name), docs: docsShard, oxmutate },
  coverage: { rest: (name) => !burgee(name), burgee },
  sites: { build: (name) => docs(name) && !docsShard(name), docs: docsShard },
};

/** The names `id` of `lane` takes. Throws for a shard that does not exist: none would be a green run of nothing. */
export function shard(lane, id, names) {
  const takes = SHARDS[lane]?.[id];
  if (!takes) throw new Error(`ci-shards: no shard ${lane}/${id}`);
  return names.filter(takes);
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  const [lane, id] = process.argv.slice(2);
  if (lane === 'sites') {
    const apps = path.join(import.meta.dirname, '..', 'apps');
    const names = readdirSync(apps).map((dir) => JSON.parse(readFileSync(path.join(apps, dir, 'package.json'), 'utf8')).name);
    process.stdout.write(id === '' ? '' : shard(lane, id, names).map((name) => `--filter=${name}`).join(' '));
  } else {
    const set = JSON.parse(readFileSync(0, 'utf8'));
    const names = lane === 'coverage' ? set.packages : set.workspaces;
    process.stdout.write(shard(lane, id, names).join('\n'));
  }
}
