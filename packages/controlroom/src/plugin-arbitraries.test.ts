/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * controlroom publishes the family schema as `./schema.json`, and the parts of it controlroom's host
 * reads are `keymaps` (items `$defs/keymap`) and `panes` (items `$defs/pane`).
 * `__fixtures__/plugin-arbitraries.ts` is generated from the family schema (never edited by hand;
 * `scripts/published-arbitraries-lock.test.ts` fails when it drifts from what `--emit` writes today).
 * The property is the agreement between the published schema and `validate`: a keymap or pane the
 * schema allows is one controlroom registers under its name, and one it refuses is refused as
 * E_PLUGIN_SCHEMA.
 *
 * Two things need care. The emitted arbitraries draw a keymap's `keys` and `labels` entries from
 * any string, which almost never names a key caique reads, so this test also draws those maps
 * itself, from key specs caique reads, near misses and any string. And the schema cannot spell caique's key grammar (`keys` is any string to any non-empty
 * string), so controlroom refuses more than the schema does there, and only there: a spec caique
 * cannot read. The model below says so in one line rather than hiding it.
 */
import { canonical } from 'caique/keys';
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/plugin-arbitraries.js';
import { CONTRACT, PluginError, register, registered, reset, validate } from './plugin.js';
import SCHEMA from './schema.json' with { type: 'json' };

type Dict = Record<string, unknown>;

const keymapValue = arbitraries['keymap value'] as fc.Arbitrary<Dict>;
const paneValue = arbitraries['pane value'] as fc.Arbitrary<Dict>;
const KEYMAP = SCHEMA.$defs.keymap;
const PANE = SCHEMA.$defs.pane;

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

/** Whether caique reads a key spec: the one rule controlroom holds `keys` to that the schema cannot say. */
const caiqueReads = (spec: string): boolean => {
  try {
    canonical(spec);
    return true;
  } catch {
    return false;
  }
};

/** A map's own entries, as the schema reads `additionalProperties`. */
const nonEmptyStrings = (value: unknown): boolean => Object.values(value as Dict).every((v) => typeof v === 'string' && v.length > 0);
const onlyNamed = (value: Dict, named: readonly string[]): boolean => Object.keys(value).every((key) => named.includes(key));

/** What the schema says of a keymap: `keys` required, both maps of non-empty strings, nothing else. */
const schemaAllowsKeymap = (keymap: Dict): boolean =>
  'keys' in keymap && nonEmptyStrings(keymap['keys']) && (keymap['labels'] === undefined || nonEmptyStrings(keymap['labels'])) && onlyNamed(keymap, Object.keys(KEYMAP.properties));

/** What the schema says of a pane: a non-empty `component`, a string `label` if any, nothing else. */
const schemaAllowsPane = (pane: Dict): boolean =>
  typeof pane['component'] === 'string' && pane['component'].length > 0 && (pane['label'] === undefined || typeof pane['label'] === 'string') && onlyNamed(pane, Object.keys(PANE.properties));

/** A map key: any string but `__proto__`, which an object literal cannot hold as data. */
const mapKey = fc.string({ maxLength: 8 }).filter((key) => key !== '__proto__');

/** Key specs: ones caique reads, near misses, and any string (which almost never names a key). */
const keySpec = fc.oneof(
  fc.constantFrom('left', 'enter', 'ctrl+c', 'shift+tab', 's', 'G', 'PageUp', 'alt+x', 'f12', 'esc', ' '),
  fc.constantFrom('', 'f13', 'ctrl+', 'ctrl+nothing-real', 'hyper+a', 'leftt', '++'),
  fc.string({ maxLength: 4 }),
);
const action = fc.oneof(fc.constantFrom('tab.next', 'toggle:status', 'quit'), fc.string({ maxLength: 4 }));

/** A field neither def names: the schema's `additionalProperties: false` refuses it. */
const extraField = (named: readonly string[]): fc.Arbitrary<string> => mapKey.filter((key) => !named.includes(key));

/** A generated keymap with drawn `keys` and `labels`, sometimes one field more or `keys` dropped. */
const drawnKeymap = fc
  .tuple(
    keymapValue,
    fc.dictionary(keySpec, action, { maxKeys: 4 }),
    fc.option(fc.dictionary(action, fc.string({ maxLength: 4 }), { maxKeys: 3 }), { nil: undefined }),
    fc.option(fc.oneof(extraField(Object.keys(KEYMAP.properties)), fc.constant('-keys')), { nil: undefined }),
  )
  .map(([generated, keys, labels, change]): Dict => {
    const keymap: Dict = { ...generated, keys, ...(labels === undefined ? {} : { labels }) };
    if (labels === undefined) delete keymap['labels'];
    if (change === '-keys') delete keymap['keys'];
    else if (change !== undefined) keymap[change] = 'extra';
    return keymap;
  });

/** A generated pane, sometimes one field more or `component` dropped. */
const drawnPane = fc
  .tuple(paneValue, fc.option(fc.oneof(extraField(Object.keys(PANE.properties)), fc.constant('-component')), { nil: undefined }))
  .map(([generated, change]): Dict => {
    const pane: Dict = { ...generated };
    if (change === '-component') delete pane['component'];
    else if (change !== undefined) pane[change] = 'extra';
    return pane;
  });

afterEach(() => reset());

describe('contract-properties end state · controlroom imports its generated arbitraries', () => {
  it('the generated module names the keymap and the pane, and skips no keyword on either', () => {
    expect(Object.keys(arbitraries)).toEqual(expect.arrayContaining(['keymap value', 'pane value']));
    // Read, not assumed: a keyword the generator skipped here would need a filter below.
    expect(notGenerated.filter(({ key }) => key === 'keymap value' || key === 'pane value')).toEqual([]);
    expect([KEYMAP.required, KEYMAP.additionalProperties, PANE.required, PANE.additionalProperties]).toEqual([['keys'], false, ['component'], false]);
    expect([SCHEMA.$defs.keymaps.additionalProperties.$ref, SCHEMA.$defs.panes.additionalProperties.$ref]).toEqual(['#/$defs/keymap', '#/$defs/pane']);
  });

  it('a raw generated keymap and pane are accepted exactly when caique reads every drawn key spec', async () => {
    let accepted = 0;
    let unread = 0;
    await fc.assert(
      fc.property(mapKey, keymapValue, paneValue, (name, keymap, pane) => {
        expect(schemaAllowsKeymap(keymap) && schemaAllowsPane(pane)).toBe(true);
        const reads = Object.keys(keymap['keys'] as Dict).every(caiqueReads);
        if (reads) accepted += 1;
        else unread += 1;
        expect(verdict(plugin({ keymaps: { [name]: keymap }, panes: { [name]: pane } }))).toBe(reads ? undefined : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 300, seed: 1 },
    );
    expect(accepted).toBeGreaterThan(0);
    expect(unread).toBeGreaterThan(0);
  });

  it('controlroom accepts a pane exactly when the schema does', async () => {
    await fc.assert(
      fc.property(mapKey, drawnPane, (name, pane) => {
        expect(verdict(plugin({ panes: { [name]: pane } }))).toBe(schemaAllowsPane(pane) ? undefined : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('controlroom accepts a keymap exactly when the schema does and caique reads every key spec', async () => {
    await fc.assert(
      fc.property(mapKey, drawnKeymap, (name, keymap) => {
        const accepted = schemaAllowsKeymap(keymap) && Object.keys(keymap['keys'] as Dict).every(caiqueReads);
        expect(verdict(plugin({ keymaps: { [name]: keymap } }))).toBe(accepted ? undefined : 'E_PLUGIN_SCHEMA');
      }),
      { numRuns: 500, seed: 1 },
    );
  });

  it('what the schema allows is registered under its name, the last of a name winning', async () => {
    const allowedKeymap = drawnKeymap.filter((keymap) => schemaAllowsKeymap(keymap) && Object.keys(keymap['keys'] as Dict).every(caiqueReads));
    const allowedPane = drawnPane.filter(schemaAllowsPane);
    await fc.assert(
      fc.property(fc.dictionary(mapKey, allowedKeymap, { maxKeys: 3 }), fc.dictionary(mapKey, allowedPane, { maxKeys: 3 }), (keymaps, panes) => {
        reset();
        register(plugin({ keymaps, panes }));
        const { keymaps: kept, panes: shown } = registered();
        for (const [name, keymap] of Object.entries(keymaps)) expect(kept.get(name)).toEqual({ keys: keymap['keys'], labels: keymap['labels'] ?? {} });
        for (const [name, pane] of Object.entries(panes)) expect(shown.get(name)).toEqual(pane);
        // The built-in `default` keymap stays unless a drawn keymap of that name replaced it.
        expect(kept.has('default')).toBe(true);
      }),
      { numRuns: 300, seed: 1 },
    );
  });
});
