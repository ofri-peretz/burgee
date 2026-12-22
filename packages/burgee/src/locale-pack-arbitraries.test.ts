/**
 * contract-properties, end state (second half): a published package with a contract imports the
 * arbitraries `contractdiff props --emit` generates from it, in at least one test.
 *
 * burgee publishes three schemas; the one a check of burgee's own reads is
 * `./locale-pack-schema.json`, which `checkLocales` holds a pack to. `__fixtures__/
 * locale-pack-arbitraries.ts` is generated from it (never edited by hand;
 * `scripts/published-arbitraries-lock.test.ts` fails when it drifts from what `--emit` writes
 * today). The property is the agreement between the published schema and `checkLocales`: a pack
 * the schema allows is one burgee accepts, and a pack it refuses is refused as `E_PLUGIN_SCHEMA`.
 *
 * Two things the schema cannot say are held fixed rather than drawn. The language tag is `ja`:
 * the schema lists `zero`…`other` for a plural message, and only the locale decides which of them
 * are required (`ja` selects `other` alone, so `{ other }` is complete there, and any other form
 * the schema's `propertyNames` allows is one too many). And `pattern` and `propertyNames` are not
 * generated (`notGenerated` says so), so the agreement is checked on the raw values: burgee
 * accepts the messages exactly when every text matches its id's `pattern` and every plural names
 * only forms the schema lists, read from the schema, and `ja`'s `other` alone.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbitraries, notGenerated } from './__fixtures__/locale-pack-arbitraries.js';
import SCHEMA from './locale-pack-schema.json' with { type: 'json' };
import { checkLocales } from './locale.js';
import { PluginError } from './plugin.js';

type Messages = Record<string, string | Record<string, string>>;
type Pack = { name: string; contract: 1; locales: Record<string, Messages> };

const ROOT = 'https://burgee.interlace.tools/locale-pack-schema.json value';
const packValue = arbitraries[ROOT] as fc.Arbitrary<Pack>;
const messagesValue = arbitraries['messages value'] as fc.Arbitrary<Messages>;

interface MessageSchema {
  readonly pattern?: string;
  readonly anyOf?: readonly [{ readonly pattern: string }, { readonly propertyNames: { readonly enum: readonly string[] }; readonly additionalProperties: { readonly pattern: string } }];
}
const IDS = SCHEMA.$defs.messages.properties as unknown as Record<string, MessageSchema>;

/** The schema's own `pattern` for a text at `id`: the string's, or a plural form's. */
const patternOf = (id: string, plural: boolean): RegExp => {
  const at = IDS[id] as MessageSchema;
  const source = at.pattern ?? (plural ? at.anyOf?.[1].additionalProperties.pattern : at.anyOf?.[0].pattern);
  return new RegExp(source as string, 'u');
};

/** The plural forms the schema lists for `id`. */
const formsOf = (id: string): readonly string[] => (IDS[id] as MessageSchema).anyOf?.[1].propertyNames.enum ?? [];

/** The schema's verdict on the keywords the generator does not hold to here. */
const allowed = (messages: Messages): boolean =>
  Object.entries(messages).every(([id, message]) =>
    typeof message === 'string'
      ? patternOf(id, false).test(message)
      : Object.entries(message).every(([form, text]) => formsOf(id).includes(form) && patternOf(id, true).test(text)),
  );

/** `ja` selects `other` alone: a plural with any other form is one the locale refuses, though the schema allows it. */
const japanese = (messages: Messages): boolean => Object.values(messages).every((message) => typeof message === 'string' || Object.keys(message).join() === 'other');

/** What `checkLocales` says: `undefined` for accepted, the refusal's code otherwise. */
const verdict = (pack: unknown): string | undefined => {
  try {
    checkLocales(pack as Pack);
    return undefined;
  } catch (e) {
    if (e instanceof PluginError) return e.code;
    throw e;
  }
};

const inJapanese = (messages: Messages): Pack => ({ name: 'generated', contract: 1, locales: { ja: messages } });

/** Take the braces out of every text, so no placeholder is stray and the accepted branch is reached on every run. */
const plain = (text: string): string => text.replaceAll(/[{}]/gu, '');
const anchored = messagesValue.map(
  (messages): Messages => Object.fromEntries(Object.entries(messages).map(([id, m]) => [id, typeof m === 'string' ? plain(m) : { other: plain(m.other as string) }])),
);

describe('contract-properties end state · burgee imports the arbitraries of its locale pack schema', () => {
  it('the generated module names the pack and its messages, and says which keywords it does not hold to', () => {
    expect(Object.keys(arbitraries)).toEqual([ROOT, 'messages value', '#/$defs/messages']);
    // Read, not assumed: if the generator learns one of these, the property it gates can tighten.
    expect(notGenerated.filter(({ key }) => key === ROOT).map(({ keyword }) => keyword)).toEqual(['minProperties', 'propertyNames', 'via #/$defs/messages']);
    expect(notGenerated.filter(({ key }) => key === 'messages value').map(({ keyword }) => keyword)).toContain('pattern');
  });

  it('a pack with no language is refused, as the schema’s minProperties does, and any drawn pack is judged, never thrown past', async () => {
    let empty = 0;
    let withLanguages = 0;
    await fc.assert(
      fc.property(packValue, (pack) => {
        expect(SCHEMA.properties.locales.minProperties).toBe(1);
        if (Object.keys(pack.locales).length === 0) {
          empty += 1;
          expect(verdict(pack)).toBe('E_PLUGIN_SCHEMA');
        } else {
          // Drawn tags and plural forms are not held to (`notGenerated`), so only the verdict's shape is fixed here.
          withLanguages += 1;
          expect([undefined, 'E_PLUGIN_SCHEMA']).toContain(verdict(pack));
        }
      }),
      { numRuns: 200, seed: 1 },
    );
    expect(empty).toBeGreaterThan(0);
    expect(withLanguages).toBeGreaterThan(0);
  });

  it('generated messages are accepted exactly when the schema allows every text', async () => {
    let accepted = 0;
    let refused = 0;
    await fc.assert(
      fc.property(messagesValue, (messages) => {
        if (allowed(messages) && japanese(messages)) {
          accepted += 1;
          expect(verdict(inJapanese(messages))).toBeUndefined();
        } else {
          refused += 1;
          expect(verdict(inJapanese(messages))).toBe('E_PLUGIN_SCHEMA');
        }
      }),
      { numRuns: 300, seed: 1 },
    );
    expect(accepted + refused).toBe(300);
  });

  it('messages the schema allows are accepted on every run', async () => {
    await fc.assert(
      fc.property(anchored, (messages) => {
        expect(allowed(messages)).toBe(true);
        expect(verdict(inJapanese(messages))).toBeUndefined();
      }),
      { numRuns: 300, seed: 1 },
    );
  });

  it('an id the schema does not declare is refused as E_PLUGIN_SCHEMA', async () => {
    const undeclared = fc.string({ minLength: 1 }).filter((id) => !(id in IDS) && !id.startsWith('caique.'));
    await fc.assert(
      fc.property(anchored, undeclared, (messages, id) => {
        expect(verdict(inJapanese({ ...messages, [id]: 'x' }))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 200, seed: 1 },
    );
  });

  it('a text the schema refuses (not a string) is refused as E_PLUGIN_SCHEMA', async () => {
    const notText = fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string()));
    await fc.assert(
      fc.property(anchored, fc.constantFrom(...Object.keys(IDS)), notText, (messages, id, value) => {
        expect(verdict(inJapanese({ ...messages, [id]: value as unknown as string }))).toBe('E_PLUGIN_SCHEMA');
      }),
      { numRuns: 200, seed: 1 },
    );
  });
});
