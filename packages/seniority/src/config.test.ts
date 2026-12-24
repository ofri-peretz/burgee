/** commander-env V6, V7 — discovery order, --no-config, explicit misses, extends with deep merge and cycles, on real temp files. */
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scratchDirs } from './__fixtures__/scratch-dir.js';
import { candidates, deepMerge, discover, loadWithExtends, type Loaded, packageLayer } from './config.js';
import { explain } from './explain-entry.js';
import { ConfigError, resolve as resolveLayers } from './precedence.js';

const scratch = scratchDirs();

const dir = scratch('seniority-config-');
const write = (rel: string, data: unknown): string => {
  const at = join(dir, rel);
  mkdirSync(join(at, '..'), { recursive: true });
  writeFileSync(at, typeof data === 'string' ? data : JSON.stringify(data));
  return at;
};

describe('discovery order (V6)', () => {
  it('lists explicit env, the cwd files by extension, then the user directory', () => {
    const w = resolve('/w');
    const xdg = resolve('/xdg');
    const list = candidates({ name: 'my-tool', cwd: w, env: { MY_TOOL_CONFIG: 'x.json', XDG_CONFIG_HOME: xdg } });
    expect(list.map((c) => c.path)).toEqual([join(w, 'x.json'), join(w, 'my-tool.config.json'), join(w, 'my-tool.config.mjs'), join(w, 'my-tool.config.js'), join(w, 'my-tool.config.cjs'), join(w, 'my-tool.config.ts'), join(w, 'my-tool.config.mts'), join(xdg, 'my-tool', 'config.json')]);
    expect(list.map((c) => c.reason)).toEqual(['MY_TOOL_CONFIG', 'current directory', 'current directory', 'current directory', 'current directory', 'current directory', 'current directory', 'user config directory']);
  });

  it('finds ./name.config.json in the cwd and nothing when there is none (silent)', async () => {
    const cwd = join(dir, 'a');
    write('a/app.config.json', { region: 'eu' });
    const hit = await discover({ name: 'app', cwd, env: {} });
    expect(hit?.data).toEqual({ region: 'eu' });
    expect(await discover({ name: 'app', cwd: join(dir, 'empty'), env: {} })).toBeUndefined();
  });

  it('loads a JavaScript config, object or function', async () => {
    const cwd = join(dir, 'js');
    write('js/app.config.mjs', 'export default () => ({ region: "fn" });');
    expect((await discover({ name: 'app', cwd, env: {} }))?.data).toEqual({ region: 'fn' });
  });

  it('--config names a file explicitly; a missing one is a CONFIG error, not silence (yargs #1676)', async () => {
    const explicit = write('e/custom.json', { region: 'x' });
    expect((await discover({ name: 'app', cwd: dir, env: {}, explicit }))?.data).toEqual({ region: 'x' });
    await expect(discover({ name: 'app', cwd: dir, env: {}, explicit: join(dir, 'nope.json') })).rejects.toThrow(ConfigError);
    await expect(discover({ name: 'app', cwd: dir, env: {}, explicit: join(dir, 'nope.json') })).rejects.toThrow(
      expect.objectContaining({ message: `config file not found: ${join(dir, 'nope.json')}`, hint: 'check --config, or drop it to use discovery' }),
    );
  });

  it('--no-config disables discovery entirely, explicit env included', async () => {
    write('n/app.config.json', { region: 'eu' });
    expect(await discover({ name: 'app', cwd: join(dir, 'n'), env: { APP_CONFIG: join(dir, 'n/app.config.json') }, disabled: true })).toBeUndefined();
  });

  it('reports invalid JSON as a CONFIG error naming the file', async () => {
    write('bad/app.config.json', '{ nope');
    await expect(discover({ name: 'app', cwd: join(dir, 'bad'), env: {} })).rejects.toThrow(/not valid JSON/);
  });
});

describe('extends (V7)', () => {
  it('deep-merges nested keys, the extending file winning (yargs #1305, #1627)', () => {
    expect(deepMerge({ a: { x: 1, y: 1 }, list: [1] }, { a: { y: 2, z: 3 }, list: [2] })).toEqual({ a: { x: 1, y: 2, z: 3 }, list: [2] });
  });

  it('resolves relative to the extending file, left to right, and records the chain', async () => {
    write('x/base.json', { region: 'base', log: { level: 'info', json: false } });
    write('x/team.json', { extends: './base.json', log: { level: 'debug' } });
    const top = write('x/app.config.json', { extends: ['./team.json'], region: 'top' });
    const loaded = await loadWithExtends(top);
    expect(loaded.data).toEqual({ region: 'top', log: { level: 'debug', json: false } });
    expect(loaded.chain.map((p) => basename(p))).toEqual(['base.json', 'team.json', 'app.config.json']);
  });

  it('rejects a cycle by name (yargs #1363)', async () => {
    write('c/a.json', { extends: './b.json' });
    const a = write('c/b.json', { extends: './a.json' });
    await expect(loadWithExtends(a)).rejects.toThrow(`config extends itself: ${a} → ${join(dir, 'c/a.json')} → ${a}`);
  });

  it('resolves a bare target through node_modules, from the extending file (R7)', async () => {
    write('nm/node_modules/acme-base/package.json', { name: 'acme-base', main: 'config.json' });
    write('nm/node_modules/acme-base/config.json', { region: 'shared' });
    const top = write('nm/app.config.json', { extends: 'acme-base', tier: 'pro' });
    const loaded = await loadWithExtends(top);
    expect(loaded.data).toEqual({ region: 'shared', tier: 'pro' });
    // `require.resolve` answers with the real path, which on macOS is under /private.
    expect(loaded.chain).toEqual([realpathSync(join(dir, 'nm/node_modules/acme-base/config.json')), top]);
  });

  it('reads a relative extends target as a path, so a missing one is a missing file, not a package', async () => {
    const f = write('m/app.config.json', { extends: './gone.json' });
    const error: unknown = await loadWithExtends(f).catch((caught: unknown) => caught);
    expect(String(error)).toContain(join(dir, 'm/gone.json'));
    expect(String(error)).not.toContain('cannot be resolved');
  });

  it('names an unresolvable extends target', async () => {
    const f = write('u/app.config.json', { extends: 'no-such-package-xyz' });
    await expect(loadWithExtends(f)).rejects.toThrow(expect.objectContaining({ message: `${f} extends "no-such-package-xyz", which cannot be resolved`, hint: 'use a relative path or an installed package' }));
  });
});

/**
 * R3 and R7 together: a value set in a parent is cited at the parent, and at the parent's line.
 * The layer `loadWithExtends` hands back is one path; without `origins`, every key a chain set
 * was attributed to the outermost file, which is a file that did not set it.
 */
async function chainOf(): Promise<{ loaded: Loaded; base: string; team: string; top: string }> {
  const base = write('o/base.json', '{\n  "region": "base",\n  "log": { "level": "info" },\n  "tier": "free"\n}');
  const team = write('o/team.json', '{\n  "extends": "./base.json",\n  "tier": "team"\n}');
  const top = write('o/app.config.json', '{\n  "extends": "./team.json",\n\n  "log": { "level": "debug" }\n}');
  return { loaded: await loadWithExtends(top), base, team, top };
}

describe('which file in an extends chain set each key (R3, R7)', () => {

  it('records the nearest file that set each top-level key, with that file’s own line', async () => {
    const { loaded, base, team, top } = await chainOf();
    expect(loaded.origins).toStrictEqual({
      region: { path: base, line: 2 },
      tier: { path: team, line: 3 },
      log: { path: top, line: 4 },
    });
  });

  it('is what resolve cites, so provenance and --explain name the parent that set the value', async () => {
    const { loaded, base, team } = await chainOf();
    const r = resolveLayers({ region: {}, tier: {}, log: {}, unset: {} }, { flags: {}, env: {}, config: loaded });
    expect(r.provenance['region']).toEqual({ source: 'config', location: base, line: 2 });
    expect(r.provenance['tier']).toEqual({ source: 'config', location: team, line: 3 });
    // Strict: a candidate with no line carries no `line` key at all, not one set to undefined.
    expect(r.candidates['unset']?.find((c) => c.source === 'config')).toStrictEqual({ source: 'config', location: loaded.path, value: undefined });
    expect(explain('region', r)).toContain(`from config file ${base}:2`);
  });

  it('cites a parent without a line when the parent is not JSON', async () => {
    const base = write('oj/base.mjs', 'export default { region: "js" };');
    const top = write('oj/app.config.json', { extends: './base.mjs', tier: 'pro' });
    expect((await loadWithExtends(top)).origins).toStrictEqual({ region: { path: base }, tier: { path: top, line: 1 } });
  });

  it('adds nothing to a file that extends nothing: its one path is already the answer', async () => {
    const solo = write('os/app.config.json', { region: 'eu' });
    // eslint-disable-next-line conventions/consistent-existence-index-check -- The claim is that the key is absent, not merely undefined.
    expect(Object.hasOwn(await loadWithExtends(solo), 'origins')).toBe(false);
  });
});

describe('the user config directory (V6)', () => {
  it('is `$HOME/.config` when `XDG_CONFIG_HOME` is unset, and absent when neither is', () => {
    const home = resolve('/home/u');
    expect(candidates({ name: 'app', cwd: resolve('/w'), env: { HOME: home } }).at(-1)).toEqual({ path: join(home, '.config', 'app', 'config.json'), reason: 'user config directory' });
    expect(candidates({ name: 'app', cwd: resolve('/w'), env: {} }).map((c) => c.reason)).not.toContain('user config directory');
  });
});

describe('the lines a JSON layer records (R3)', () => {
  it('records only the keys it can find written as `"key":`, and none at all when it finds none', async () => {
    const mixed = write('lines-mixed/app.config.json', '{\n  "\\u0061": 1,\n  "b": 2\n}');
    expect(await loadWithExtends(mixed)).toMatchObject({ data: { a: 1, b: 2 }, lines: { b: 3 } });
    // A key ending in an escaped backslash is written differently from the key, so it is not
    // cited — but its string still closes at the quote after `\\`, so the next key is found.
    const backslash = write('lines-backslash/app.config.json', '{\n  "a\\\\": 1,\n  "b": 2\n}');
    expect((await loadWithExtends(backslash)).lines).toStrictEqual({ b: 3 });
    const escaped = write('lines-none/app.config.json', '{ "\\u0061": 1 }');
    const loaded = await loadWithExtends(escaped);
    expect(loaded.data).toEqual({ a: 1 });
    // eslint-disable-next-line conventions/consistent-existence-index-check -- The claim is that the key is absent, not merely undefined.
    expect(Object.hasOwn(loaded, 'lines')).toBe(false);
  });

  it('still loads a file that is gone by the time its lines are read, with no lines to cite', async () => {
    const at = write('vanishing/app.config.json', { region: 'eu' });
    // A loader that reads and then removes: the scan for line numbers runs after it, on nothing.
    const loaders = {
      '.json': (filepath: string, content: string): unknown => {
        rmSync(filepath);
        return JSON.parse(content) as unknown;
      },
    };
    const loaded = await loadWithExtends(at, { loaders });
    expect(loaded.data).toEqual({ region: 'eu' });
    expect(loaded.lines).toBeUndefined();
  });
});

describe('the package.json field as a layer, with its lines (R3)', () => {
  // A top-level `region` above the field and a sibling object's `region` below it, so a scan that
  // read the wrong level, or the right level of the wrong object, cites a line that is not the field's.
  const manifest = '{\n  "name": "x",\n  "region": "top-level, not the field",\n  "app": {\n    "region": "eu",\n    "nested": { "retries": 1 },\n    "retries": 3\n  },\n  "publishConfig": { "region": "not the field either" }\n}\n';

  it('is the field named after the program, each key cited at the line inside the field that sets it', () => {
    const at = write('pkg-lines/package.json', manifest);
    expect(packageLayer(at, 'app')).toStrictEqual({ path: at, data: { region: 'eu', nested: { retries: 1 }, retries: 3 }, lines: { region: 5, nested: 6, retries: 7 } });
  });

  it('takes a manifest already parsed, reading the file only for the lines', () => {
    const at = write('pkg-parsed/package.json', manifest);
    expect(packageLayer(at, 'app', { app: { region: 'given' } })).toStrictEqual({ path: at, data: { region: 'given' }, lines: { region: 5 } });
    const gone = join(dir, 'pkg-gone/package.json');
    expect(packageLayer(gone, 'app', { app: { region: 'given' } })).toStrictEqual({ path: gone, data: { region: 'given' } });
  });

  it('is no layer for a missing file, a file that is not JSON, or a field that is absent or holds no options', () => {
    expect(packageLayer(join(dir, 'pkg-missing/package.json'), 'app')).toBeUndefined();
    expect(packageLayer(write('pkg-broken/package.json', '{ "app": '), 'app')).toBeUndefined();
    const at = write('pkg-fields/package.json', { name: 'x', str: 'a', list: ['a'], none: null });
    for (const name of ['app', 'str', 'list', 'none']) expect(packageLayer(at, name)).toBeUndefined();
    expect(packageLayer(write('pkg-array/package.json', '[{ "app": {} }]'), 'app')).toBeUndefined();
  });

  it('has no lines when none of the field’s keys is written plainly, rather than an empty table', () => {
    const at = write('pkg-escaped/package.json', '{ "app": { "\\u0061": 1 } }');
    expect(packageLayer(at, 'app')).toStrictEqual({ path: at, data: { a: 1 } });
  });
});
