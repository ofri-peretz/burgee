/* eslint-disable maintainability/no-missing-error-context, reliability/no-missing-error-context -- every refusal here is a `PluginError`, whose message is argument two because argument one is the family's code; `plugin.ts` carries the same exemption for the same call shape. */
/**
 * Which language a run speaks to a person, and what a locale pack says in it
 * (`localised-human-surfaces` R2, R4).
 *
 * Reached only through `await import()` from the two paths that write prose — `failure.ts`
 * for a refusal and `surfaces.ts` for help — and from `check.ts`. A run that succeeds, and
 * every machine surface, loads none of it: that is how the core byte budget holds (the
 * intent's constraint) and why no machine output can read it (R3).
 *
 * **English is never looked up.** The engine prints the English it always printed, from the
 * call site, and {@link Localiser.say} recognises a finished English line by matching it
 * against the catalog's templates (`messages.ts`), then renders the pack's message with the
 * values the English carried. A line the catalog does not hold, or a pack does not translate,
 * is returned as it came — so an untranslated message degrades to English, never to an id.
 */
import { detectAgent } from './agent.js';
import { type CommandNode, type Manifest } from './manifest.js';
import { MESSAGES, type MessageId } from './messages.js';
import { type Plugin, PluginError } from './plugin.js';

/** A translation: one string, or — for a message that carries `{count}` — one per plural form. */
export type Message = string | Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>;

/** One language's translations, keyed by catalog id. */
export type LocaleMessages = Readonly<Partial<Record<MessageId, Message>>>;

/** A pack's `locales`: BCP 47 tag → its messages. The whole of what a pack contributes. */
export type Locales = Readonly<Record<string, LocaleMessages>>;

/** The variables POSIX reads for the language of messages, most specific first. */
const POSIX = ['LC_ALL', 'LC_MESSAGES', 'LANG'] as const;

/**
 * A tag as `Intl.Locale` writes it, or `undefined` for the base language: `C`, `POSIX`, an
 * empty value and a tag `Intl.Locale` refuses all mean "the program's own words". The POSIX
 * codeset and modifier (`.UTF-8`, `@latin`) are not BCP 47 and are dropped first.
 */
function normalise(raw: string): string | undefined {
  const bare = (raw.split(/[.@]/u)[0] as string).replaceAll('_', '-');
  // `C` needs no test of its own: Intl.Locale refuses a one-letter language. `POSIX` it would read.
  if (bare === 'POSIX') return undefined;
  try {
    // Stryker disable BlockStatement: an emptied catch returns undefined, which is what it returns
    return new Intl.Locale(bare).toString();
  } catch {
    // Stryker restore BlockStatement
    return undefined;
  }
}

/**
 * R2 — the run's locale: the program's `locale` option, then `BURGEE_LOCALE`, then `LC_ALL`,
 * `LC_MESSAGES`, `LANG`, the first that is set and not empty. `undefined` is the base language.
 *
 * **Under agent detection the POSIX variables are not read.** An agent inherits its user's
 * `LANG` without having asked for anything, and reads the prose it is given; only the program
 * or an explicit `BURGEE_LOCALE` localises for it (the intent's first open question).
 */
export function resolveLocale(option: string | undefined, env: Record<string, string | undefined>): string | undefined {
  // Stryker disable next-line BooleanLiteral: whether stdout is a terminal decides `interactive`, never `agent`
  const agent = detectAgent(env, false).agent !== undefined;
  // Stryker disable next-line ArrayDeclaration: any word an agent run adds here is not a tag Intl.Locale reads, so it resolves to the base language as no word does
  const posix = agent ? [] : POSIX.map((name) => env[name]);
  const asked = [option, env['BURGEE_LOCALE'], ...posix].find((v) => v !== undefined && v !== '');
  return asked === undefined ? undefined : normalise(asked);
}

/** Where a pack is looked for: the tag, then its bare language — `de-DE`, then `de`. */
export function candidatesOf(tag: string): string[] {
  const { language } = new Intl.Locale(tag);
  return language === tag ? [tag] : [tag, language];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const placeholders = (template: string): string[] => [...template.matchAll(/\{(\w+)\}/gu)].map((m) => m[1] as string);

/** Every plural category CLDR names, in CLDR's order — the order a refusal lists them in, whatever order the engine reports. */
const CATEGORIES: readonly Intl.LDMLPluralRule[] = ['zero', 'one', 'two', 'few', 'many', 'other'];

/** The plural forms `Intl.PluralRules` selects among for `locale`: `one, other` for German, six for Arabic. */
export const formsOf = (locale: string): readonly Intl.LDMLPluralRule[] => {
  const selected = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  return CATEGORIES.filter((form) => selected.includes(form));
};

/** A count with a fraction, which some locales file under `many` and most under `other`. */
const FRACTION = 1.5;
/** The count French and Spanish file under `many`. */
const MILLION = 1_000_000;

/**
 * The first count, from 0, that `Intl.PluralRules` files under `form` for `locale`: `1` for
 * German `one`. The samples reach every category CLDR assigns: the integers to 100 for `zero`
 * to `few`, `1.5` for the fractional `many` and `other`, a million for French `many`. `form`
 * is one the locale selects.
 */
export function countFor(locale: string, form: string): number {
  const rules = new Intl.PluralRules(locale);
  // Stryker disable next-line NumericLiteral: 101 is filed under other, which an earlier sample already selects in every locale
  const samples = [...Array.from({ length: 101 }, (_, n) => n), FRACTION, MILLION];
  return samples.find((n) => rules.select(n) === form) as number;
}

/** `one (for 1), other (for 0) for de` — each form with a count that selects it, which is what an author writes against. */
const selects = (locale: string, forms: readonly string[]): string => `Intl.PluralRules selects ${forms.map((form) => `${form} (for ${String(countFor(locale, form))})`).join(', ')} for ${locale}`;

/** One thing wrong with a pack: what a refusal says, and what to do about it. */
interface Problem {
  message: string;
  fix: string;
}

/** What a pack's refusal carries beside `PluginError`'s own fields: each problem apart, with its own fix. */
export interface LocaleRefusal {
  problems: readonly Problem[];
}

const MAP_A_TAG = 'map a language tag to its messages: `{ de: { "usage.unknownOption": "…" } }`';

const problem = (name: string, message: string, fix: string): Problem => ({ message: `plugin "${name}": ${message}`, fix });

const refuse = (name: string, message: string, fix: string): PluginError => new PluginError('E_PLUGIN_SCHEMA', `plugin "${name}": ${message}`, fix);

/** One translation against its English: no placeholder the English lacks (R4). */
function checkText(name: string, at: string, text: unknown, english: string): Problem | undefined {
  if (typeof text !== 'string') return problem(name, `${at} is not a string`, 'write the translation as a string');
  const known = placeholders(english);
  const stray = placeholders(text).find((p) => !known.includes(p));
  if (stray === undefined) return undefined;
  return problem(name, `${at} has {${stray}}, which the English "${english}" does not`, known.length === 0 ? 'take the placeholder out: this message has none' : `use only ${known.map((p) => `{${p}}`).join(', ')}`);
}

/**
 * Ids another package in the family owns: one pack object carries every package's messages, the
 * way one plugin object carries every package's keys, so burgee leaves these to their owner's
 * own check rather than refusing them as unknown. caique's prompt chrome is the one so far (R6).
 */
export const isOwnedElsewhere = (id: string): boolean => id.startsWith('caique.');

/** One message: a string, or — only where the English carries `{count}` — every form the locale selects (R4). */
function checkMessage(name: string, locale: string, id: string, message: unknown): Problem[] {
  if (isOwnedElsewhere(id)) return [];
  const at = `locales.${locale}["${id}"]`;
  const english = MESSAGES[id as MessageId] as string | undefined;
  if (english === undefined) return [problem(name, `${at} is not a message burgee has`, 'use an id from burgee/locale-pack-schema.json, whose `$defs.messages` lists every one with its English')];
  if (!isRecord(message)) return [checkText(name, at, message, english)].filter((p) => p !== undefined);
  if (!placeholders(english).includes('count')) return [problem(name, `${at} has plural forms, and the English has no {count}`, 'write it as one string')];
  const forms = formsOf(locale);
  const out: Problem[] = [];
  const missing = forms.filter((form) => message[form] === undefined);
  if (missing.length > 0) {
    out.push(
      problem(
        name,
        `${at} is missing the plural form${missing.length === 1 ? '' : 's'} ${missing.join(', ')}`,
        `add ${missing.map((form) => `"${form}"`).join(', ')} beside the others: ${selects(locale, forms)} — write { ${forms.map((form) => `"${form}": "…"`).join(', ')} }`,
      ),
    );
  }
  for (const [form, text] of Object.entries(message)) {
    if ((forms as readonly string[]).includes(form)) out.push(...[checkText(name, `${at}.${form}`, text, english)].filter((p) => p !== undefined));
    else out.push(problem(name, `${at}.${form} is not a plural form of ${locale}`, `drop "${form}": ${selects(locale, forms)}`));
  }
  return out;
}

/** One language of a pack: its tag as Intl.Locale writes it, then each of its messages. */
function localeProblems(name: string, locale: string, messages: unknown): Problem[] {
  const written = normalise(locale);
  if (written !== locale) return [problem(name, `locales has "${locale}", which is not a language tag as Intl.Locale writes it`, `write it ${written === undefined ? 'as a BCP 47 tag, such as de or pt-BR' : `as "${written}"`}`)];
  if (!isRecord(messages)) return [problem(name, `locales.${locale} must be an object`, 'map a message id to its translation')];
  return Object.entries(messages).flatMap(([id, message]) => checkMessage(name, locale, id, message));
}

/**
 * R4 — refuse a pack that cannot be rendered: a tag `Intl.Locale` does not read, an id the
 * catalog does not have, a placeholder the English does not have, a plural message missing a
 * form its locale selects. In the family's one vocabulary, `E_PLUGIN_SCHEMA` with a `fix`.
 *
 * **Every problem at once.** Until 2026-10-12 this threw on the first, so an agent writing a
 * pack paid one `check` round per mistake; now the refusal carries each problem with its own
 * fix in `problems`, and its `message` and `fix` list them all, numbered.
 *
 * A plugin without `locales` passes untouched: the key is this file's, and every other key is
 * someone else's (`plugin.ts`).
 */
export function checkLocales(plugin: Pick<Plugin, 'name'> & { locales?: unknown }): void {
  const { name, locales } = plugin;
  if (locales === undefined) return;
  if (!isRecord(locales)) throw refuse(name, 'locales must be an object', MAP_A_TAG);
  // The schema's `minProperties: 1`: a pack that speaks no language translates nothing.
  if (Object.keys(locales).length === 0) throw refuse(name, 'locales has no language', `${MAP_A_TAG}, or drop \`locales\``);
  const problems = Object.entries(locales).flatMap(([locale, messages]) => localeProblems(name, locale, messages));
  const [only] = problems;
  if (only === undefined) return;
  const prefix = `plugin "${name}": `;
  const error: PluginError & Partial<LocaleRefusal> =
    problems.length === 1
      ? new PluginError('E_PLUGIN_SCHEMA', only.message, only.fix)
      : new PluginError('E_PLUGIN_SCHEMA', `${prefix}${String(problems.length)} problems — ${problems.map((p) => p.message.slice(prefix.length)).join('; ')}`, problems.map((p, i) => `${String(i + 1)}. ${p.fix}`).join(' '));
  // On the instance, not the class: `PluginError` is in the core entry, and its byte budget is not this file's to spend.
  error.problems = problems;
  throw error;
}

/**
 * A message in `locale`, with the values put back: the plural form by `count`, then each
 * `{name}`. Only a pack {@link checkLocales} has passed reaches here, so every form the locale
 * selects is present and every placeholder is one the English carried a value for.
 */
export function render(message: Message, values: Readonly<Record<string, string>>, locale: string): string {
  const text = typeof message === 'string' ? message : (message[new Intl.PluralRules(locale).select(Number(values['count']))] as string);
  return text.replaceAll(/\{(\w+)\}/gu, (_, name: string) => values[name] as string);
}

/**
 * A template as the pattern its English instances match, each placeholder a named group. The
 * template is the catalog's, never input, and is escaped before it is built; the input it is
 * run against is bounded by {@link LONGEST} below, because each lazy group between two
 * literals can be tried at every position a typed value offers.
 */
function patternOf(template: string): RegExp {
  const escaped = template.replaceAll(/[.*+?^$()|[\]\\]/gu, '\\$&').replaceAll(/\\?\{(\w+)\\?\}/gu, '(?<$1>.+?)');
  // Stryker disable next-line StringLiteral: the catalog's literals are ASCII, and `.+?` takes a whole astral character with the flag or without it
  return new RegExp(`^${escaped}$`, 'u'); // eslint-disable-line secure-coding/detect-non-literal-regexp -- built from the committed catalog, escaped above; matched only against lines of at most LONGEST characters
}

/** The longest line `say` matches: past it a line is returned in English, so no typed value makes matching slow. */
const LONGEST = 2048;

/** Literal characters in a template: the more it fixes, the earlier it is tried, so `pass --{option} <value>` wins over `pass {option} {value}`. */
// Stryker disable next-line Regex,StringLiteral: `catalog()` caches the order on first use, so a mutant here shows only when it is the first to build it; applied alone, locale-units.test.ts kills each
const fixed = (template: string): number => template.replaceAll(/\{\w+\}/gu, '').length;

/** The catalog as patterns, most specific first. Built once per process, on the first localised line. */
let patterns: { id: MessageId; pattern: RegExp }[] | undefined;

function catalog(): { id: MessageId; pattern: RegExp }[] {
  patterns ??= (Object.entries(MESSAGES) as [MessageId, string][]).toSorted(([, a], [, b]) => fixed(b) - fixed(a)).map(([id, template]) => ({ id, pattern: patternOf(template) }));
  return patterns;
}

/** What a localised run's prose paths are handed. */
export interface Localiser {
  /** The resolved tag, `Intl.Locale`'s spelling. */
  locale: string;
  /**
   * An English line in the run's language: the pack's message for the catalog entry the line
   * is an instance of, with its values. `prefix` narrows the entries tried (`'help.'`), so an
   * author's own description is never mistaken for an engine sentence it happens to resemble.
   */
  say: (english: string, prefix?: string) => string;
}

/**
 * The run's localiser, or `undefined` when it speaks the base language: no locale resolved, or
 * no registered plugin has messages for it. Every pack consulted is checked first (R4), so a
 * pack that cannot be rendered is refused where it would have been used.
 */
export function localiserOf(plugins: readonly Plugin[], locale: string | undefined): Localiser | undefined {
  if (locale === undefined) return undefined;
  // Least specific first, so `de-DE`'s own message overrides `de`'s, and a later plugin a former one.
  const tags = candidatesOf(locale).toReversed();
  // Each pack that speaks the locale is checked once, before any of its messages is used.
  const packs = (plugins as readonly (Plugin & { locales?: Locales })[]).filter((plugin) => tags.some((tag) => plugin.locales?.[tag]));
  for (const plugin of packs) checkLocales(plugin);
  const merged = new Map<string, Message>();
  for (const tag of tags) {
    // Stryker disable next-line OptionalChaining: every pack here was kept for having locales
    for (const plugin of packs) for (const [id, message] of Object.entries(plugin.locales?.[tag] ?? {})) merged.set(id, message as Message);
  }
  if (merged.size === 0) return undefined;
  const say = (english: string, prefix = ''): string => {
    if (english.length > LONGEST) return english;
    for (const { id, pattern } of catalog()) {
      if (!id.startsWith(prefix)) continue;
      const match = pattern.exec(english);
      if (match === null) continue;
      const message = merged.get(id);
      return message === undefined ? english : render(message, { ...match.groups }, locale);
    }
    return english;
  };
  return { locale, say };
}

/** The run's localiser from its manifest and io: the one call each prose path makes. */
export const localiserFor = (manifest: Pick<Manifest, 'plugins'>, io: { env: Record<string, string | undefined>; locale?: string | undefined }): Localiser | undefined =>
  localiserOf(manifest.plugins, resolveLocale(io.locale, io.env));

/** Where `execute.ts` keeps a declaration written with a {@link Localised} text (R5). */
const LOCALISED = Symbol.for('burgee.l10n');

/**
 * R5 — a declaration in the run's locale: each `description` and `summary` the author wrote as
 * locale → text, read for the tag, then its bare language, and otherwise left in the base
 * language the manifest already holds. Anything else is returned as it came.
 */
export function inLocale<T extends object>(node: T, locale: string | undefined): T {
  const declared = (node as Record<symbol, Record<string, unknown> | undefined>)[LOCALISED];
  if (declared === undefined || locale === undefined) return node;
  const out: Record<string, unknown> = { ...(node as Record<string, unknown>) };
  for (const key of ['description', 'summary']) {
    const texts = declared[key];
    if (!(texts instanceof Object)) continue;
    const text = candidatesOf(locale)
      .map((tag) => (texts as Record<string, string | undefined>)[tag])
      .find((t) => t !== undefined);
    if (text !== undefined) out[key] = text;
  }
  return out as T;
}

/** A command as help renders it in `locale`: its own texts, its options' and its examples' (R5). */
export const commandInLocale = (node: CommandNode, locale: string | undefined): CommandNode => ({
  ...inLocale(node, locale),
  options: Object.fromEntries(Object.entries(node.options).map(([key, spec]) => [key, inLocale(spec, locale)])),
  ...(node.examples === undefined ? {} : { examples: node.examples.map((e) => inLocale(e, locale)) }),
});
