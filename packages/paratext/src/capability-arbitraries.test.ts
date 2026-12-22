/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * paratext's contract is `capability.schema.json`, the capability slice of the family schema that
 * `capabilityProblems` (and so `register` and `check`) reads. `__fixtures__/capability-arbitraries.ts`
 * is generated from it (never edited by hand; `scripts/published-arbitraries-lock.test.ts` fails
 * when it drifts from what `--emit` writes today). The property is the agreement between the
 * published schema and the host: a capability the schema allows is one paratext accepts, and a
 * capability missing a required field is refused with the family code an author reads.
 *
 * `notGenerated` names `oneOf` at `osc`: the generator picks one branch without proving the others
 * fail. Here the branches are an integer and the string `'BEL'`, which no value can be both of, so
 * every generated value is allowed and no filter is needed; the first test holds that reading.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/capability-arbitraries.js';
import { capabilityProblems, check, refusals } from './capability.js';
import CAPABILITY from './capability.schema.json' with { type: 'json' };

const capabilityValue = arbitraries['schema value'] as fc.Arbitrary<Record<string, unknown>>;

describe('contract-properties end state · paratext imports its generated arbitraries', () => {
  it('the generated module names the capability, and the one keyword it does not hold to is the disjoint osc oneOf', () => {
    expect(Object.keys(arbitraries)).toEqual(['schema value']);
    // Read, not assumed: if the schema grows a oneOf whose branches can overlap, this list
    // changes and the properties below need the schema as a filter, as flagstaff's do.
    expect(notGenerated).toEqual([{ key: 'schema value', keyword: 'oneOf' }]);
    expect(CAPABILITY.properties.osc.oneOf).toEqual([{ type: 'integer', minimum: 0 }, { const: 'BEL' }]);
  });

  it('a capability the schema allows has no problems, alone or in a family document', async () => {
    await fc.assert(
      fc.property(capabilityValue, (capability) => {
        expect(capabilityProblems(capability)).toEqual([]);
        expect(refusals(check({ name: 'generated', capabilities: { c: capability } }))).toEqual([]);
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('a capability missing a required field is refused for that field, fallback as E_NO_STATIC_PROJECTION', async () => {
    await fc.assert(
      fc.property(capabilityValue, fc.constantFrom(...CAPABILITY.required), (capability, field) => {
        const { [field]: _dropped, ...without } = capability;
        const problem = capabilityProblems(without).find(({ missing }) => missing === field);
        expect(problem?.code).toBe(field === 'fallback' ? 'E_NO_STATIC_PROJECTION' : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a capability with a key the schema does not declare is refused as E_PLUGIN_SCHEMA', async () => {
    await fc.assert(
      fc.property(capabilityValue, (capability) => {
        const codes = capabilityProblems({ ...capability, undeclared: true }).map(({ code }) => code);
        expect(codes).toEqual(['E_PLUGIN_SCHEMA']);
      }),
      { numRuns: 200, seed: 1 },
    );
  });
});
