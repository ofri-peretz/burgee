/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * linegauge publishes the family schema as `./schema.json`, and the part of it linegauge's host
 * reads is `widths` (items `$defs/widthOverride`, whose ranges are `$defs/widthRange`).
 * `__fixtures__/plugin-arbitraries.ts` is generated from the family schema (never edited by hand;
 * `scripts/published-arbitraries-lock.test.ts` fails when it drifts from what `--emit` writes today).
 * The property is the agreement between the published schema and `validate`: an override the
 * schema allows is one linegauge registers under its name, and one it refuses is refused as
 * E_PLUGIN_SCHEMA.
 *
 * The schema cannot say one rule linegauge holds ranges to: `[low, high]` runs forwards. A reversed
 * pair matches no code point, so a plugin written that way would register and silently never fire
 * (see `rangeProblem`). linegauge refuses more than the schema there, and only there; the model
 * below says so in one line rather than hiding it.
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { CONTRACT, overrides, PluginError, register, setOverrides, validate } from './plugin.js';
import SCHEMA from './schema.json' with { type: 'json' };

type Dict = Record<string, unknown>;

const overrideValue = arbitraries['widthOverride value'] as fc.Arbitrary<Dict>;
const OVERRIDE = SCHEMA.$defs.widthOverride;
const NAMED = Object.keys(OVERRIDE.properties);

const plugin = (parts: Dict): Dict => ({ name: 'generated', contract: CONTRACT, ...parts });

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

const MAX_CODE_POINT = SCHEMA.$defs.widthRange.items.maximum;
const isCodePoint = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_CODE_POINT;

/** What the schema says of one range: two integers in U+0000..U+10FFFF. */
const schemaAllowsRange = (range: unknown): boolean => Array.isArray(range) && range.length === 2 && range.every(isCodePoint);

/** The one rule the schema cannot spell: low first. */
const forwards = (override: Dict): boolean => (override['ranges'] as [number, number][]).every(([low, high]) => low <= high);

/** What the schema says of an override: non-empty ranges, columns 0..2, a non-empty why, nothing else. */
const schemaAllowsOverride = (override: Dict): boolean => {
  const { ranges, columns, why } = override;
  return (
    Array.isArray(ranges) &&
    ranges.length > 0 &&
    ranges.every(schemaAllowsRange) &&
    Number.isInteger(columns) &&
    (columns as number) >= OVERRIDE.properties.columns.minimum &&
    (columns as number) <= OVERRIDE.properties.columns.maximum &&
    typeof why === 'string' &&
    why.length > 0 &&
    Object.keys(override).every((key) => NAMED.includes(key))
  );
};

/** A map key: any string but `__proto__`, which an object literal cannot hold as data. */
const mapKey = fc.string({ maxLength: 8 }).filter((key) => key !== '__proto__');

/** A field `widthOverride` does not name: the schema's `additionalProperties: false` refuses it. */
const extraField = mapKey.filter((key) => !NAMED.includes(key));

/** Bounds at and just past the edges, and any integer in range, so reversed and out-of-range pairs are drawn. */
const bound = fc.oneof(fc.constantFrom(-1, 0, 1, MAX_CODE_POINT - 1, MAX_CODE_POINT, MAX_CODE_POINT + 1), fc.integer({ min: 0, max: MAX_CODE_POINT }));

/**
 * A generated override, sometimes changed in one way the schema or linegauge refuses: a field
 * more, a required field dropped, columns out of range, an empty `why`, or a drawn range (which
 * may run backwards or leave U+0000..U+10FFFF) appended.
 */
const drawnOverride = fc
  .tuple(
    overrideValue,
    fc.option(
      fc.oneof(
        extraField.map((key) => ({ add: key })),
        fc.constantFrom(...NAMED).map((key) => ({ drop: key })),
        fc.constantFrom(-1, 3, 1.5).map((columns) => ({ columns })),
        fc.constant({ why: '' }),
        fc.tuple(bound, bound).map((range) => ({ range })),
      ),
      { nil: undefined },
    ),
  )
  .map(([generated, change]): Dict => {
    const override: Dict = { ...generated, ranges: [...(generated['ranges'] as unknown[])] };
    if (change === undefined) return override;
    if ('add' in change) override[change.add] = 'extra';
    else if ('drop' in change) delete override[change.drop];
    else if ('columns' in change) override['columns'] = change.columns;
    else if ('why' in change) override['why'] = change.why;
    else (override['ranges'] as unknown[]).push(change.range);
    return override;
  });

afterEach(() => {
  for (const name of [...overrides().keys()]) setOverrides(name, {});
});

describe('contract-properties end state · linegauge imports its generated arbitraries', () => {
  it('the generated module names the override, and skips no keyword on it', () => {
    expect(Object.keys(arbitraries)).toEqual(expect.arrayContaining(['widthOverride value', 'widthRange value', 'widths value']));
    // Read, not assumed: a keyword the generator skipped here would need a filter below.
    expect(notGenerated.filter(({ key }) => ['widthOverride value', 'widthRange value', 'widths value'].includes(key))).toEqual([]);
    expect([OVERRIDE.required, OVERRIDE.additionalProperties, SCHEMA.$defs.widths.additionalProperties.$ref]).toEqual([['ranges', 'columns', 'why'], false, '#/$defs/widthOverride']);
  });

  it('a raw generated override is accepted exactly when every drawn range runs forwards', async () => {
    let accepted = 0;
    let reversed = 0;
    await fc.assert(
      fc.property(mapKey, overrideValue, (name, override) => {
        expect(schemaAllowsOverride(override)).toBe(true);
        const ok = forwards(override);
        if (ok) accepted += 1;
        else reversed += 1;
        expect(verdict(plugin({ widths: { [name]: override } }))).toBe(ok ? undefined : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
    expect(accepted).toBeGreaterThan(0);
    expect(reversed).toBeGreaterThan(0);
  });

  it('linegauge accepts an override exactly when the schema does and every range runs forwards', async () => {
    await fc.assert(
      fc.property(mapKey, drawnOverride, (name, override) => {
        const ok = schemaAllowsOverride(override) && forwards(override);
        expect(verdict(plugin({ widths: { [name]: override } }))).toBe(ok ? undefined : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('what the schema allows is registered under the plugin name, as written', async () => {
    const allowed = drawnOverride.filter((override) => schemaAllowsOverride(override) && forwards(override));
    await fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 8 }), fc.dictionary(mapKey, allowed, { minKeys: 1, maxKeys: 3 }), (name, widths) => {
        register({ name, contract: CONTRACT, widths });
        expect(overrides().get(name)).toEqual(widths);
        setOverrides(name, {});
      }),
      { numRuns: 200, seed: 1 },
    );
  });
});
