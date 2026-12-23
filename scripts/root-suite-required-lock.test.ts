// The repository's own locks must run in a required job, or a combination of PRs that are each
// green alone merges stale: #891 and the generated API reference did on 2026-10-09, and the
// release PR then failed. Quality (Full) Gate is required, and needs the `locks` job that runs them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const workflow = readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', 'quality-full.yml'), 'utf8');

describe('the root lock suite runs where a PR cannot merge past it', () => {
  it('runs vitest.root.config.ts in quality-full.yml\'s locks job, which the gate reads', () => {
    const job = workflow.slice(workflow.indexOf('\n  locks:\n'), workflow.indexOf('\n  build:\n'));
    expect(job).toContain('npx vitest run --config vitest.root.config.ts');
    expect(workflow).toContain('R_LOCKS: ${{ needs.locks.result }}');
    expect(workflow).toMatch(/for r in [^;]*"\$R_LOCKS"/u);
  });
});
