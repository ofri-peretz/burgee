import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { discard } from './__fixtures__/scratch-dir.js';
import { disables, loadOptions, type Options } from './config.js';

const cores = vi.hoisted(() => ({ n: 4 }));
vi.mock('node:os', async (original) => ({ ...(await original<typeof import('node:os')>()), availableParallelism: () => cores.n }));

// These cases are the host's defaults; a run inside oxmutate's own container (its pre-push gate) sets this.
delete process.env['OXMUTATE_CONTAINER'];

const base = mkdtempSync(path.join(tmpdir(), 'oxmutate-config-'));
// A developer's own ~/.config/oxmutate/config.json must not reach these cases either.
process.env['XDG_CONFIG_HOME'] = base;
afterAll(() => discard(base));
let n = 0;
/** A fresh project directory holding the given files. */
const project = (files: Record<string, unknown> = {}): string => {
  const root = path.join(base, String(n++));
  mkdirSync(root, { recursive: true });
  for (const [name, body] of Object.entries(files)) writeFileSync(path.join(root, name), typeof body === 'string' ? body : JSON.stringify(body));
  return root;
};

/** `workerMemoryLimit` as a config with these `resources` reads it. */
const limit = async (resources?: unknown): Promise<unknown> => (await loadOptions(project({ 'oxmutate.config.json': resources === undefined ? {} : { resources } }))).workerMemoryLimit;

const defaults = (root: string): Options => ({
  root,
  mutate: ['src/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}', '!src/**/*.{test,spec}.*', '!src/**/*.d.ts'],
  vitestConfig: undefined,
  concurrency: 3,
  timeoutMS: 500,
  timeoutFactor: 1.5,
  thresholds: { high: 80, low: 60, break: null },
  excludedMutations: [],
  ignoreStatic: false,
  staticGroup: 1,
  staticReaders: 'on',
  workers: { warm: true, idleTimeoutMs: 30_000 },
  maxLoad: 1.5 * cores.n,
  lowPriority: true,
  strykerCompat: false,
  reporters: ['clear-text', 'json'],
  jsonReport: path.join(root, 'reports/mutation/mutation.json'),
  sarifReport: path.join(root, 'reports/mutation/mutation.sarif'),
  htmlReport: path.join(root, 'reports/mutation/mutation.html'),
  incremental: false,
  incrementalFile: path.join(root, 'reports/oxmutate-incremental.json'),
  flakyReruns: 2,
  unused: [],
  configFile: undefined,
  dryRunOnly: false,
  dryRunTimeoutMinutes: 5,
  buildCommand: undefined,
  testRunnerNodeArgs: [],
  allowEmpty: false,
  specOracles: [],
  ignore: [],
  typeCheck: false,
  tsconfigFile: 'tsconfig.json',
  typeChecker: undefined,
  commandRunner: undefined,
  warnUnused: true,
});

describe('options with no config file', () => {
  it('are the defaults', async () => {
    const root = project();
    expect(await loadOptions(root)).toEqual(defaults(root));
  });
  it('use every core but one, at least one and at most eight', async () => {
    const root = project();
    const at = async (c: number): Promise<number> => {
      cores.n = c;
      return (await loadOptions(root)).concurrency;
    };
    expect([await at(1), await at(2), await at(9), await at(10), await at(64)]).toEqual([1, 1, 8, 8, 8]);
    cores.n = 4;
  });
  it('use every core but one inside the container, with no cap of eight', async () => {
    const root = project();
    const at = async (c: number): Promise<number> => {
      cores.n = c;
      return (await loadOptions(root)).concurrency;
    };
    vi.stubEnv('OXMUTATE_CONTAINER', 'inside');
    try {
      expect([await at(1), await at(2), await at(9), await at(14), await at(64)]).toEqual([1, 1, 8, 13, 63]);
    } finally {
      vi.unstubAllEnvs();
      cores.n = 4;
    }
    expect(await at(14)).toBe(8);
    cores.n = 4;
  });
  it('take overrides over everything', async () => {
    const root = project({ 'oxmutate.config.json': { concurrency: 2 } });
    expect((await loadOptions(root, { concurrency: 7, since: 'main' })).concurrency).toBe(7);
    expect((await loadOptions(root, { since: 'main' })).since).toBe('main');
  });
});

const group = async (value: unknown): Promise<number> => (await loadOptions(project({ 'oxmutate.config.json': { static: { group: value } } }))).staticGroup;

describe('options from a config file', () => {
  it('read every key oxmutate uses', async () => {
    const config = {
      mutate: ['lib/**/*.js'],
      vitest: { configFile: 'vitest.unit.ts' },
      concurrency: 6,
      timeoutMS: 900,
      timeoutFactor: 2,
      thresholds: { high: 90, low: 70, break: 50 },
      mutator: { excludedMutations: ['Regex'] },
      ignoreStatic: true,
      strykerCompat: true,
      reporters: ['html'],
      jsonReporter: { fileName: 'out/m.json' },
      sarifReport: 'out/m.sarif',
      htmlReporter: { fileName: 'out/m.html' },
      incremental: true,
      incrementalFile: 'out/inc.json',
      flakyReruns: 0,
      dryRunOnly: true,
      dryRunTimeoutMinutes: 1,
      buildCommand: 'npm run build',
      testRunnerNodeArgs: ['--no-warnings'],
      allowEmpty: true,
      specOracles: [{ name: 'c', backend: 'itf', dir: 't', replay: [], files: [] }],
      ignore: [{ call: 'console.*', reason: 'log text is not behaviour' }],
      checkers: ['typescript'],
      tsconfigFile: 'tsconfig.build.json',
      typeChecker: 'npx tsgo',
      testRunner: 'command',
      commandRunner: { command: 'npm run unit' },
      warnings: true,
    };
    const root = project({ 'oxmutate.config.json': config });
    expect(await loadOptions(root)).toEqual({
      ...defaults(root),
      mutate: ['lib/**/*.js'],
      vitestConfig: path.join(root, 'vitest.unit.ts'),
      concurrency: 6,
      timeoutMS: 900,
      timeoutFactor: 2,
      thresholds: { high: 90, low: 70, break: 50 },
      excludedMutations: ['Regex'],
      ignoreStatic: true,
      strykerCompat: true,
      reporters: ['html'],
      jsonReport: path.join(root, 'out/m.json'),
      sarifReport: path.join(root, 'out/m.sarif'),
      htmlReport: path.join(root, 'out/m.html'),
      incremental: true,
      incrementalFile: path.join(root, 'out/inc.json'),
      flakyReruns: 0,
      configFile: path.join(root, 'oxmutate.config.json'),
      dryRunOnly: true,
      dryRunTimeoutMinutes: 1,
      buildCommand: 'npm run build',
      testRunnerNodeArgs: ['--no-warnings'],
      allowEmpty: true,
      specOracles: config.specOracles,
      ignore: config.ignore,
      typeCheck: true,
      tsconfigFile: 'tsconfig.build.json',
      typeChecker: 'npx tsgo',
      commandRunner: 'npm run unit',
    });
  });

  it("static.readers is 'report' or 'off' only when the config says exactly that; anything else is on", async () => {
    const values: unknown[] = ['report', 'off', 'Report', 'no', false, 0, undefined];
    const read = await Promise.all(values.map(async (readers) => (await loadOptions(project({ 'oxmutate.config.json': { static: { readers } } }))).staticReaders));
    expect(read).toEqual(['report', 'off', 'on', 'on', 'on', 'on', 'on']);
    expect((await loadOptions(project({ 'oxmutate.config.json': {} }))).staticReaders).toBe('on');
    expect((await loadOptions(project({ 'oxmutate.config.json': {} }), { staticReaders: 'report' })).staticReaders).toBe('report');
  });

  it("resources: maxLoad a positive number, else 1.5 x cores; priority low unless it says 'normal'", async () => {
    const values: unknown[] = [undefined, { maxLoad: 12 }, { maxLoad: 0 }, { maxLoad: 'high' }, { priority: 'normal' }, { priority: 'Normal' }, { maxLoad: 0.5 }];
    const read = await Promise.all(values.map(async (resources) => await loadOptions(project({ 'oxmutate.config.json': resources === undefined ? {} : { resources } })))).then((all) => all.map((o) => ({ maxLoad: o.maxLoad, lowPriority: o.lowPriority })));
    const load = 1.5 * cores.n;
    expect(read).toEqual([
      { maxLoad: load, lowPriority: true },
      { maxLoad: 12, lowPriority: true },
      { maxLoad: load, lowPriority: true },
      { maxLoad: load, lowPriority: true },
      { maxLoad: load, lowPriority: false },
      { maxLoad: load, lowPriority: true },
      { maxLoad: 0.5, lowPriority: true },
    ]);
  });

  it('resources: warm workers unless it says false, and an idle timeout of whole milliseconds, 30 s by default', async () => {
    const values: unknown[] = [undefined, {}, { warmWorkers: false }, { warmWorkers: 'no' }, { workerIdleTimeout: 0 }, { workerIdleTimeout: 1500.7 }, { workerIdleTimeout: -1 }, { workerIdleTimeout: 'soon' }, 'cold'];
    const read = await Promise.all(values.map(async (resources) => (await loadOptions(project({ 'oxmutate.config.json': resources === undefined ? {} : { resources } }))).workers));
    expect(read).toEqual([
      { warm: true, idleTimeoutMs: 30_000 },
      { warm: true, idleTimeoutMs: 30_000 },
      { warm: false, idleTimeoutMs: 30_000 },
      { warm: true, idleTimeoutMs: 30_000 },
      { warm: true, idleTimeoutMs: 0 },
      { warm: true, idleTimeoutMs: 1500 },
      { warm: true, idleTimeoutMs: 30_000 },
      { warm: true, idleTimeoutMs: 30_000 },
      { warm: true, idleTimeoutMs: 30_000 },
    ]);
    expect((await loadOptions(project({ 'oxmutate.config.json': { resources: { warmWorkers: false } } }))).unused).toEqual([]);
    // A Stryker config that carries it is read, not reported as an option oxmutate does not know.
    const fromStryker = await loadOptions(project({ 'stryker.config.json': { resources: { warmWorkers: false } } }));
    expect(fromStryker.unused).toEqual([]);
    expect(fromStryker.workers.warm).toBe(false);
    expect((await loadOptions(project({ 'oxmutate.config.json': { resources: null } }))).workers).toEqual({ warm: true, idleTimeoutMs: 30_000 });
  });

  it('resources.workerMemoryLimit: unset is auto (decided per run), else off, a share, or a size; anything else refuses with its fix', async () => {
    expect(await limit()).toBeUndefined();
    expect(await limit({ workerMemoryLimit: 'off' })).toBe('off');
    expect(await limit({ workerMemoryLimit: '30%' })).toEqual({ share: 0.3 });
    expect(await limit({ workerMemoryLimit: 1024 })).toEqual({ bytes: 1024 ** 3 });
    await expect(limit({ workerMemoryLimit: 'plenty' })).rejects.toThrow("resources.workerMemoryLimit is 'auto', 'off'");
    // From the command line, over the config.
    expect((await loadOptions(project({ 'oxmutate.config.json': { resources: { workerMemoryLimit: 'off' } } }), { workerMemoryLimit: 'auto' })).workerMemoryLimit).toBe('auto');
  });

  it('static.budgetMs is a whole number of milliseconds of at least one; anything else is no budget', async () => {
    const cases: [unknown, number | undefined][] = [[60_000, 60_000], [1, 1], [1.9, 1], [0, undefined], [0.9, undefined], [-5, undefined], ['soon', undefined]];
    const read = await Promise.all(cases.map(async ([value]) => (await loadOptions(project({ 'oxmutate.config.json': { static: { budgetMs: value } } }))).staticBudgetMs));
    expect(read).toEqual(cases.map(([, expected]) => expected));
    expect((await loadOptions(project({ 'oxmutate.config.json': { static: {} } }))).staticBudgetMs).toBeUndefined();
    expect((await loadOptions(project({ 'oxmutate.config.json': {} }))).staticBudgetMs).toBeUndefined();
    expect((await loadOptions(project({ 'oxmutate.config.json': { static: { budgetMs: 9 } } }), { staticBudgetMs: 3 })).staticBudgetMs).toBe(3);
  });

  it('static.group is a whole number of at least one; anything else arms each static mutant alone', async () => {
    expect(await group(25)).toBe(25);
    expect(await group(2)).toBe(2);
    expect(await group(2.9)).toBe(2);
    expect(await group(1)).toBe(1);
    expect(await group(0)).toBe(1);
    expect(await group(-4)).toBe(1);
    expect(await group('many')).toBe(1);
    expect((await loadOptions(project({ 'oxmutate.config.json': { static: {} } }))).staticGroup).toBe(1);
    // `static` is a key oxmutate reads: it is not listed with the ones it ignores.
    expect((await loadOptions(project({ 'oxmutate.config.json': { static: { group: 4 } } }))).unused).toEqual([]);
    expect((await loadOptions(project({ 'oxmutate.config.json': { static: { group: 8 } } }), { staticGroup: 3 })).staticGroup).toBe(3);
  });

  it('booleans are on only when literally true, and strings only when strings', async () => {
    const root = project({ 'oxmutate.config.json': { ignoreStatic: 'yes', strykerCompat: 1, incremental: 'true', dryRunOnly: 1, allowEmpty: 'y', buildCommand: ['npm'], typeChecker: 5, checkers: ['eslint'] } });
    expect(await loadOptions(root)).toEqual({ ...defaults(root), configFile: path.join(root, 'oxmutate.config.json') });
  });

  it('a partial thresholds block keeps the other defaults', async () => {
    const root = project({ 'oxmutate.config.json': { thresholds: { break: 0 } } });
    expect((await loadOptions(root)).thresholds).toEqual({ high: 80, low: 60, break: 0 });
  });

  it('the command runner defaults to npm test, and is off for any other runner', async () => {
    expect((await loadOptions(project({ 'oxmutate.config.json': { testRunner: 'command' } }))).commandRunner).toBe('npm test');
    expect((await loadOptions(project({ 'oxmutate.config.json': { testRunner: 'command', commandRunner: {} } }))).commandRunner).toBe('npm test');
    expect((await loadOptions(project({ 'oxmutate.config.json': { testRunner: 'vitest', commandRunner: { command: 'x' } } }))).commandRunner).toBeUndefined();
  });

  it('warnings: false, or unknownOptions: false, hides the unused-keys line', async () => {
    const shown = await Promise.all([false, { unknownOptions: false }, { unknownOptions: true }, {}, true].map(async (warnings) => (await loadOptions(project({ 'oxmutate.config.json': { warnings } }))).warnUnused));
    expect(shown).toEqual([false, false, true, true, true]);
  });

  it('oxmutate.config wins where both set a key; the Stryker file still counts', async () => {
    const root = project({ 'stryker.config.json': { concurrency: 2, timeoutMS: 800 }, 'oxmutate.config.json': { concurrency: 5 } });
    const o = await loadOptions(root);
    expect([o.concurrency, o.timeoutMS, o.configFile]).toEqual([5, 800, path.join(root, 'oxmutate.config.json')]);
  });

  it('with only a Stryker file, that file is the config', async () => {
    const root = project({ 'stryker.config.json': { timeoutMS: 800 } });
    expect((await loadOptions(root)).configFile).toBe(path.join(root, 'stryker.config.json'));
  });

  it('an explicit config file is read from the root instead of oxmutate.config.*', async () => {
    const root = project({ 'oxmutate.config.json': { concurrency: 5 }, 'other.json': { concurrency: 6 } });
    const o = await loadOptions(root, {}, 'other.json');
    expect([o.concurrency, o.configFile]).toEqual([6, path.join(root, 'other.json')]);
  });
});

describe('config file formats', () => {
  it('are found in the order .mjs, .js, .cjs, .json, .mts, .ts', async () => {
    const all = {
      'oxmutate.config.mjs': 'export default { timeoutMS: 1 };',
      'oxmutate.config.js': 'export default { timeoutMS: 2 };',
      'oxmutate.config.cjs': 'module.exports = { timeoutMS: 3 };',
      'oxmutate.config.json': { timeoutMS: 4 },
      'oxmutate.config.mts': 'export default { timeoutMS: 5 as number };',
      'oxmutate.config.ts': 'export default { timeoutMS: 6 as number };',
    };
    const names = Object.keys(all);
    // Project i holds the formats from i on, so the one found first is format i.
    const found = await Promise.all(names.map(async (_, i) => (await loadOptions(project(Object.fromEntries(names.slice(i).map((k) => [k, all[k as keyof typeof all]]))))).timeoutMS));
    expect(found).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('a JSON config is read from disk each time, never from the module cache', async () => {
    const root = project({ 'oxmutate.config.json': { timeoutMS: 1 } });
    expect((await loadOptions(root)).timeoutMS).toBe(1);
    writeFileSync(path.join(root, 'oxmutate.config.json'), JSON.stringify({ timeoutMS: 2 }));
    expect((await loadOptions(root)).timeoutMS).toBe(2);
  });
  it('a module may export a function, sync or async, or named keys', async () => {
    expect((await loadOptions(project({ 'oxmutate.config.mjs': 'export default () => ({ timeoutMS: 7 });' }))).timeoutMS).toBe(7);
    expect((await loadOptions(project({ 'oxmutate.config.mjs': 'export default async () => ({ timeoutMS: 8 });' }))).timeoutMS).toBe(8);
    expect((await loadOptions(project({ 'oxmutate.config.mjs': 'export const timeoutMS = 9;' }))).timeoutMS).toBe(9);
  });
});

describe('Stryker keys oxmutate does not use', () => {
  it('are each reported with the reason', async () => {
    const reasons = {
      inPlace: 'oxmutate never copies or rewrites the project; instrumented sources are served from memory',
      tempDirName: 'no sandbox directory exists',
      cleanTempDir: 'no sandbox directory exists',
      symlinkNodeModules: 'no sandbox directory exists',
      plugins: 'no runtime plugin loading; operators and ignorers are data',
      appendPlugins: 'no runtime plugin loading',
      packageManager: 'oxmutate never installs anything',
      coverageAnalysis: 'always perTest',
      maxTestRunnerReuse: 'contexts are recovered or replaced on pollution, and workers on runaways, automatically',
      dashboard: 'the Stryker Dashboard reporter is M4 work',
      clearTextReporter: 'the summary is always printed',
      eventReporter: 'not implemented',
      logLevel: 'not implemented',
      fileLogLevel: 'not implemented',
      allowConsoleColors: 'colour follows the terminal (roundel policy)',
      disableTypeChecks: 'always on: instrumented files carry // @ts-nocheck, and the checker reads the original sources',
      ignorers: 'ignorer plugins are code; oxmutate takes the same rules as data in `ignore` (see the README)',
      disableBail: 'oxmutate always stops at the first killing test',
      testFiles: 'test files come from the Vitest config',
      ignorePatterns: 'oxmutate never copies the project, so there is nothing to ignore',
      force: 'use --no-incremental',
      checkerNodeArgs: 'not implemented',
      somethingNew: 'not a Stryker 10.0.0 option oxmutate knows',
    };
    const root = project({ 'stryker.config.json': Object.fromEntries(Object.keys(reasons).map((k) => [k, true])) });
    expect((await loadOptions(root)).unused).toEqual(Object.entries(reasons).map(([key, why]) => ({ key, why })));
  });
  it('the keys it reads are not reported, and neither is anything in oxmutate.config', async () => {
    const used = ['mutate', 'vitest', 'concurrency', 'timeoutMS', 'timeoutFactor', 'thresholds', 'ignoreStatic', 'static', 'reporters', 'jsonReporter', 'htmlReporter', 'incremental', 'incrementalFile', '$schema', 'mutator', 'dryRunOnly', 'dryRunTimeoutMinutes', 'buildCommand', 'testRunnerNodeArgs', 'allowEmpty', 'warnings', 'testRunner', 'commandRunner', 'checkers', 'tsconfigFile'];
    const root = project({ 'stryker.config.json': Object.fromEntries(used.map((k) => [k, null])), 'oxmutate.config.json': { inPlace: true } });
    expect((await loadOptions(root)).unused).toEqual([]);
  });
});

describe('the container key', () => {
  // The machine default reaches no case unless the case sets it.
  const saved = { OXMUTATE_CONTAINER: process.env['OXMUTATE_CONTAINER'], XDG_CONFIG_HOME: process.env['XDG_CONFIG_HOME'] };
  beforeEach(() => {
    delete process.env['OXMUTATE_CONTAINER'];
    process.env['XDG_CONFIG_HOME'] = project();
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('takes the machine default when the project sets none, and the project’s own, false included, over it', async () => {
    process.env['OXMUTATE_CONTAINER'] = '1';
    expect((await loadOptions(project({ 'oxmutate.config.json': {} }))).container?.engine).toBe('docker');
    expect((await loadOptions(project({ 'oxmutate.config.json': { container: false } }))).container).toBeUndefined();
    expect((await loadOptions(project({ 'oxmutate.config.json': { container: 'node:24-alpine' } }))).container?.image).toBe('node:24-alpine');
  });

  it('is read from oxmutate.config, and is off without it', async () => {
    expect((await loadOptions(project({ 'oxmutate.config.json': { container: 'node:24-alpine' } }))).container?.image).toBe('node:24-alpine');
    expect((await loadOptions(project({ 'oxmutate.config.json': {} }))).container).toBeUndefined();
  });
});

describe('disable comments, Stryker syntax', () => {
  it('apply to the next line, for the named mutators, with the reason kept', () => {
    const src = 'a\n// Stryker disable next-line EqualityOperator,ConditionalExpression: boundary is checked by the caller\nif (x < 1) {}\n';
    expect(disables(src, 'f.ts')).toEqual({ disables: [{ line: 3, mutators: ['EqualityOperator', 'ConditionalExpression'], reason: 'boundary is checked by the caller' }], errors: [] });
  });
  it('tolerate spacing, any case, and trim the list and the reason', () => {
    const src = 'x();\n  //   stryker   DISABLE   next-line  Regex , StringLiteral ,  :   the reason here   \n';
    expect(disables(src, 'f.ts').disables).toEqual([{ line: 3, mutators: ['Regex', 'StringLiteral'], reason: 'the reason here' }]);
  });
  it('the reason may follow the colon with no space', () => {
    expect(disables('// Stryker disable next-line Regex:the anchor is implied by split\nx();\n', 'f.ts').disables).toEqual([{ line: 2, mutators: ['Regex'], reason: 'the anchor is implied by split' }]);
  });
  it('all, in any case, disables every mutator', () => {
    expect(disables('// Stryker disable next-line ALL: a generated table of values\nx();\n', 'f.ts').disables).toEqual([{ line: 2, mutators: 'all', reason: 'a generated table of values' }]);
    expect(disables('// Stryker disable next-line   all  : a generated table of values\n', 'f.ts').disables[0]?.mutators).toBe('all');
  });
  it('a directive without a reason is an error naming the line, as burgee already requires', () => {
    // Split, so the repository's reason lock does not read this fixture as a real directive.
    const d = 'disable';
    const lines = ['x();', `// Stryker ${d} next-line all`, `// oxmutate ${d} next-line Regex  `, `//Stryker ${d} next-line all`, `//   Stryker   ${d}   next-line   Regex, StringLiteral`];
    const { disables: found, errors } = disables(lines.join('\n'), 'f.ts');
    expect(found).toEqual([]);
    expect(errors).toEqual([2, 3, 4, 5].map((n) => `f.ts:${String(n)}: disable comment without a reason. fix: add ": <why this mutant cannot be killed>"`));
  });
  it('oxmutate spells the same directive', () => {
    expect(disables('// oxmutate disable next-line all: generated code\nx();\n', 'f.ts').disables).toEqual([{ line: 2, mutators: 'all', reason: 'generated code' }]);
  });
  it('other comments are not directives', () => {
    // The block comment is split, so the repository's lock does not refuse this fixture as a real one.
    expect(disables(`// Stryker restore all\n// disable next-line all: x\n/* Stryker ${'disable'} next-line all: x */\n`, 'f.ts')).toEqual({ disables: [], errors: [] });
    // Prose that mentions the directive is neither a directive nor an error.
    expect(disables(`// Stryker ${'disable'} next-line comments need a reason, see the README.\n`, 'f.ts')).toEqual({ disables: [], errors: [] });
  });
});

describe('options from a Vite (Vite+) config', () => {
  const fixture = fileURLToPath(new URL('../test/fixtures/vite-config', import.meta.url));

  it('reads the mutate block of vite.config.ts, with include as the file list', async () => {
    const o = await loadOptions(fixture);
    expect([o.mutate, o.concurrency, o.flakyReruns, o.thresholds.break, o.reporters, o.configFile]).toEqual([['src/registry.ts'], 1, 0, 50, ['json'], path.join(fixture, 'vite.config.ts')]);
  });

  it('gives way to an oxmutate.config file, which is read instead', async () => {
    const o = await loadOptions(fixture, {}, 'override.json');
    expect(o.configFile).toBe(path.join(fixture, 'override.json'));
  });

  // Projects inside the fixture's ignored reports/, so the workspace's Vite resolves from them, in a
  // directory of this run's own: two runs of this file at once (a mutation tester runs several) each
  // removed the whole reports/ while the other was writing to it (ENOTEMPTY, 2026-10-30).
  mkdirSync(path.join(fixture, 'reports'), { recursive: true });
  const runDir = mkdtempSync(path.join(fixture, 'reports', 'run-'));
  let k = 0;
  const viteProject = (files: Record<string, string>): string => {
    const dir = path.join(runDir, `p${String(k++)}`);
    mkdirSync(dir, { recursive: true });
    for (const [name, body] of Object.entries(files)) writeFileSync(path.join(dir, name), body);
    return dir;
  };
  afterAll(() => discard(runDir));

  it.each(['vite.config.ts', 'vite.config.mts', 'vite.config.cts', 'vite.config.js', 'vite.config.mjs', 'vite.config.cjs', 'vitest.config.ts', 'vitest.config.mts', 'vitest.config.cts', 'vitest.config.js', 'vitest.config.mjs', 'vitest.config.cjs'])('finds %s', async (name) => {
    const body = name.endsWith('cjs') || name.endsWith('cts') ? "module.exports = { mutate: { include: ['a.ts'] } };" : "export default { mutate: { include: ['a.ts'] } };";
    const dir = viteProject({ [name]: body });
    const o = await loadOptions(dir);
    expect([o.mutate, o.configFile]).toEqual([['a.ts'], path.join(dir, name)]);
  });

  it('prefers vite.config to vitest.config, as Vite does', async () => {
    const dir = viteProject({ 'vitest.config.ts': "export default { mutate: { include: ['b.ts'] } };", 'vite.config.ts': "export default { mutate: { include: ['a.ts'] } };" });
    expect((await loadOptions(dir)).mutate).toEqual(['a.ts']);
  });

  it('loads a function config as Vitest would: serve, in test mode', async () => {
    const dir = viteProject({ 'vite.config.mjs': 'export default ({ command, mode }) => ({ mutate: { include: [command, mode] } });' });
    expect((await loadOptions(dir)).mutate).toEqual(['serve', 'test']);
  });

  it("takes Stryker's mutate spelling inside the block too, over include", async () => {
    const dir = viteProject({ 'vite.config.mjs': "export default { mutate: { include: ['a.ts'], mutate: ['b.ts'], concurrency: 3 } };" });
    const o = await loadOptions(dir);
    expect([o.mutate, o.concurrency]).toEqual([['b.ts'], 3]);
  });

  it.each(['null', 'true', "'src'", '0'])('ignores a mutate block that is not an object (%s)', async (value) => {
    const dir = viteProject({ 'vite.config.mjs': `export default { mutate: ${value} };` });
    const o = await loadOptions(dir);
    expect([o.mutate, o.configFile]).toEqual([defaults(dir).mutate, undefined]);
  });

  it('is skipped where Vite cannot be resolved, and where the config has no mutate block', async () => {
    const outside = project({ 'vite.config.mjs': 'export default { mutate: { include: ["x.ts"] } };' });
    expect((await loadOptions(outside)).mutate).toEqual(defaults(outside).mutate);
  });
});
