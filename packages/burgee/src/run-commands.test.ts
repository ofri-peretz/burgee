/**
 * `run(defineCommand({ commands }))` used to drop `commands`: `run` copied only the root's
 * own fields, so every subcommand answered "unknown command" (found building ringosec's
 * `scan` on 2.2.6). `run` now builds the tree through `defineProgram`, the one path that
 * reads `commands`.
 */
import { describe, expect, it } from 'vitest';

import { defineCommand, run } from './index.js';

describe('run with a command that has subcommands', () => {
  it('runs the subcommand rather than dropping it', async () => {
    const out: string[] = [];
    let code = 0;
    await run(
      defineCommand({
        name: 'ringosec',
        commands: [defineCommand({ name: 'scan', effects: 'read_only', run: () => ({ scanned: true }) })],
      }),
      { argv: ['scan', '--json'], stdout: { write: (s) => void out.push(s) }, stderr: { write: () => undefined }, exit: (c) => void (code = c) },
    );
    expect(code).toBe(0);
    expect(JSON.parse(out.join(''))).toMatchObject({ ok: true, data: { scanned: true } });
  });

  it("keeps the root's description in help", async () => {
    const out: string[] = [];
    await run(
      defineCommand({ name: 'ringosec', description: 'Scans a repo for findings', commands: [defineCommand({ name: 'scan', effects: 'read_only', run: () => ({}) })] }),
      { argv: ['--help'], stdout: { write: (s) => void out.push(s) }, stderr: { write: () => undefined }, exit: () => undefined },
    );
    expect(out.join('')).toContain('Scans a repo for findings');
  });
});
