/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * The `resolvers` plugin host — PLAN step 1.5, `plugin-contract` R5a, R6, R7, R8.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { contributions, CONTRACT, directories, PluginError, register, registered, reset, substitute, validate } from './plugin.js';
import { type Runtime } from './runtime.js';

const linux = (env: Record<string, string | undefined> = {}): Runtime => ({ platform: 'linux', env, cwd: '/w' });

beforeEach(() => reset());

describe('a plugin is one plain object, shared by the family', () => {
  it('accepts a plugin that contributes nothing bellpull understands', () => {
    // The R1 property: a flagstaff plugin registers here and contributes nothing, and that
    // is not an error. Without it the family's "one object" claim is false.
    expect(() => register({ name: 'acme', spinners: { dots: { frames: ['.'], interval: 80, static: '.' } } })).not.toThrow();
    expect(registered()).toHaveLength(1);
    expect(contributions()).toEqual([]);
  });

  it('refuses a plugin that is not an object', () => {
    expect(() => register(() => undefined)).toThrow(PluginError);
    expect(() => register([])).toThrow(PluginError);
  });

  it('refuses a plugin with no name, because a shadowed resolver has to be reportable', () => {
    try {
      register({ resolvers: {} });
      expect.unreachable();
    } catch (error) {
      expect((error as PluginError).code).toBe('E_PLUGIN_SCHEMA');
      expect((error as PluginError).fix).toContain('name');
    }
  });

  it('refuses a newer contract than it knows, naming the package to upgrade (R6)', () => {
    try {
      register({ name: 'acme', contract: CONTRACT + 1 });
      expect.unreachable();
    } catch (error) {
      expect((error as PluginError).code).toBe('E_PLUGIN_CONTRACT');
      expect((error as PluginError).fix).toContain('bellpull');
    }
  });

  // schema.json gives `contract` a minimum of 1. Until 2026-09-30 this host accepted 0 and
  // any negative number; the same case is in every host, and plugin-contract-lock runs it.
  it.each([0, -1])('refuses contract %s, below the first contract there is (R6)', (contract) => {
    expect(() => { register({ name: 'acme', contract }); }).toThrow(expect.objectContaining({ code: 'E_PLUGIN_CONTRACT' }));
  });

  it('declares the same contract number as the rest of the family', () => {
    expect(CONTRACT).toBe(1);
  });
});

describe('a resolver is data, with no function anywhere in it (R7)', () => {
  it('registers a version manager’s shims as a search order', () => {
    register({
      name: 'asdf',
      resolvers: { asdf: { rank: -10, paths: ['{ASDF_DATA_DIR}/shims'], when: { envAny: ['ASDF_DATA_DIR'] } } },
    });
    expect(directories(linux({ ASDF_DATA_DIR: '/home/me/.asdf' }))).toEqual([{ dir: '/home/me/.asdf/shims', resolver: 'asdf', rank: -10 }]);
  });

  it('survives JSON, which is what "data" has to mean to be worth claiming', () => {
    const plugin = { name: 'asdf', contract: 1, resolvers: { asdf: { rank: -10, paths: ['/opt/shims'] } } };
    expect(() => validate(JSON.parse(JSON.stringify(plugin)))).not.toThrow();
  });

  it('projects the search order without resolving anything', () => {
    register({ name: 'a', resolvers: { late: { rank: 5, paths: ['/late'] } } });
    register({ name: 'b', resolvers: { early: { rank: -5, paths: ['/early'] } } });
    // rank, not registration order: a version manager registered second must still be able
    // to sit in front of PATH.
    expect(contributions().map((c) => c.name)).toEqual(['early', 'late']);
  });

  it('later wins on the same name, and says who it shadowed', () => {
    register({ name: 'a', resolvers: { shims: { rank: -1, paths: ['/a'] } } });
    register({ name: 'b', resolvers: { shims: { rank: -1, paths: ['/b'] } } });
    expect(contributions()).toEqual([{ name: 'shims', from: 'b', resolver: { rank: -1, paths: ['/b'] }, shadowed: ['a'] }]);
  });
});

describe('`when` decides whether a resolver applies', () => {
  beforeEach(() => {
    register({
      name: 'windows-only',
      resolvers: { choco: { rank: -1, paths: ['C:\\ProgramData\\chocolatey\\bin'], when: { platform: ['win32'] } } },
    });
  });

  it('drops a resolver whose platform is not this one', () => {
    expect(directories(linux())).toEqual([]);
  });

  it('keeps it where it belongs', () => {
    expect(directories({ platform: 'win32', env: {}, cwd: 'C:\\w' })).toHaveLength(1);
  });

  it('drops a resolver whose environment variable is not set', () => {
    reset();
    register({ name: 'nvm', resolvers: { nvm: { rank: -1, paths: ['{NVM_BIN}'], when: { envAny: ['NVM_BIN'] } } } });
    expect(directories(linux())).toEqual([]);
    expect(directories(linux({ NVM_BIN: '/nvm/bin' }))).toHaveLength(1);
  });
});

/**
 * The security half. A resolver decides what `run('node')` means, so the two refusals in
 * `plugin.ts`'s header are asserted here with the attack each one stops.
 */
describe('a resolver may only contribute absolute directories', () => {
  it('refuses a relative path at register(), where the author can see it', () => {
    try {
      register({ name: 'bad', resolvers: { local: { rank: -1, paths: ['node_modules/.bin'] } } });
      expect.unreachable();
    } catch (error) {
      expect((error as PluginError).code).toBe('E_PLUGIN_SCHEMA');
      // The message has to explain the attack, not just name the rule.
      expect((error as PluginError).fix).toContain('write');
    }
  });

  it('refuses `./` and `../`, which are the same attack spelled out', () => {
    expect(() => register({ name: 'bad', resolvers: { r: { rank: 0, paths: ['./bin'] } } })).toThrow(PluginError);
    expect(() => register({ name: 'bad', resolvers: { r: { rank: 0, paths: ['../../bin'] } } })).toThrow(PluginError);
  });

  it('drops a {VAR} that expands to something relative, which register() could not have known', () => {
    register({ name: 'tpl', resolvers: { r: { rank: 0, paths: ['{BASE}/bin'] } } });
    expect(substitute('{BASE}/bin', linux({ BASE: 'relative' }))).toBeUndefined();
    expect(directories(linux({ BASE: 'relative' }))).toEqual([]);
    expect(directories(linux({ BASE: '/opt' }))).toEqual([{ dir: '/opt/bin', resolver: 'r', rank: 0 }]);
  });

  it('drops a {VAR} carrying a PATH separator rather than splitting one entry into two', () => {
    // `BASE=/opt:/tmp/evil` would otherwise contribute `/tmp/evil/bin` as well.
    expect(substitute('{BASE}/bin', linux({ BASE: '/opt:/tmp/evil' }))).toBeUndefined();
  });

  it('drops an unset {VAR} instead of expanding it to nothing', () => {
    // Without this, `{NVM_BIN}/x` with NVM_BIN unset becomes `/x` — a directory at the
    // filesystem root, searched ahead of PATH.
    expect(substitute('{NVM_BIN}/x', linux())).toBeUndefined();
  });

  it('refuses a resolver with no paths, since a search order with nothing in it finds nothing', () => {
    expect(() => register({ name: 'bad', resolvers: { r: { rank: 0, paths: [] } } })).toThrow(PluginError);
  });

  it('refuses a resolver with no rank, because the rank is where it sits relative to PATH', () => {
    expect(() => register({ name: 'bad', resolvers: { r: { paths: ['/opt/bin'] } } })).toThrow(PluginError);
  });

  it('refuses a malformed `when` rather than applying always', () => {
    expect(() => register({ name: 'bad', resolvers: { r: { rank: 0, paths: ['/o'], when: { platform: 'win32' } } } })).toThrow(PluginError);
  });
});

/**
 * Every other shape `validate` refuses, each with the message that names it — a refusal that
 * read the same for all of them would send the author looking in the wrong place.
 */
/** The message `register` refuses `plugin` with, which must be a schema refusal. */
function refusal(plugin: unknown): string {
  try {
    register(plugin);
  } catch (error) {
    expect((error as PluginError).code).toBe('E_PLUGIN_SCHEMA');
    return (error as PluginError).message;
  }
  return expect.unreachable();
}

describe('the rest of the shape, refused at the door', () => {

  it('a resolver with an empty name, which nothing could report it under', () => {
    expect(refusal({ name: 'a', resolvers: { '': { rank: 0, paths: ['/o'] } } })).toBe('plugin "a": a resolver’s name is empty');
  });

  it('a resolver that is not an object', () => {
    expect(refusal({ name: 'a', resolvers: { r: '/opt/bin' } })).toBe('plugin "a": resolver "r" is not an object');
    expect(refusal({ name: 'a', resolvers: { r: ['/opt/bin'] } })).toBe('plugin "a": resolver "r" is not an object');
  });

  it('a path that is not a string, or is an empty one', () => {
    expect(refusal({ name: 'a', resolvers: { r: { rank: 0, paths: [42] } } })).toBe('plugin "a": resolver "r" has a path that is not a string');
    expect(refusal({ name: 'a', resolvers: { r: { rank: 0, paths: ['/o', ''] } } })).toBe('plugin "a": resolver "r" has a path that is not a string');
  });

  it('a `when` that is not an object at all', () => {
    expect(refusal({ name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], when: 'win32' } } })).toBe('plugin "a": resolver "r" has a `when` that is not an object');
  });

  it('a `when` with a key that is not a condition, which would otherwise apply everywhere', () => {
    expect(refusal({ name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], when: { platform: ['linux'], arch: ['x64'] } } } })).toBe('plugin "a": resolver "r": `when.arch` is not a condition bellpull reads');
  });

  it('accepts every absolute spelling a template can start with', () => {
    expect(() => register({ name: 'ok', resolvers: { r: { rank: 0, paths: ['/opt/bin', '{HOME}/bin', 'C:\\tools', 'd:/tools', '\\\\server\\share'] } } })).not.toThrow();
  });
});

/**
 * A rooted path with no drive — `\tools` — is absolute on Windows, where it means the current
 * drive's root, and relative everywhere else, where the backslash is an ordinary character.
 */
const windows = (env: Record<string, string | undefined>): Runtime => ({ platform: 'win32', env, cwd: 'C:\\w' });

describe('substitute, per platform', () => {

  it('keeps a drive-rooted expansion on Windows', () => {
    expect(substitute('{TOOLS}\\bin', windows({ TOOLS: '\\tools' }))).toBe('\\tools\\bin');
  });

  it('drops the same expansion off Windows', () => {
    expect(substitute('{TOOLS}\\bin', linux({ TOOLS: '\\tools' }))).toBeUndefined();
  });

  it('drops a relative expansion on Windows too', () => {
    expect(substitute('{TOOLS}\\bin', windows({ TOOLS: 'tools' }))).toBeUndefined();
  });

  it('keeps a drive letter on Windows, and a UNC share anywhere', () => {
    expect(substitute('{TOOLS}\\bin', windows({ TOOLS: 'C:\\tools' }))).toBe('C:\\tools\\bin');
    expect(substitute('{TOOLS}\\bin', linux({ TOOLS: '\\\\server\\share' }))).toBe('\\\\server\\share\\bin');
  });

  it('drops a variable that is set but empty', () => {
    expect(substitute('{HOME}/bin', linux({ HOME: '' }))).toBeUndefined();
  });

  it('splits on `;` on Windows, so a `:` in a drive letter is not a separator there', () => {
    expect(substitute('{TOOLS}', windows({ TOOLS: 'C:\\a;D:\\b' }))).toBeUndefined();
    expect(substitute('{TOOLS}', windows({ TOOLS: 'C:\\a' }))).toBe('C:\\a');
  });
});

/**
 * Every refusal, word for word. The message names the author's own text and the fix says what
 * to write instead; a refusal that lost either would still throw, so each is pinned whole.
 */
const relativeFix =
  'use an absolute path, or start it with a `{VAR}` that holds one — a relative entry means a different directory every time the program is run from somewhere else, including one somebody else can write to';
const refusals: readonly (readonly [string, unknown, string, string, string])[] = [
  ['not an object', null, 'E_PLUGIN_SCHEMA', 'a plugin is a plain object', 'export an object, not a function or an array'],
  ['an empty name', { name: '' }, 'E_PLUGIN_SCHEMA', 'a plugin needs a name', 'add `name: "…"` — it is how a shadowed resolver is reported'],
  ['a newer contract', { name: 'a', contract: 2 }, 'E_PLUGIN_CONTRACT', 'plugin "a" declares contract 2; this bellpull knows 1', 'upgrade bellpull, or lower the plugin’s contract'],
  [
    'resolvers that are not an object',
    { name: 'a', resolvers: 1 },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolvers must be an object',
    'map a resolver name to `{ rank, paths, extensions?, when? }` — compare it against `bellpull/schema.json`',
  ],
  [
    'a resolver with an empty name',
    { name: 'a', resolvers: { '': { rank: 0, paths: ['/o'] } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": a resolver’s name is empty',
    'name it — the name is what a `plugin check` prints and what shadowing is reported by',
  ],
  ['a resolver that is not an object', { name: 'a', resolvers: { r: 1 } }, 'E_PLUGIN_SCHEMA', 'plugin "a": resolver "r" is not an object', 'a resolver is `{ rank, paths, extensions?, when? }`'],
  [
    'a resolver with no rank',
    { name: 'a', resolvers: { r: { paths: ['/o'] } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r" has no rank',
    'add `rank: -10` to search before PATH, or a positive rank to search after it',
  ],
  [
    'a resolver with no paths',
    { name: 'a', resolvers: { r: { rank: 0, paths: [] } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r" contributes no paths',
    'add `paths: ["/opt/tool/bin"]` — a resolver is a search order, and an empty one cannot find anything',
  ],
  [
    'a path that is not a string',
    { name: 'a', resolvers: { r: { rank: 0, paths: [42] } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r" has a path that is not a string',
    'each path is a string; `{VAR}` is substituted from the environment',
  ],
  [
    'extensions that are not an array',
    { name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], extensions: '.exe' } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r": `extensions` must be an array of strings',
    'list them: `extensions: [".cmd", ".exe"]`, or leave it out to use PATHEXT',
  ],
  [
    'an extension that is not a string',
    { name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], extensions: ['.cmd', 1] } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r": `extensions` must be an array of strings',
    'list them: `extensions: [".cmd", ".exe"]`, or leave it out to use PATHEXT',
  ],
  ['a relative path', { name: 'a', resolvers: { r: { rank: 0, paths: ['bin'] } } }, 'E_PLUGIN_SCHEMA', 'plugin "a": resolver "r": "bin" is not an absolute path', relativeFix],
  // A drive letter only counts at the start: `tools/C:/bin` is relative, whatever follows.
  ['a drive letter that is not at the start', { name: 'a', resolvers: { r: { rank: 0, paths: ['tools/C:/bin'] } } }, 'E_PLUGIN_SCHEMA', 'plugin "a": resolver "r": "tools/C:/bin" is not an absolute path', relativeFix],
  [
    'a `when` that is not an object',
    { name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], when: 'win32' } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r" has a `when` that is not an object',
    'a `when` is `{ platform?, envAny? }`, or leave it out and the resolver always applies',
  ],
  [
    'a `when` with a key that is not a condition',
    { name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], when: { env: ['X'] } } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r": `when.env` is not a condition bellpull reads',
    'the keys a `when` allows are `platform` and `envAny`; rename it to one of them, or remove it',
  ],
  [
    'a `when.platform` that is a string',
    { name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], when: { platform: 'win32' } } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r": `when.platform` must be an array of strings',
    'list them: `platform: ["…"]`',
  ],
  [
    'a `when.platform` with one entry that is not a string',
    { name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], when: { platform: ['linux', 7] } } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r": `when.platform` must be an array of strings',
    'list them: `platform: ["…"]`',
  ],
  [
    'a `when.envAny` that is a string',
    { name: 'a', resolvers: { r: { rank: 0, paths: ['/o'], when: { envAny: 'NVM_BIN' } } } },
    'E_PLUGIN_SCHEMA',
    'plugin "a": resolver "r": `when.envAny` must be an array of strings',
    'list them: `envAny: ["…"]`',
  ],
];

describe('every refusal, word for word', () => {
  it.each(refusals)('%s', (...[, plugin, code, message, fix]) => {
    let caught: unknown;
    try {
      register(plugin);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PluginError);
    const refused = caught as PluginError;
    expect({ name: refused.name, code: refused.code, message: refused.message, fix: refused.fix }).toEqual({ name: 'PluginError', code, message, fix });
    expect(registered()).toEqual([]);
  });
});

describe('`envAny` decides on its own, with no `{VAR}` in the path to drop the entry for it', () => {
  beforeEach(() => {
    register({ name: 'nvm', resolvers: { nvm: { rank: -1, paths: ['/opt/nvm/bin'], when: { envAny: ['NVM_DIR', 'NVM_BIN'] } } } });
  });

  it('drops the resolver when none of the variables is set', () => {
    expect(directories(linux())).toEqual([]);
  });

  it('keeps it when any one of them is set, not only when all are', () => {
    expect(directories(linux({ NVM_BIN: '/x' }))).toEqual([{ dir: '/opt/nvm/bin', resolver: 'nvm', rank: -1 }]);
  });
});

describe('substitute, with a drive letter that is not at the start', () => {
  it('drops an expansion whose drive letter sits mid-value, because the value is still relative', () => {
    expect(substitute('{TOOLS}\\bin', windows({ TOOLS: 'tools\\C:\\x' }))).toBeUndefined();
  });
});

describe('a fresh import', () => {
  it('starts with nothing registered', async () => {
    vi.resetModules();
    const fresh = await import('./plugin.js');
    expect(fresh.registered()).toEqual([]);
    expect(fresh.contributions()).toEqual([]);
  });
});

describe('the error vocabulary is the family’s (R8)', () => {
  it('carries a code and a fix on every refusal', () => {
    const refusals: unknown[] = [null, { name: '' }, { name: 'a', resolvers: 1 }, { name: 'a', resolvers: { r: { rank: 0, paths: ['x'] } } }];
    for (const plugin of refusals) {
      try {
        register(plugin);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(PluginError);
        expect((error as PluginError).code).toMatch(/^E_/);
        expect((error as PluginError).fix.length).toBeGreaterThan(0);
      }
    }
  });
});
