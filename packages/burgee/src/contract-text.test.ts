/**
 * The two sentences every burgee, in any language, prints the same way: the usage line names the
 * whole command as it is typed, and an option left without its value is refused in burgee's own
 * words, not in those of the parser underneath.
 */
import { describe, expect, it } from 'vitest';

import { defineCommand, defineProgram, runCommand } from './execute.js';
import { ExitCode } from './exit-code.js';

const program = defineProgram({
  name: 'demo',
  commands: [
    defineCommand({
      name: 'up',
      effects: 'read_only',
      options: { url: { type: 'string', short: 'u' }, yes: { type: 'boolean' } },
      run: () => ({}),
    }),
  ],
});

describe('text shared by every burgee', () => {
  it('names the program in a command’s usage line', async () => {
    const help = await runCommand(program, ['up', '--help']);
    expect(help.stdout.split('\n')[0]).toBe('Usage: demo up [options]');
  });

  it.each([[['up', '--url']], [['up', '-u']]])('refuses %j in its own words', async (argv) => {
    const r = await runCommand(program, argv);
    expect(r.code).toBe(ExitCode.USAGE);
    expect(r.stderr).toMatch(/^error: --url needs a value\nhint: pass --url <value>\n/u);
  });

  it.each([['--yes=maybe', '--yes'], ['--no-yes=1', '--no-yes']])('refuses the value in %s, naming the option as typed', async (flag, named) => {
    const r = await runCommand(program, ['up', flag]);
    expect(r.code).toBe(ExitCode.USAGE);
    expect(r.stderr.startsWith(`error: ${named} takes no value\nhint: pass it without "="\n`)).toBe(true);
  });

  it.each([[['up', '--url', '--yes', '--json']], [['up', '-u', '--json']]])('and %j, where another option follows', async (argv) => {
    const r = await runCommand(program, argv);
    expect(r.code).toBe(ExitCode.USAGE);
    expect(JSON.parse(r.stdout)).toMatchObject({
      error: { message: '--url needs a value', hint: 'pass --url=<value>' },
    });
  });

  it('names the option when its value is itself a run of dashes', async () => {
    const r = await runCommand(program, ['up', '--url', '-'.repeat(64)]);
    expect(r.code).toBe(ExitCode.USAGE);
    expect(r.stderr).toMatch(/^error: --url needs a value\nhint: pass --url=<value>\n/u);
  });

  it('keeps its own words when the word after the option is a long flag typed with one dash', async () => {
    const r = await runCommand(program, ['up', '--url', '-yes']);
    expect(r.code).toBe(ExitCode.USAGE);
    expect(r.stderr).toMatch(/^error: --url needs a value\nhint: did you mean --yes\?/u);
  });
});
