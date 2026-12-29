/**
 * Lock — a plugin's lifecycle closes on every front end, not just the engine.
 *
 * The plugin contract is three hooks, and the contract between them is what makes them usable:
 * `preRun` opens, and **exactly one of `postRun` or `onError` closes**. A plugin that starts a
 * span, opens a file, takes a lock or writes an audit line in `preRun` has nowhere to finish it
 * otherwise, and "nowhere" is not an edge case — it is every command that throws.
 *
 * The engine holds that contract: `dispatch` fires `preRun`, runs, fires `postRun`, and a throw
 * unwinds to `report`, which fires `onError`. **The two façades did not.** Both ran
 * `preRun → handler → postRun` as a `.then` chain, so a handler that threw skipped `postRun`
 * *and* never reached `onError` — a plugin got an opening hook and no closing one at all.
 *
 * That is the worse half of the defect. The plainer half: `onError` was never fired by either
 * façade under any circumstances, so a plugin declaring it was **silently dead** on a
 * commander- or yargs-syntax program. Those are the two drop-in front ends this package exists
 * for, and neither commander nor yargs has a plugin system of its own — so the hook a user came
 * here for was the one that did not run.
 *
 * Every case below fails on the `.then`-only chain.
 */
import { describe, expect, it } from 'vitest';

import { Command } from './commander.js';
import { definePlugin } from './plugin.js';
import yargs from './yargs.js';

import { defineCommand, defineProgram, ExitCode, runCommand } from './index.js';

/** Records which hooks it was given, in order, for whichever front end runs it. */
function recorder(log: string[]) {
  return definePlugin({
    name: 'recorder',
    hooks: {
      preRun: { handler: ({ command }) => void log.push(`pre:${command}`) },
      postRun: { handler: ({ command }) => void log.push(`post:${command}`) },
      onError: { handler: ({ command }) => void log.push(`error:${command}`) },
    },
  });
}

const BOOM = 'the handler came apart';

describe('a plugin gets a closing hook on every front end', () => {
  it('commander: postRun closes a command that succeeds', async () => {
    const log: string[] = [];
    const program = new Command('app').use(recorder(log));
    program.command('ship').action(() => undefined);
    await program.parseAsync(['ship'], { from: 'user' });
    expect(log).toEqual(['pre:ship', 'post:ship']);
  });

  it('commander: onError closes a command that throws', async () => {
    const log: string[] = [];
    const program = new Command('app').use(recorder(log));
    program.command('ship').action(() => {
      throw new Error(BOOM);
    });
    await expect(program.parseAsync(['ship'], { from: 'user' })).rejects.toThrow(BOOM);
    expect(log, 'a plugin opened in preRun and was never given a hook to close in').toEqual(['pre:ship', 'error:ship']);
  });

  it('yargs: postRun closes a command that succeeds', async () => {
    const log: string[] = [];
    const cli = yargs(['ship']).use(recorder(log)).command('ship', 'send it', {}, () => undefined);
    await cli.parseAsync();
    expect(log).toEqual(['pre:ship', 'post:ship']);
  });

  it('yargs: onError closes a command that throws', async () => {
    const log: string[] = [];
    const cli = yargs(['ship'])
      .use(recorder(log))
      .command('ship', 'send it', {}, () => {
        throw new Error(BOOM);
      })
      .fail(false);
    await expect(cli.parseAsync()).rejects.toThrow(BOOM);
    expect(log, 'a plugin opened in preRun and was never given a hook to close in').toEqual(['pre:ship', 'error:ship']);
  });

  it('closes exactly once, never both ways', async () => {
    const log: string[] = [];
    const program = new Command('app').use(recorder(log));
    program.command('ship').action(() => {
      throw new Error(BOOM);
    });
    await expect(program.parseAsync(['ship'], { from: 'user' })).rejects.toThrow(BOOM);
    expect(log.filter((l) => l.startsWith('post:')), 'postRun ran on a command that failed').toEqual([]);
  });
});

/** One plugin that breaks, then one that must still be told. */
const pair = (log: string[]) => [
  definePlugin({
    name: 'broken',
    hooks: {
      onError: {
        handler: () => {
          throw new Error('the plugin came apart');
        },
      },
    },
  }),
  recorder(log),
] as const;
const rejects = async () => await Promise.reject('no error object');
const refuse = () => {
  throw new Error('the plugin came apart');
};
const warned = async (): Promise<Error> => await new Promise((resolve) => process.once('warning', resolve));

describe('a plugin whose onError fails does not hide the error it was told about', () => {
  it('native: the command error is reported, the next plugin runs, and the failure is a warning', async () => {
    const log: string[] = [];
    const [broken, next] = pair(log);
    const program = defineProgram({
      name: 'app',
      commands: [
        defineCommand({
          name: 'ship',
          effects: 'read_only',
          run: () => {
            throw new Error(BOOM);
          },
        }),
      ],
    });
    program.use(broken);
    program.use(next);
    const warning = warned();
    const r = await runCommand(program, ['ship']);
    expect(r.code).toBe(ExitCode.RUNTIME);
    expect(r.stderr).toContain(BOOM);
    expect(log).toContain('error:ship');
    expect((await warning).message).toBe('plugin "broken" failed in onError: the plugin came apart');
  });

  it('native: a plugin that throws a plain value is still named in the warning', async () => {
    const program = defineProgram({
      name: 'app',
      commands: [
        defineCommand({
          name: 'ship',
          effects: 'read_only',
          run: () => {
            throw new Error(BOOM);
          },
        }),
      ],
    });
    program.use(definePlugin({ name: 'plain', hooks: { onError: { handler: rejects } } }));
    const warning = warned();
    const r = await runCommand(program, ['ship']);
    expect(r.stderr).toContain(BOOM);
    expect((await warning).message).toBe('plugin "plain" failed in onError: no error object');
  });

  it('native: a preRun that throws ends the run, and the command never starts', async () => {
    let ran = false;
    const program = defineProgram({
      name: 'app',
      commands: [defineCommand({ name: 'ship', effects: 'read_only', run: () => void (ran = true) })],
    });
    program.use(definePlugin({ name: 'gate', hooks: { preRun: { handler: refuse } } }));
    const r = await runCommand(program, ['ship']);
    expect(r.code).toBe(ExitCode.RUNTIME);
    expect(r.stderr).toContain('the plugin came apart');
    expect(ran).toBe(false);
  });

  it('commander: the command error is the one the caller gets', async () => {
    const log: string[] = [];
    const [broken, next] = pair(log);
    const program = new Command('app').use(broken).use(next);
    program.command('ship').action(() => {
      throw new Error(BOOM);
    });
    await expect(program.parseAsync(['ship'], { from: 'user' })).rejects.toThrow(BOOM);
    expect(log).toContain('error:ship');
  });

  it('yargs: the command error is the one the caller gets', async () => {
    const log: string[] = [];
    const [broken, next] = pair(log);
    const cli = yargs(['ship'])
      .use(broken)
      .use(next)
      .command('ship', 'send it', {}, () => {
        throw new Error(BOOM);
      })
      .fail(false);
    await expect(cli.parseAsync()).rejects.toThrow(BOOM);
    expect(log).toContain('error:ship');
  });
});
