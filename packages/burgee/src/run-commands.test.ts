/**
 * `run(defineCommand({ commands }))` used to drop `commands`: `run` copied only the root's
 * own fields, so every subcommand answered "unknown command" (found building ringosec's
 * `scan` on 2.2.6). Only `defineProgram` reads `commands`, so `run` now refuses such a
 * command and names the fix, rather than pulling `defineProgram` into every bare bundle.
 */
import { describe, expect, it } from 'vitest';

import { defineCommand, defineProgram, run } from './index.js';

const io = (out: string[]) => ({ stdout: { write: (s: string) => void out.push(s) }, stderr: { write: () => undefined }, exit: () => undefined });

describe('run with a command that has subcommands', () => {
  it('refuses it and names defineProgram', async () => {
    const cmd = defineCommand({ name: 'ringosec', commands: [defineCommand({ name: 'scan', effects: 'read_only', run: () => ({}) })] });
    await expect(run(cmd, { argv: ['scan'], ...io([]) })).rejects.toThrow("use defineProgram");
  });

  it('runs the subcommand once wrapped in defineProgram', async () => {
    const out: string[] = [];
    await run(defineProgram({ name: 'ringosec', commands: [defineCommand({ name: 'scan', effects: 'read_only', run: () => ({ scanned: true }) })] }), { argv: ['scan', '--json'], ...io(out) });
    expect(JSON.parse(out.join(''))).toMatchObject({ ok: true, data: { scanned: true } });
  });
});
