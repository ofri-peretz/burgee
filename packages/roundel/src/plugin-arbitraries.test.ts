/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * roundel publishes the family schema as `./schema.json`, and the part of it roundel's host reads
 * is `tokens` (plus `name` and `contract`, which every host reads). `__fixtures__/plugin-arbitraries.ts`
 * is generated from the family schema (never edited by hand; `scripts/published-arbitraries-lock.test.ts`
 * fails when it drifts from what `--emit` writes today). The property is the agreement between the
 * published schema and `validate`: tokens the schema allows are tokens roundel registers, and tokens
 * it refuses are refused as E_PLUGIN_SCHEMA.
 *
 * Two keywords need care. The generator does not hold to `pattern` or `propertyNames` (the module's
 * `notGenerated` says so), and `tokens` is made of exactly those two: a token name is one of ten
 * (`propertyNames.enum`) and a value is `#rrggbb` (`pattern`). So a raw draw almost always names a
 * token that does not exist, and the schema's own enum and pattern, read from the schema, decide each
 * draw. The agreement case also draws the ten names and real colours, next to near misses, because
 * random strings never land on them.
 *
 * One host rule the schema does not state: `contract` is `minimum: 1` in the schema, and roundel
 * refuses a contract newer than the one it knows (E_PLUGIN_CONTRACT). That is version negotiation,
 * not shape, so the oracle below names it rather than calling it a disagreement.
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { CONTRACT, contributions, PluginError, register, reset, theme, validate } from './plugin.js';
import SCHEMA from './schema.json' with { type: 'json' };

type Plugin = Record<string, unknown>;

const ROOT = `${SCHEMA.$id} value`;
const pluginValue = arbitraries[ROOT as keyof typeof arbitraries] as fc.Arbitrary<Plugin>;
const TOKENS = SCHEMA.properties.tokens;
const NAMES: readonly string[] = TOKENS.propertyNames.enum;
const COLOUR = new RegExp(TOKENS.additionalProperties.pattern, 'u');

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

/** What the schema says of drawn tokens: the two keywords the generator skipped, read from the schema. */
const schemaAllowsTokens = (tokens: unknown): boolean =>
  tokens === undefined ||
  Object.entries(tokens as Record<string, unknown>).every(([name, value]) => NAMES.includes(name) && typeof value === 'string' && COLOUR.test(value));

/** The verdict the schema predicts, with the one host rule it does not state (a newer contract). */
const expected = (plugin: Plugin): string | undefined => {
  if (typeof plugin['contract'] === 'number' && plugin['contract'] > CONTRACT) return 'E_PLUGIN_CONTRACT';
  return schemaAllowsTokens(plugin['tokens']) ? undefined : 'E_PLUGIN_SCHEMA';
};

const hexDigit = fc.constantFrom(...'0123456789abcdefABCDEF');
const colour = fc.array(hexDigit, { minLength: 6, maxLength: 6 }).map((digits) => `#${digits.join('')}`);
const nearColour = fc.oneof(
  { arbitrary: colour, weight: 6 },
  colour.map((c) => `${c}\n`),
  colour.map((c) => ` ${c}`),
  colour.map((c) => c.slice(0, 4)),
  colour.map((c) => `${c.slice(0, 6)}g`),
  colour.map((c) => c.slice(1)),
  fc.constant(1),
);
const nearName = fc.constantFrom(...NAMES, 'Error', 'errror', 'background', '', '__proto__', 'constructor');

/** Tokens built from own entries only: an object literal would turn a drawn `__proto__` into a prototype. */
const tokensOf = (names: fc.Arbitrary<string>, values: fc.Arbitrary<unknown>): fc.Arbitrary<Record<string, unknown>> =>
  fc.array(fc.tuple(names, values), { maxLength: 5 }).map((entries) => Object.fromEntries(entries) as Record<string, unknown>);

const allowedTokens = tokensOf(fc.constantFrom(...NAMES), colour);

/** The drawn `contract` is almost always newer than roundel's, which would decide the verdict before tokens are read. */
const knownContract = fc.constantFrom(undefined, CONTRACT);

afterEach(() => reset());

describe('contract-properties end state · roundel imports its generated arbitraries', () => {
  it('the generated module names the plugin, and skips exactly the keywords tokens is made of', () => {
    expect(Object.keys(arbitraries)).toContain(ROOT);
    // Read, not assumed: if the generator starts holding to either keyword, the oracle below can go.
    const skipped = notGenerated.filter(({ key }) => key === ROOT).map(({ keyword }) => keyword);
    expect(skipped).toContain('pattern');
    expect(skipped).toContain('propertyNames');
    expect(SCHEMA.required).toEqual(['name']);
    expect(NAMES).toHaveLength(10);
  });

  it('a raw generated plugin gets the verdict the schema predicts', async () => {
    await fc.assert(
      fc.property(pluginValue, (plugin) => {
        expect(verdict(plugin)).toBe(expected(plugin));
      }),
      { numRuns: 200, seed: 1 },
    );
  });

  it('with tokens drawn near the ten names and real colours, roundel accepts exactly what the schema does', async () => {
    await fc.assert(
      fc.property(pluginValue, knownContract, tokensOf(nearName, nearColour), (plugin, contract, tokens) => {
        const drawn = { ...plugin, contract, tokens };
        expect(verdict(drawn)).toBe(expected(drawn));
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('tokens the schema allows are registered, and the last plugin to name a token wins it', async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(fc.string({ minLength: 1 }), allowedTokens), { maxLength: 4 }), (drawn) => {
        reset();
        const winner = new Map<string, { value: unknown; from: string }>();
        for (const [name, tokens] of drawn) {
          register({ name, contract: CONTRACT, tokens });
          for (const [token, value] of Object.entries(tokens)) winner.set(token, { value, from: name });
        }
        expect(theme()).toEqual(Object.fromEntries([...winner].map(([token, { value }]) => [token, value])));
        expect(Object.fromEntries(contributions().map((c) => [c.token, { value: c.value, from: c.from }]))).toEqual(Object.fromEntries(winner));
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a plugin without its required name is refused as E_PLUGIN_SCHEMA', async () => {
    await fc.assert(
      fc.property(allowedTokens, (tokens) => {
        expect(verdict({ contract: CONTRACT, tokens })).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 100, seed: 1 },
    );
  });
});
