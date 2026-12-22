/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * seniority publishes the family schema as `./schema.json`, and the part of it seniority's host
 * reads is `sources`, whose entries are `$defs/source`. `__fixtures__/plugin-arbitraries.ts` is
 * generated from the family schema (never edited by hand; `scripts/published-arbitraries-lock.test.ts`
 * fails when it drifts from what `--emit` writes today). The property is the agreement between the
 * published schema and `validate`: a source the schema allows is one seniority registers at the rank
 * the schema names, and a source it refuses is one seniority refuses as E_PLUGIN_SCHEMA.
 *
 * Two host rules sit outside the schema, and the properties state them rather than hide them. JSON
 * Schema cannot say "a function", so `read` carries no type and the generator draws plain JSON for
 * it: a raw draw with a `read` is refused. And the schema's description says "exactly one of
 * `values` or `read`", but no keyword holds it: seniority refuses a source with both or neither.
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { CONTRACT, PluginError, register, reset, sources, validate } from './plugin.js';
import { RANK } from './precedence.js';
import SCHEMA from './schema.json' with { type: 'json' };

type Source = Record<string, unknown>;

const sourceValue = arbitraries['source value'] as fc.Arbitrary<Source>;
const SOURCE = SCHEMA.$defs.source;

const plugin = (entries: Record<string, unknown>): Record<string, unknown> => ({ name: 'generated', contract: CONTRACT, sources: entries });

/** What `validate` says: `undefined` for accepted, the refusal's code otherwise. */
const verdict = (value: unknown): string | undefined => {
  try {
    validate(value);
    return undefined;
  } catch (e) {
    if (e instanceof PluginError) return e.code;
    throw e;
  }
};

const isObject = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What the schema says of a source, keyword by keyword: `rank` an integer in [minimum, maximum], `values` an object, `location` a string. `read` is only described. */
const schemaAllows = (source: Source): boolean => {
  const rank = source['rank'];
  return (
    Number.isInteger(rank) &&
    (rank as number) >= SOURCE.properties.rank.minimum &&
    (rank as number) <= SOURCE.properties.rank.maximum &&
    (source['values'] === undefined || isObject(source['values'])) &&
    (source['location'] === undefined || typeof source['location'] === 'string')
  );
};

/** The host rule the schema only describes: one source gives one answer. */
const oneAnswer = (source: Source): boolean => (source['values'] === undefined) !== (source['read'] === undefined);

const readFn = (): { values: Record<string, unknown> } => ({ values: { fromRead: true } });

/** A generated source with a function where the schema can only say "described", when it draws a `read`. */
const runnable = sourceValue.map((source): Source => (source['read'] === undefined ? source : { ...source, read: readFn }));

/**
 * Random integers in [1, 39] never leave it, and random objects never miss a field the host reads,
 * so the agreement case also draws ranks at and past the built-in layers (0, 40, -1, 1.5, '10'),
 * `values` and `location` of the wrong kind, and sources that drop or add `values`/`read`.
 */
const nearRank = fc.constantFrom<unknown>(RANK.flag, RANK.default, RANK.flag + 1, RANK.default - 1, -1, 1.5, '10', null);
const DROP = Symbol('drop');
const nearValues = fc.constantFrom<unknown>(DROP, [], null, 'a', 1, { retries: 3 });
const nearLocation = fc.constantFrom<unknown>(3, null, '');
const runnableNear = fc
  .tuple(
    runnable,
    fc.option(nearRank, { nil: undefined }),
    fc.option(nearValues, { nil: undefined }),
    fc.option(nearLocation, { nil: undefined }),
    fc.constantFrom('keep', 'drop-read', 'add-read'),
  )
  .map(([source, rank, values, location, readMove]): Source => {
    const out: Source = { ...source };
    if (rank !== undefined) out['rank'] = rank;
    if (values === DROP) delete out['values'];
    else if (values !== undefined) out['values'] = values;
    if (location !== undefined) out['location'] = location;
    if (readMove === 'drop-read') delete out['read'];
    if (readMove === 'add-read') out['read'] = readFn;
    return out;
  });

/** A source both sides accept: a drawn rank and location, and exactly one answer. */
const accepted = fc
  .tuple(sourceValue, fc.boolean())
  .map(([source, useRead]): Source => {
    const { values: _values, read: _read, ...rest } = source;
    return useRead ? { ...rest, read: readFn } : { ...rest, values: { retries: source['rank'] } };
  });

afterEach(() => reset());

describe('contract-properties end state · seniority imports its generated arbitraries', () => {
  it('the generated module names the source, and holds every keyword on it', () => {
    expect(Object.keys(arbitraries)).toContain('source value');
    // Read, not assumed: a keyword the generator skips would show here and need a filter below.
    expect(notGenerated.filter(({ key }) => key === 'source value')).toEqual([]);
    expect(SOURCE.required).toEqual(['rank']);
    expect(SCHEMA.properties.sources.additionalProperties.$ref).toBe('#/$defs/source');
    // The schema's rank bounds are the built-in layers, one step inside each end.
    expect([SOURCE.properties.rank.minimum, SOURCE.properties.rank.maximum]).toEqual([RANK.flag + 1, RANK.default - 1]);
  });

  it('a raw generated source is accepted exactly when it gives one answer and draws no read: the schema cannot draw a function', async () => {
    await fc.assert(
      fc.property(sourceValue, (source) => {
        const expected = source['read'] === undefined && source['values'] !== undefined ? undefined : 'E_PLUGIN_SCHEMA';
        expect(verdict(plugin({ drawn: source }))).toBe(expected);
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('with read() a function, seniority accepts a source exactly when the schema does and it gives one answer', async () => {
    await fc.assert(
      fc.property(runnableNear, (source) => {
        expect(verdict(plugin({ drawn: source }))).toBe(schemaAllows(source) && oneAnswer(source) ? undefined : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('a source both sides allow is read at the rank it names, sorted against the others', async () => {
    await fc.assert(
      fc.property(fc.dictionary(fc.string({ minLength: 1 }), accepted, { maxKeys: 5 }), (drawn) => {
        reset();
        register(plugin(drawn));
        const layers = sources({ env: {}, cwd: '/' });
        expect(layers.map((l) => l.source).sort()).toEqual(Object.keys(drawn).sort());
        expect(layers.map((l) => l.rank)).toEqual(Object.values(drawn).map((s) => s['rank'] as number).sort((a, b) => a - b));
        for (const layer of layers) {
          const spec = drawn[layer.source] as Source;
          expect(layer.data).toEqual(spec['read'] === undefined ? spec['values'] : { fromRead: true });
          expect(layer.location).toBe((spec['location'] as string | undefined) ?? layer.source);
        }
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a source without its required rank is refused as E_PLUGIN_SCHEMA', async () => {
    await fc.assert(
      fc.property(accepted, (source) => {
        const { rank: _dropped, ...without } = source;
        expect(verdict(plugin({ drawn: without }))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
  });
});
