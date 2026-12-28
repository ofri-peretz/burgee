/**
 * The cases every burgee passes, in any language: `cases.jsonl`, one JSON object per line.
 * `argv`, `env` and `stdin` go in; `code`, `stdout` and `stderr` are what must come out.
 *
 *   node contract/record.mjs           rewrite what comes out from the built JavaScript burgee
 *   node contract/record.mjs --check   exit 1 when a case no longer matches it
 *
 * To add a case, add a line with its `argv` and run the first command. `"hangs": true` gives it a
 * handler that never finishes, for what `--timeout` does. `"plugins"` adds plugins written as data:
 * a hook may carry `filter` (a pattern for the command), `returns` and `throws`. `fired` then lists
 * every hook that ran, in order, with what it was given.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

export const definition = JSON.parse(read('program.json'));
export const cases = read('cases.jsonl').trim().split('\n').map((line) => JSON.parse(line));

const into = (chunks) => ({ columns: 80, isTTY: false, write: (text) => chunks.push(text) > 0 });

const plugin = ({ name, enforce, hooks }, fired) => ({
  name,
  contract: 1,
  ...(enforce && { enforce }),
  hooks: Object.fromEntries(
    Object.entries(hooks).map(([stage, { filter, returns, throws }]) => [
      stage,
      {
        // eslint-disable-next-line secure-coding/detect-non-literal-regexp -- comes from the committed cases
        ...(filter && { filter: { command: new RegExp(filter) } }),
        handler: (given) => {
          fired.push({ plugin: name, stage, ...given });
          if (throws) throw new Error(`${throws}`);
          return returns;
        },
      },
    ]),
  ),
});

/** Run one case. Every handler returns what it was given, plus `changed` when it is idempotent. */
export async function play({ defineCommand, defineProgram, run }, { argv, env = {}, stdin, hangs, plugins }) {
  const commands = definition.commands.map((command) =>
    defineCommand({
      ...command,
      run: ({ options, args }) =>
        hangs ? new Promise(() => {}) : { options, args, ...(command.effects === 'idempotent' && { changed: true }) },
    }),
  );
  let code = null;
  const stdout = [];
  const stderr = [];
  const fired = [];
  const program = defineProgram({ ...definition, commands });
  for (const given of plugins ?? []) program.use(plugin(given, fired));
  await run(program, {
    argv,
    env,
    cwd: '/',
    ...(stdin !== undefined && { stdin: Readable.from([stdin]) }),
    stdout: into(stdout),
    stderr: into(stderr),
    exit: (given) => void (code ??= given),
  });
  return { code, stdout: stdout.join(''), stderr: stderr.join(''), ...(plugins && { fired }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const burgee = await import('burgee');
  const lines = await Promise.all(
    cases.map(async ({ argv, env, stdin, hangs, plugins }) => {
      const given = { argv, env, stdin, hangs, plugins };
      return JSON.stringify({ ...given, ...(await play(burgee, given)) });
    }),
  );
  const text = `${lines.join('\n')}\n`;
  if (!process.argv.includes('--check')) writeFileSync(new URL('cases.jsonl', import.meta.url), text);
  else if (text !== read('cases.jsonl')) {
    console.error('contract/cases.jsonl no longer matches burgee: run `node contract/record.mjs` and read the diff');
    process.exitCode = 1;
  }
}
