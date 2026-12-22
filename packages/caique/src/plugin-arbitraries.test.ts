/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * caique publishes the family schema as `./schema.json`, and the part of it caique's host reads is
 * `widgets`, whose values are `$defs/widget`. `__fixtures__/plugin-arbitraries.ts` is generated from
 * the family schema (never edited by hand; `scripts/published-arbitraries-lock.test.ts` fails when
 * it drifts from what `--emit` writes today). The property is the agreement between the published
 * schema and `validate`: a widget the schema allows is one caique registers, and a widget it
 * refuses is one caique refuses, with the family code an author reads.
 *
 * JSON Schema cannot say "a function", so `static` and `frame` carry no type there and the
 * generator draws plain JSON for them. A raw draw is therefore never a widget caique can draw:
 * it is refused as E_NO_STATIC_PROJECTION, the code that names the missing function. The allowed
 * branch puts functions in those two places and keeps the rest of the draw (`sample`) as written.
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { CONTRACT, PluginError, register, reset, validate, widgetFor, widgets } from './plugin.js';
import SCHEMA from './schema.json' with { type: 'json' };
import { BUILT_IN_KINDS } from './spec.js';

type Widget = Record<string, unknown>;

const widgetValue = arbitraries['widget value'] as fc.Arbitrary<Widget>;
const WIDGET = SCHEMA.$defs.widget;

/** A kind of the plugin's own: named, and not one of the six caique draws itself. */
const ownKind = fc.string({ minLength: 1 }).filter((kind) => !BUILT_IN_KINDS.has(kind));

const plugin = (kind: string, widget: unknown): Record<string, unknown> => ({ name: 'generated', contract: CONTRACT, widgets: { [kind]: widget } });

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

/** A generated widget with functions where the schema can only say "described": `static` always, `frame` when drawn. */
const drawable = widgetValue.map((widget): Widget => {
  const { frame, ...rest } = widget;
  return { ...rest, static: (): string => 'generated', ...(frame === undefined ? {} : { frame: (): string => 'generated' }) };
});

afterEach(() => reset());

describe('contract-properties end state · caique imports its generated arbitraries', () => {
  it('the generated module names the widget, and holds to every keyword the schema puts on it', () => {
    expect(Object.keys(arbitraries)).toContain('widget value');
    // Read, not assumed: a keyword the generator skips on the widget would show here, and the
    // agreement below would need a filter.
    expect(notGenerated.filter(({ key }) => key === 'widget value')).toEqual([]);
    expect(WIDGET.required).toEqual(['static']);
    expect(WIDGET.properties.sample.required).toEqual(['running', 'done']);
  });

  it('a raw generated widget is refused as E_NO_STATIC_PROJECTION: the schema cannot draw a function', async () => {
    await fc.assert(
      fc.property(ownKind, widgetValue, (kind, widget) => {
        expect(verdict(plugin(kind, widget))).toBe('E_NO_STATIC_PROJECTION');
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a widget the schema allows, with its functions, is registered and drawn for its kind', async () => {
    await fc.assert(
      fc.property(ownKind, drawable, (kind, widget) => {
        reset();
        register(plugin(kind, widget));
        expect(widgetFor(kind)).toBe(widget);
        expect(widgets()).toEqual([{ kind, from: 'generated', shadowed: [] }]);
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('a widget without the required `static` is refused as E_NO_STATIC_PROJECTION', async () => {
    await fc.assert(
      fc.property(ownKind, drawable, (kind, widget) => {
        const { static: _dropped, ...without } = widget;
        expect(verdict(plugin(kind, without))).toBe('E_NO_STATIC_PROJECTION');
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a `sample` the schema refuses (not an object, or missing running or done) is refused as E_PLUGIN_SCHEMA', async () => {
    const notObject = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.jsonValue()));
    const missingState = fc.constantFrom(...WIDGET.properties.sample.required).chain((field) =>
      fc.dictionary(fc.string().filter((key) => key !== 'running' && key !== 'done'), fc.jsonValue()).map((rest) => ({ ...rest, [field === 'running' ? 'done' : 'running']: 0 })),
    );
    await fc.assert(
      fc.property(ownKind, drawable, fc.oneof(notObject, missingState), (kind, widget, sample) => {
        expect(verdict(plugin(kind, { ...widget, sample }))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
  });
});
