/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * bellpull publishes the family schema as `./schema.json`, and the part of it bellpull's host
 * reads is `$defs/resolver`. `__fixtures__/plugin-arbitraries.ts` is generated from the family
 * schema (never edited by hand; `scripts/published-arbitraries-lock.test.ts` fails when it drifts
 * from what `--emit` writes today). The property is the agreement between the published schema and
 * `validate`: a resolver the schema allows is one bellpull registers, and a resolver it refuses is
 * one bellpull refuses, with the family code an author reads.
 *
 * `notGenerated` names `pattern` on the resolver: the generator draws any non-empty path, not only
 * an absolute one. Filtering would discard nearly every array, so the agreement is checked on the
 * raw values instead: bellpull accepts the resolver exactly when every path matches the schema's
 * own `pattern`, read from the schema rather than copied here.
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { CONTRACT, contributions, PluginError, register, reset, validate } from './plugin.js';
import SCHEMA from './schema.json' with { type: 'json' };

type Resolver = Record<string, unknown> & { paths: string[] };

const resolverValue = arbitraries['resolver value'] as fc.Arbitrary<Resolver>;
const RESOLVER = SCHEMA.$defs.resolver;
const absolute = new RegExp(RESOLVER.properties.paths.items.pattern);

/** The schema's verdict on the one keyword the generator does not hold to. */
const allowed = (resolver: Resolver): boolean => resolver.paths.every((path) => absolute.test(path));

const plugin = (resolver: unknown): Record<string, unknown> => ({ name: 'generated', contract: CONTRACT, resolvers: { r: resolver } });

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

/** Make every path one the pattern allows, so the accepted branch is reached on every run. */
const anchored = resolverValue.map((resolver): Resolver => ({ ...resolver, paths: resolver.paths.map((path) => (absolute.test(path) ? path : `/${path}`)) }));

afterEach(() => reset());

describe('contract-properties end state · bellpull imports its generated arbitraries', () => {
  it('the generated module names the resolver, and the one keyword it does not hold to there is pattern', () => {
    expect(Object.keys(arbitraries)).toContain('resolver value');
    // Read, not assumed: if the generator learns `pattern`, this list changes and the raw
    // agreement below can become a plain "allowed means accepted".
    expect(notGenerated.filter(({ key }) => key === 'resolver value')).toEqual([{ key: 'resolver value', keyword: 'pattern' }]);
    expect(RESOLVER.required).toEqual(['rank', 'paths']);
  });

  it('a generated resolver is accepted exactly when the schema allows its paths', async () => {
    let accepted = 0;
    let refused = 0;
    await fc.assert(
      fc.property(resolverValue, (resolver) => {
        if (allowed(resolver)) {
          accepted += 1;
          expect(verdict(plugin(resolver))).toBeUndefined();
        } else {
          refused += 1;
          expect(verdict(plugin(resolver))).toBe('E_PLUGIN_SCHEMA');
        }
      }),
      { numRuns: 500, seed: 1 },
    );
    expect(refused).toBeGreaterThan(0);
    // Accepted values are rare in raw draws; the next property reaches that branch on every run.
    expect(accepted + refused).toBe(500);
  });

  it('a resolver the schema allows is registered and contributed as written', async () => {
    await fc.assert(
      fc.property(anchored, (resolver) => {
        reset();
        register(plugin(resolver));
        expect(contributions()).toEqual([{ name: 'r', from: 'generated', resolver, shadowed: [] }]);
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('a resolver missing a required field is refused as E_PLUGIN_SCHEMA', async () => {
    await fc.assert(
      fc.property(anchored, fc.constantFrom(...RESOLVER.required), (resolver, field) => {
        const { [field]: _dropped, ...without } = resolver;
        expect(verdict(plugin(without))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a `when` with a key the schema does not declare is refused as E_PLUGIN_SCHEMA', async () => {
    await fc.assert(
      fc.property(anchored, (resolver) => {
        expect(verdict(plugin({ ...resolver, when: { ...(resolver['when'] as object), undeclared: [] } }))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 200, seed: 1 },
    );
  });

  it('extensions the schema refuses (not an array of strings) are refused as E_PLUGIN_SCHEMA', async () => {
    const notStrings = fc.oneof(fc.string(), fc.integer(), fc.constant(null), fc.array(fc.oneof(fc.integer(), fc.constant(null)), { minLength: 1 }));
    await fc.assert(
      fc.property(anchored, notStrings, (resolver, extensions) => {
        expect(verdict(plugin({ ...resolver, extensions }))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 200, seed: 1 },
    );
  });
});
