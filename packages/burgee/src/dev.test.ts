/**
 * dev-loop W1–W6: a temp CLI, the watcher against a PassThrough stdio pair, an edit,
 * and then: the new tool appears in `tools/list`, `tools/list_changed` was emitted, and a
 * call is routed to the *new* handler rather than a cached one. That last assertion was
 * written first against a load without the cache-busting query and observed failing
 * (rule 4). W6 is measured on a generated 30-command CLI.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { discard } from './__fixtures__/scratch-dir.js';
import { dev, diffManifests, load } from './dev.js';

const pkgRoot = fileURLToPath(new URL('..', import.meta.url));
const fixtures = resolve(pkgRoot, '.dev-fixtures');
/** The framework, as the temp CLI imports it: the source entry, one path this test knows. */
const burgee = JSON.stringify(resolve(pkgRoot, 'src/index.ts'));

/**
 * W6's budget: save-to-callable under 500 ms, *or* under five imports of the same entry on the
 * same machine, whichever is larger (A30). The absolute number alone graded the host: 1,035 ms
 * on a Windows CI runner and 4,098 ms in a loaded local pre-push battery, for no change to the
 * code. The floor is comparable work, not a CPU loop — `migrate-bench.test.ts` records why a
 * regex yardstick does not cancel a contended runner. Calibrated on an Apple M4 Pro: the reload
 * measured 0.45-1.57 floors idle and 0.83-2.62 with four copies of this case running at once,
 * so five still fires on a reload that does several times the work of one import.
 */
const RELOAD_BUDGET_MS = 500;
const RELOAD_FLOORS = 5;
const WAIT_MS = 4000;

function cli(commands: string): string {
  return `import { defineCommand, defineProgram } from ${burgee};
export const program = defineProgram({ name: 'devdemo', description: 'the dev-loop demo', commands: [${commands}] });
`;
}

const greet = (word: string, description = 'Greet someone'): string =>
  `defineCommand({ name: 'greet', description: '${description}', effects: 'read_only', arguments: [{ name: 'name', required: true }], run: ({ positionals }) => \`${word}, \${positionals[0]}\` })`;
const ping = `defineCommand({ name: 'ping', description: 'Reply', effects: 'read_only', run: () => 'pong' })`;

interface Rpc {
  send: (body: Record<string, unknown>) => void;
  /** Resolve with the next line satisfying the predicate, from what was already written or what comes. */
  next: (test: (m: Record<string, unknown>) => boolean) => Promise<Record<string, unknown>>;
  input: PassThrough;
  output: { write: (s: string) => boolean };
  lines: Record<string, unknown>[];
}

function rpc(): Rpc {
  const input = new PassThrough();
  const lines: Record<string, unknown>[] = [];
  const waiting: { test: (m: Record<string, unknown>) => boolean; resolve: (m: Record<string, unknown>) => void }[] = [];
  const output = {
    write: (s: string): boolean => {
      for (const line of s.split('\n').filter((l) => l.trim() !== '')) {
        const m = JSON.parse(line) as Record<string, unknown>;
        lines.push(m);
        const i = waiting.findIndex((w) => w.test(m));
        if (i !== -1) (waiting.splice(i, 1)[0] as (typeof waiting)[number]).resolve(m);
      }
      return true;
    },
  };
  return {
    input,
    output,
    lines,
    send: (body) => void input.write(`${JSON.stringify({ jsonrpc: '2.0', ...body })}\n`),
    next: (test) =>
      new Promise((res, rej) => {
        const found = lines.find(test);
        if (found !== undefined) {
          res(found);
          return;
        }
        const timer = setTimeout(() => rej(new Error('no matching message within the wait')), WAIT_MS);
        waiting.push({ test, resolve: (m) => (clearTimeout(timer), res(m)) });
      }),
  };
}

const toolNames = (m: Record<string, unknown>): string[] => ((m['result'] as { tools: { name: string }[] }).tools ?? []).map((t) => t.name);
const text = (m: Record<string, unknown>): string => (m['result'] as { content: { text: string }[] }).content[0]?.text ?? '';

let dir = '';
afterEach(() => {
  if (dir !== '') discard(dir);
  dir = '';
});

function scratch(name: string): string {
  dir = join(fixtures, `${name}-${process.pid}-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

describe('burgee dev: reload, serve, notify (W1–W3, W5)', () => {
  it('serves the entry over MCP, and after an edit the new command is listed, announced, and called on its new handler', async () => {
    const at = scratch('reload');
    const entry = join(at, 'cli.ts');
    writeFileSync(entry, cli(greet('Hello')));
    const io = rpc();
    const logged: string[] = [];
    const handle = dev({ entry, input: io.input, output: io.output, log: { write: (s) => logged.push(s) }, watch: false });
    const first = await handle.ready;
    expect(first.kind).toBe('burgee');
    expect(logged.join('')).toContain('loaded devdemo');
    expect(logged.join('')).toContain('Usage:');

    io.send({ id: 1, method: 'initialize', params: {} });
    io.send({ id: 2, method: 'tools/list' });
    expect(toolNames(await io.next((m) => m['id'] === 2))).toEqual(['greet']);
    io.send({ id: 3, method: 'tools/call', params: { name: 'greet', arguments: { name: 'ada' } } });
    expect(JSON.parse(text(await io.next((m) => m['id'] === 3)))).toMatchObject({ ok: true, data: 'Hello, ada' });

    // The edit: a new command, and the old one's handler and description changed. The diff
    // reads schemas, so the description is what marks greet as changed; the handler is what
    // the stale-handler call below is about.
    writeFileSync(entry, cli(`${greet('Hi', 'Greet someone warmly')}, ${ping}`));
    const second = await handle.reload();
    expect(second.manifest.commands.map((c) => c.path.join(' '))).toEqual(['devdemo', 'devdemo greet', 'devdemo ping']);
    await io.next((m) => m['method'] === 'notifications/tools/list_changed');
    expect(logged.at(-1)).toContain('+ devdemo ping');
    expect(logged.at(-1)).toContain('~ devdemo greet');

    io.send({ id: 4, method: 'tools/list' });
    expect(toolNames(await io.next((m) => m['id'] === 4))).toEqual(['greet', 'ping']);
    // The stale-handler assertion: the reloaded greet answers, not the cached one.
    io.send({ id: 5, method: 'tools/call', params: { name: 'greet', arguments: { name: 'ada' } } });
    expect(JSON.parse(text(await io.next((m) => m['id'] === 5)))).toMatchObject({ ok: true, data: 'Hi, ada' });
    io.send({ id: 6, method: 'tools/call', params: { name: 'ping', arguments: {} } });
    expect(JSON.parse(text(await io.next((m) => m['id'] === 6)))).toMatchObject({ ok: true, data: 'pong' });

    io.input.end();
    await handle.done;
  });

  it('reloads on its own when the watched entry changes', async () => {
    const at = scratch('watch');
    const entry = join(at, 'cli.ts');
    writeFileSync(entry, cli(greet('Hello')));
    const io = rpc();
    const handle = dev({ entry, input: io.input, output: io.output, log: { write: () => undefined }, debounceMs: 10 });
    await handle.ready;
    writeFileSync(entry, cli(`${greet('Hello')}, ${ping}`));
    await io.next((m) => m['method'] === 'notifications/tools/list_changed');
    io.send({ id: 1, method: 'tools/list' });
    expect(toolNames(await io.next((m) => m['id'] === 1))).toEqual(['greet', 'ping']);
    handle.close();
    io.input.end();
    await handle.done;
  });

  /*
   * Found by `.sdlc/models/dev-reload.qnt`: two saves that land during one reload both awaited
   * the same `chain`, then imported at once — and a slower older import swapped in last, so the
   * server kept serving a stale manifest. Generation 2 sleeps longest to make that order happen.
   */
  it('serialises reloads that pile up during one, and serves the newest', async () => {
    const at = scratch('serial');
    const entry = join(at, 'cli.mjs');
    writeFileSync(
      entry,
      `import { defineCommand, defineProgram } from ${burgee};
const g = (globalThis.__devGen = (globalThis.__devGen ?? 0) + 1);
(globalThis.__devTrace ??= []).push('start ' + g);
await new Promise((ok) => setTimeout(ok, g === 2 ? 150 : 10));
globalThis.__devTrace.push('end ' + g);
export const program = defineProgram({ name: 'devdemo', description: 'the dev-loop demo', commands: [defineCommand({ name: 'g' + g, description: 'generation ' + g, effects: 'read_only', run: () => g })] });
`,
    );
    const global = globalThis as { __devTrace?: string[]; __devGen?: number };
    const trace = (global.__devTrace = []);
    global.__devGen = 0;
    const io = rpc();
    const handle = dev({ entry, input: io.input, output: io.output, log: { write: () => undefined }, watch: false });
    // oxlint-disable-next-line truepass/no-fixed-sleep -- accepted when the rule was adopted; remove with the next edit here
    await new Promise((ok) => setTimeout(ok, 5));
    await Promise.all([handle.ready, handle.reload(), handle.reload()]);
    expect(trace).toEqual(['start 1', 'end 1', 'start 2', 'end 2', 'start 3', 'end 3']);
    io.send({ id: 1, method: 'tools/list' });
    expect(toolNames(await io.next((m) => m['id'] === 1))).toEqual(['g3']);
    io.input.end();
    await handle.done;
  });

  it('names the diff between two manifests by command path', async () => {
    const at = scratch('diff');
    const entry = join(at, 'cli.ts');
    writeFileSync(entry, cli(greet('Hello')));
    const a = await load(entry, 1);
    writeFileSync(entry, cli(`${greet('Hello')}, ${ping}`));
    const b = await load(entry, 2);
    expect(diffManifests(a.manifest, b.manifest)).toEqual({ added: ['devdemo ping'], removed: [], changed: [] });
    expect(diffManifests(undefined, a.manifest).added).toEqual(['devdemo', 'devdemo greet']);
  });
});

/** Thirty commands whose handlers all answer `word`, so a reload is visible from any of them. */
const thirty = (word: string): string =>
  Array.from({ length: 30 }, (_, i) => `defineCommand({ name: 'c${i}', description: 'command ${i}', effects: 'read_only', options: { a: { type: 'string' }, b: { type: 'boolean' } }, run: () => '${word} ${i}' })`).join(', ');

describe('burgee dev: save-to-callable under 500 ms, or five imports of the entry, on a 30-command CLI (W6)', () => {
  it('reloads thirty commands within the budget', async () => {
    const at = scratch('bench');
    const entry = join(at, 'cli.ts');
    writeFileSync(entry, cli(thirty('one')));
    const io = rpc();
    const handle = dev({ entry, input: io.input, output: io.output, log: { write: () => undefined }, watch: false });
    await handle.ready;
    // One call first: the first call of a session imports `seniority/config` lazily
    // (execute.ts), a one-off cost that is not a reload's. A cold disk put it at 1,538 ms.
    io.send({ id: 0, method: 'tools/call', params: { name: 'c29', arguments: {} } });
    await io.next((m) => m['id'] === 0);
    writeFileSync(entry, cli(thirty('two')));
    // The floor: one fresh import of the very file the reload is about to import.
    const floor = (await load(entry, 1_000)).ms;
    const started = performance.now();
    const loaded = await handle.reload();
    io.send({ id: 1, method: 'tools/call', params: { name: 'c29', arguments: {} } });
    const answer = JSON.parse(text(await io.next((m) => m['id'] === 1))) as { data: string };
    const elapsed = performance.now() - started;
    expect(loaded.manifest.commands).toHaveLength(31);
    expect(answer.data).toBe('two 29');
    const budget = Math.max(RELOAD_BUDGET_MS, RELOAD_FLOORS * floor);
    expect(elapsed, `${elapsed.toFixed(1)} ms — ${(elapsed / floor).toFixed(2)} imports of the entry (${floor.toFixed(1)} ms each here)`).toBeLessThan(budget);
    io.input.end();
    await handle.done;
  });
});

/**
 * W6, the segment the case above leaves out: detecting the save. That case times from
 * `handle.reload()`; the criterion is save-to-callable, so this one drives the real watcher at its
 * default debounce. It writes the file, waits for `notifications/tools/list_changed`, and calls the
 * changed command — timed from the write, held to the same A30 budget, with no fixed sleep.
 */
/**
 * Wait, from line `from` of the channel on, for a `tools/list_changed` after which `answers()`
 * holds. The watcher can also report the writes that created the fixture, just before `dev()`
 * started, so the first notification after a save is not always the save's: this asks again after
 * each one instead of trusting the first, and uses no fixed sleep.
 */
async function reloadedUntil(io: Rpc, from: number, answers: () => Promise<boolean>): Promise<void> {
  const changed = await io.next((m) => m['method'] === 'notifications/tools/list_changed' && io.lines.indexOf(m) >= from);
  if (await answers()) return;
  await reloadedUntil(io, io.lines.indexOf(changed) + 1, answers);
}

/** One `tools/call`, and the envelope it answered with (`ok: false` for a tool not served). */
let callId = 100;
async function call(io: Rpc, name: string): Promise<{ ok?: boolean; data?: unknown }> {
  callId += 1;
  const id = callId;
  io.send({ id, method: 'tools/call', params: { name, arguments: {} } });
  const reply = await io.next((m) => m['id'] === id);
  // A tool not served yet answers with a protocol error, or with text that is not an envelope.
  const body = reply['result'] === undefined ? '' : text(reply);
  return body.startsWith('{') ? (JSON.parse(body) as { ok?: boolean; data?: unknown }) : { ok: false };
}

describe('burgee dev: save-to-callable through the file watcher (W6)', () => {
  it('a save is seen, reloaded and callable within the budget, timed from the write', async () => {
    const at = scratch('watched-bench');
    const entry = join(at, 'cli.ts');
    writeFileSync(entry, cli(thirty('one')));
    const io = rpc();
    const handle = dev({ entry, input: io.input, output: io.output, log: { write: () => undefined } });
    await handle.ready;
    io.send({ id: 0, method: 'tools/call', params: { name: 'c29', arguments: {} } });
    await io.next((m) => m['id'] === 0);
    // The floor, taken before the save so it does not race the reload: one fresh import of an
    // entry the same size as the one the watcher is about to import.
    const floor = (await load(entry, 1_000)).ms;
    const before = io.lines.length;
    const started = performance.now();
    writeFileSync(entry, cli(thirty('two')));
    let answer: unknown;
    await reloadedUntil(io, before, async () => (answer = (await call(io, 'c29')).data) === 'two 29');
    const elapsed = performance.now() - started;
    expect(answer).toBe('two 29');
    const budget = Math.max(RELOAD_BUDGET_MS, RELOAD_FLOORS * floor);
    // The CI log carries this line on every lane: the save-to-callable reading the design asked to record.
    process.stderr.write(`W6 save-to-callable through the watcher: ${elapsed.toFixed(1)} ms (budget ${budget.toFixed(0)} ms, floor ${floor.toFixed(1)} ms) on ${process.platform}\n`);
    expect(elapsed, `${elapsed.toFixed(1)} ms — ${(elapsed / floor).toFixed(2)} imports of the entry (${floor.toFixed(1)} ms each here)`).toBeLessThan(budget);
    handle.close();
    io.input.end();
    await handle.done;
  });
});

/** Every file under `root`, by relative path, with its bytes: the listing and the contents in one map. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (at: string): void => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, e.name);
      if (e.isDirectory()) walk(path);
      else out.set(relative(root, path), readFileSync(path).toString('base64'));
    }
  };
  walk(root);
  return out;
}

/**
 * W4 — Z2 byte-identity. `burgee dev` reads the user's project and writes nothing into it: no
 * cache, no build output, no lockfile, no dotfile. Non-inclusion in burgee's own bundle is
 * locked by `weight.test.ts`; this is the promise about the user's tree, which only a run over a
 * project keeps. The one change in the tree afterwards is the edit the test made itself.
 */
describe('burgee dev leaves the project byte-identical (W4, Z2)', () => {
  it('after a load, an edit, a watched reload and a stop, every file and the listing are as they were', async () => {
    const at = scratch('byte-identity');
    mkdirSync(join(at, 'src'), { recursive: true });
    writeFileSync(join(at, 'package.json'), `${JSON.stringify({ name: 'devdemo', version: '1.0.0', type: 'module', bin: { devdemo: 'src/cli.ts' } }, null, 2)}\n`);
    writeFileSync(join(at, 'devdemo.config.json'), `${JSON.stringify({ greeting: 'Hello' })}\n`);
    writeFileSync(join(at, 'src', 'words.ts'), "export const word = 'Hello';\n");
    const entry = join(at, 'src', 'cli.ts');
    // The entry imports a second file of the project, so the reload re-reads more than one.
    writeFileSync(
      entry,
      `import { word } from './words.ts';
import { defineCommand, defineProgram } from ${burgee};
export const program = defineProgram({ name: 'devdemo', commands: [defineCommand({ name: 'greet', effects: 'read_only', arguments: [{ name: 'name', required: true }], run: ({ positionals }) => word + ', ' + positionals[0] })] });
`,
    );
    const io = rpc();
    const handle = dev({ entry, input: io.input, output: io.output, log: { write: () => undefined } });
    await handle.ready;
    io.send({ id: 1, method: 'tools/call', params: { name: 'greet', arguments: { name: 'ada' } } });
    expect(JSON.parse(text(await io.next((m) => m['id'] === 1)))).toMatchObject({ ok: true, data: 'Hello, ada' });
    const edited = cli(`${greet('Hi')}, ${ping}`);
    const expected = snapshot(at);
    expected.set(relative(at, entry), Buffer.from(edited).toString('base64'));
    const before = io.lines.length;
    writeFileSync(entry, edited);
    await reloadedUntil(io, before, async () => (await call(io, 'ping')).data === 'pong');
    handle.close();
    io.input.end();
    await handle.done;
    expect([...snapshot(at).keys()].sort()).toEqual([...expected.keys()].sort());
    expect(snapshot(at)).toEqual(expected);
  });
});
