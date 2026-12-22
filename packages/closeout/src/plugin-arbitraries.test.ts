/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * closeout publishes the family schema as `./schema.json`, and the part of it closeout's host reads
 * is `handlers`, whose items are `$defs/handler`. `__fixtures__/plugin-arbitraries.ts` is generated
 * from the family schema (never edited by hand; `scripts/published-arbitraries-lock.test.ts` fails
 * when it drifts from what `--emit` writes today). The property is the agreement between the
 * published schema and `validate`: a handler the schema allows is one closeout registers, in the
 * phase the schema names, and a handler it refuses is one closeout refuses as E_PLUGIN_SCHEMA.
 *
 * Two keywords need care. JSON Schema cannot say "a function", so `run` carries no type and the
 * generator draws plain JSON for it: a raw draw is never a handler closeout can run, and is refused.
 * The generator does not hold to `pattern` (the module's `notGenerated` says so), so `phase` is drawn
 * as any string, and the schema's own pattern, read from the schema, decides which draws it allows.
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { CONTRACT, contributions, PluginError, register, reset, validate } from './plugin.js';
import { DEFAULT_PHASE, PHASES } from './registry.js';
import SCHEMA from './schema.json' with { type: 'json' };

type Handler = Record<string, unknown>;

const handlerValue = arbitraries['handler value'] as fc.Arbitrary<Handler>;
const HANDLER = SCHEMA.$defs.handler;
const PHASE = new RegExp(HANDLER.properties.phase.pattern, 'u');

const plugin = (handlers: unknown): Record<string, unknown> => ({ name: 'generated', contract: CONTRACT, handlers });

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

/** What the schema says of a drawn handler once `run` is a function: the only keyword left unchecked is `phase`'s pattern. */
const schemaAllows = (handler: Handler): boolean => handler['phase'] === undefined || PHASE.test(handler['phase'] as string);

/** A generated handler with a function where the schema can only say "described". */
const runnable = handlerValue.map((handler): Handler => ({ ...handler, run: (): void => undefined }));

/**
 * Random strings almost never land on a phase name, so the agreement case also draws closeout's
 * own phases (`restore` included, which the schema refuses) and near misses next to the drawn phase.
 */
const nearPhase = fc.constantFrom(...PHASES, 'Flush', 'flush\n', ' release', 'releases');
const runnableNearPhase = fc
  .tuple(runnable, fc.option(nearPhase, { nil: undefined }))
  .map(([handler, phase]): Handler => (phase === undefined ? handler : { ...handler, phase }));

/** A phase the schema allows, so the draw is a handler both sides accept. */
const allowedPhase = fc.option(fc.constantFrom('flush', 'release'), { nil: undefined });

afterEach(() => reset());

describe('contract-properties end state · closeout imports its generated arbitraries', () => {
  it('the generated module names the handler, and skips only the phase pattern on it', () => {
    expect(Object.keys(arbitraries)).toContain('handler value');
    // Read, not assumed: a second keyword the generator skips would show here and need a filter below.
    expect(notGenerated.filter(({ key }) => key === 'handler value')).toEqual([{ key: 'handler value', keyword: 'pattern' }]);
    expect(HANDLER.required).toEqual(['name', 'run']);
    expect(SCHEMA.properties.handlers.items.$ref).toBe('#/$defs/handler');
  });

  it('a raw generated handler is refused as E_PLUGIN_SCHEMA: the schema cannot draw a function', async () => {
    await fc.assert(
      fc.property(handlerValue, (handler) => {
        expect(verdict(plugin([handler]))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('with run() a function, closeout accepts a handler exactly when the schema does', async () => {
    await fc.assert(
      fc.property(runnableNearPhase, (handler) => {
        expect(verdict(plugin([handler]))).toBe(schemaAllows(handler) ? undefined : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('a handler the schema allows is registered and ordered in the phase it names', async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(runnable, allowedPhase), { maxLength: 5 }), (drawn) => {
        reset();
        const handlers = drawn.map(([handler, phase]): Handler => ({ ...handler, phase }));
        register(plugin(handlers));
        const listed = contributions();
        expect(listed.map((c) => c.id).sort()).toEqual(handlers.map((h) => `generated:${h['name'] as string}`).sort());
        expect(listed.every((c) => c.from === 'generated')).toBe(true);
        // flush before release: the phase, not the position in the list, decides the order.
        const phases = listed.map((c) => c.phase);
        expect(phases).toEqual(handlers.map((h) => (h['phase'] as string | undefined) ?? DEFAULT_PHASE).sort());
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('a handler without a required field (name or run) is refused as E_PLUGIN_SCHEMA', async () => {
    await fc.assert(
      fc.property(runnable, allowedPhase, fc.constantFrom(...HANDLER.required), (handler, phase, field) => {
        const whole: Handler = { ...handler, phase };
        const { [field]: _dropped, ...without } = whole;
        expect(verdict(plugin([without]))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
  });
});
