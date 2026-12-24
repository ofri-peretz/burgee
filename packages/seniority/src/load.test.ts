/** R6 — the builtin loaders, everything else injected, and a named extension is never a silent miss. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scratchDirs } from './__fixtures__/scratch-dir.js';
import { defaultLoaders, loaderFor, LoaderError, loadPath, NOT_BUNDLED, tsRefusal } from './load.js';
import { ConfigError } from './precedence.js';

const scratch = scratchDirs();

const dir = scratch('seniority-load-');
const write = (rel: string, body: string): string => {
  const at = join(dir, rel);
  mkdirSync(join(at, '..'), { recursive: true });
  writeFileSync(at, body);
  return at;
};

describe('the builtin loaders (R6)', () => {
  it('are exactly the formats Node can read with no parser: JSON, JavaScript and TypeScript', () => {
    expect(Object.keys(defaultLoaders)).toEqual(['.json', '.js', '.mjs', '.cjs', '.ts', '.mts']);
  });

  it('reads TypeScript, types and all', async () => {
    await expect(loadPath(write('t.ts', 'const region: string = "ts";\nexport default { region };'))).resolves.toEqual({ region: 'ts' });
    await expect(loadPath(write('m.mts', 'export default { region: "mts" as const };'))).resolves.toEqual({ region: 'mts' });
  });

  it('says which Node reads TypeScript when this one cannot, and passes any other failure on', () => {
    const unknown = Object.assign(new Error('Unknown file extension ".ts"'), { code: 'ERR_UNKNOWN_FILE_EXTENSION' });
    const refused = caught(() => { throw tsRefusal('/w/app.config.ts', unknown); }, ConfigError);
    expect(refused.message).toBe('/w/app.config.ts is TypeScript, which this Node cannot read');
    expect(refused.hint).toBe('use Node 22.18 or later, or rename it to .mjs');
    const other = new Error('boom');
    expect(tsRefusal('/w/app.config.ts', other)).toBe(other);
    // A file may throw anything, null included.
    expect(tsRefusal('/w/app.config.ts', null)).toBeNull();
  });

  it('fails with the reason when a TypeScript file throws', async () => {
    await expect(loadPath(write('broken.ts', 'throw new Error("no region set");'))).rejects.toThrow(/no region set/u);
  });

  it('reads JSON', async () => {
    await expect(loadPath(write('a.json', '{"region":"eu"}'))).resolves.toEqual({ region: 'eu' });
  });

  it('reads an ES module and awaits a function default, so a config may compute itself', async () => {
    await expect(loadPath(write('b.mjs', 'export default () => ({ region: "computed" });'))).resolves.toEqual({ region: 'computed' });
  });

  it('is frozen, so a caller cannot mutate the defaults out from under another caller', () => {
    expect(Object.isFrozen(defaultLoaders)).toBe(true);
  });
});

describe('an extension with no loader is USAGE, not a silent miss (R6)', () => {
  it('names the extension and the option that would supply one', () => {
    const error = caught(() => loaderFor('/tmp/app.config.toml'));
    expect(error.extension).toBe('.toml');
    expect(error.message).toBe('no loader for ".toml"');
    expect(error.hint).toBe('pass loaders: { ".toml": (filepath, content) => … } — seniority bundles no format parser');
  });

  it('is USAGE and not CONFIG, because the caller wired it wrong — the file may be perfect', () => {
    // The distinction is the exit code a program reports: CONFIG (3) says "your config file
    // is wrong", which would send the user to a file that is fine. USAGE (2) says the
    // program did not declare the loader it needs.
    expect(caught(() => loaderFor('/tmp/app.config.toml')).exitCode).toBe(2);
  });

  it('names the four formats deliberately not bundled, each of which is a caller-supplied loader', () => {
    expect([...NOT_BUNDLED]).toEqual(['.yaml', '.yml', '.json5', '.toml', '.ini']);
    for (const extension of NOT_BUNDLED) expect(defaultLoaders).not.toHaveProperty(extension);
  });

  it('a file with no extension at all is the same answer, named as such', () => {
    const error = caught(() => loaderFor('/tmp/.apprc'));
    expect(error.message).toBe('no loader for a file with no extension: /tmp/.apprc');
    expect(error.name).toBe('LoaderError');
    expect(error.extension).toBe('');
    expect(error.hint).toBe('pass loaders: { "": (filepath, content) => … } — seniority reads no format by guessing at its content');
  });
});

describe('injected loaders (R6, constraint 3)', () => {
  it('accepts one for an extension seniority does not bundle', async () => {
    const at = write('c.ini', 'region = eu');
    await expect(loadPath(at, { loaders: { '.ini': ini } })).resolves.toEqual({ region: 'eu' });
  });

  it('hands a loader the file as text', async () => {
    const at = write('t.cfg', 'region = eu');
    await expect(loadPath(at, { loaders: { '.cfg': (_path, content) => ({ content }) } })).resolves.toEqual({ content: 'region = eu' });
  });

  it('lets a caller override a builtin, because a program that wants JSON5 for `.json` may have it', async () => {
    const at = write('d.json', 'anything at all');
    await expect(loadPath(at, { loaders: { '.json': () => ({ region: 'overridden' }) } })).resolves.toEqual({ region: 'overridden' });
  });

  it('reports a file that does not parse with the path and the parser’s own words, as CONFIG', async () => {
    await expect(loadPath(write('e.json', '{not json'))).rejects.toThrow(/e\.json is not valid JSON/u);
    let parserWords = '';
    try {
      JSON.parse('{not json');
    } catch (error) {
      parserWords = (error as Error).message;
    }
    await expect(loadPath(write('e2.json', '{not json'))).rejects.toMatchObject({ hint: parserWords });
  });

  it('refuses a loader that hands back something other than an object, whichever loader it was', async () => {
    const at = write('f.cfg', 'x');
    const refusals = [[1], null, 'text', 42].map(async (value) => await expect(loadPath(at, { loaders: { '.cfg': () => value } })).rejects.toThrow(/f\.cfg must contain an object/u));
    await Promise.all(refusals);
    await expect(loadPath(write('g.json', '[1, 2]'))).rejects.toThrow(/g\.json must contain an object/u);
  });
});

/** A four-line INI reader, standing in for the parser a caller would inject. */
function ini(_filepath: string, content: string): unknown {
  return Object.fromEntries([content.split(' = ') as [string, string]]);
}

function caught(fn: () => unknown): LoaderError;
function caught<E extends Error>(fn: () => unknown, kind: new (...args: never[]) => E): E;
function caught(fn: () => unknown, kind: new (...args: never[]) => Error = LoaderError): Error {
  try {
    fn();
  } catch (error) {
    if (error instanceof kind) return error;
  }
  throw new Error(`expected a ${kind.name}`);
}
