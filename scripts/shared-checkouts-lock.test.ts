/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: the reusable workflows' full-history checkouts skip old file contents.
 *
 * Other repos call `changeset-gate.yml` and `hookset-check.yml`. Both need history, not every old
 * version of every file: a caller with old screenshots in its history waited on them in each run.
 * The changeset gate filters blobs on public repos only, because the later lazy fetch has no
 * credentials. The receipts job reads commit messages only, so it checks out `.github` sparsely.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const WORKFLOWS = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), '.github', 'workflows');

interface Workflow {
  jobs: Record<string, { steps: { uses?: string; with?: Record<string, unknown> }[] }>;
}

/** The inputs of a job's first `actions/checkout` step: the one that checks out the calling repo. */
const checkout = (file: string, job: string): Record<string, unknown> | undefined =>
  (loadYaml(readFileSync(join(WORKFLOWS, file), 'utf8')) as Workflow).jobs[job]?.steps.find((step) =>
    step.uses?.startsWith('actions/checkout@'),
  )?.with;

describe('shared workflow checkouts', () => {
  it('the changeset gate fetches history without old file contents on a public repo', () => {
    expect(checkout('changeset-gate.yml', 'changeset')).toMatchObject({
      'fetch-depth': 0,
      filter: "${{ !github.event.repository.private && 'blob:none' || '' }}",
    });
  });

  it('the receipts job fetches history and checks out .github only', () => {
    expect(checkout('hookset-check.yml', 'provedone')).toMatchObject({
      'fetch-depth': 0,
      'sparse-checkout': '.github',
    });
  });
});
