/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — every workspace checks its types with tsrs. `tsc` is left to the builds, which emit the
 * published files. What fails here: a `typecheck` script that goes back to tsc, or that writes files.
 */
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const MANIFESTS = ['{packages,apps,examples}/*/package.json', 'benchmarks/package.json'];

describe('the typecheck scripts', () => {
  const found = globSync(MANIFESTS, { cwd: ROOT }).flatMap((file) => {
    const { scripts } = JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as { scripts?: Record<string, string> };
    return scripts?.typecheck ? [{ file, script: scripts.typecheck }] : [];
  });

  it('are found', () => {
    expect(found.length).toBeGreaterThan(40);
  });

  it.each(found)('$file runs tsrs and writes nothing', ({ script }) => {
    expect(script).toMatch(/(^|&& )tsrs .*--noEmit/);
    expect(script).not.toMatch(/\btsc\b/);
  });
});
