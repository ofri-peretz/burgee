/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * flagstaff's contract is `plugin.schema.json`, the slice of the family schema its `validate`
 * reads. `__fixtures__/plugin-arbitraries.ts` is generated from it (never edited by hand;
 * `scripts/published-arbitraries-lock.test.ts` fails when it drifts from what `--emit` writes
 * today). The property is the agreement between the published schema and the host: a plugin the
 * schema allows is one `validate` accepts, unless it declares a newer contract than this
 * flagstaff knows, which is the one rule the host adds and the schema cannot say.
 *
 * `notGenerated` lists the keywords an arbitrary does not hold to; as the module asks, those
 * values are filtered with the schema itself (`check`, the family's walker), so nothing the
 * schema refuses is handed to `validate` as if it were allowed.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { check, type Root } from './conforms.js';
import { CONTRACT, PluginError, validate } from './plugin.js';
import schema from './plugin.schema.json' with { type: 'json' };

const ROOT = schema as Root;

/** Whether the published schema allows the value: the filter `notGenerated` asks for. */
const allowed = (value: unknown): boolean => check(value, ROOT, 'plugin') === undefined;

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

describe('contract-properties end state · flagstaff imports its generated arbitraries', () => {
  it('the generated module names the plugin, a spinner and a border, and says what it does not hold to', () => {
    expect(Object.keys(arbitraries)).toEqual(expect.arrayContaining(['schema value', 'spinner value', 'border value', 'component value']));
    // Read, not assumed: a keyword the generator learns to hold to leaves this list, and the
    // filter below stops being needed for it.
    expect(notGenerated.map(({ keyword }) => keyword)).toEqual(['propertyNames']);
  });

  it('a plugin the schema allows is accepted, or refused only for a newer contract', () => {
    let accepted = 0;
    let newer = 0;
    fc.assert(
      fc.property(arbitraries['schema value'].filter(allowed), (plugin) => {
        const contract = (plugin as { contract?: number }).contract ?? CONTRACT;
        if (contract > CONTRACT) {
          newer += 1;
          expect(verdict(plugin)).toBe('E_PLUGIN_CONTRACT');
        } else {
          accepted += 1;
          expect(verdict(plugin)).toBeUndefined();
        }
      }),
      { numRuns: 500, seed: 1 },
    );
    // Both branches are reached, or the property is checking one of them only.
    expect(accepted).toBeGreaterThan(0);
    expect(newer).toBeGreaterThan(0);
  });

  it('a spinner and a border the schema allows are accepted inside a plugin', () => {
    fc.assert(
      fc.property(arbitraries['spinner value'], arbitraries['border value'], (spinner, border) => {
        const plugin = { name: 'generated', contract: CONTRACT, spinners: { s: spinner }, borders: { b: border } };
        if (allowed(plugin)) expect(verdict(plugin)).toBeUndefined();
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a spinner with its static projection removed is refused with the code an author reads', () => {
    fc.assert(
      fc.property(arbitraries['spinner value'], (spinner) => {
        const { static: _dropped, ...withoutStatic } = spinner as Record<string, unknown>;
        expect(verdict({ name: 'generated', spinners: { s: withoutStatic } })).toBe('E_NO_STATIC_PROJECTION');
      }),
      { numRuns: 100, seed: 1 },
    );
  });
});
