/**
 * linegauge's plugin surface — the ninth of nine, and the one that had none.
 *
 * `scripts/extension-surface-lock.test.ts` has carried `linegauge: { plugin: false }` since it
 * was written. The row stayed empty on purpose for a while: a width function is not obviously
 * extensible, and an extension point invented to fill a table is worse than an honest gap.
 *
 * What makes `widths` real is that the package already admits the problem. `width.ts` says
 * ambiguous-width characters are *"counted narrow, which is what a terminal does unless it has
 * been told it is rendering an East Asian locale"* — and that covers only the ambiguity Unicode
 * sanctions. A Nerd Font putting a two-column icon in the Private Use Area, a code point added
 * by a Unicode release newer than the table compiled into this build, a font drawing U+2500
 * wide: each is a real, local disagreement with the built-in answer, and the user is the
 * authority on the terminal in front of them.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { CONTRACT, overrides, PluginError, problems, register, setOverrides, validate } from './plugin.js';
import { slice } from './slice.js';
import { width } from './width.js';
import { wrap } from './wrap.js';

/** Each case starts from no overrides: registration is global, which is what makes it useful. */
afterEach(() => {
  for (const name of [...overrides().keys()]) setOverrides(name, {});
});

/** U+E0A0, a Private Use code point a Nerd Font draws as a two-column branch glyph. */
const NERD = '\u{E0A0}';

const nerdFont = {
  name: 'nerd-font',
  widths: {
    icons: {
      ranges: [[0xe0_00, 0xf8_ff]] as const,
      columns: 2,
      why: 'Nerd Font patches two-column icons into the Private Use Area; measured in WezTerm 20260101',
    },
  },
};

describe('a plugin contributes width overrides', () => {
  it('counts a Private Use code point narrow until a plugin says otherwise', () => {
    expect(width(NERD), 'the built-in table has no opinion, so it falls through to narrow').toBe(1);
    register(nerdFont);
    expect(width(NERD), 'the user described their own terminal and it was ignored').toBe(2);
  });

  it('lets a later registration correct an earlier one', () => {
    register(nerdFont);
    register({ name: 'my-terminal', widths: { fix: { ranges: [[0xe0_a0, 0xe0_a0]] as const, columns: 1, why: 'my font draws this one narrow' } } });
    expect(width(NERD), 'the last word on a terminal belongs to whoever is sitting at it').toBe(1);
  });

  it('costs nothing when no plugin registers, including on the ASCII path', () => {
    expect(width('hello world')).toBe(11);
    expect(width('日本語')).toBe(6);
    expect(overrides().size).toBe(0);
  });

  it('applies before the zero-width and emoji rules, not after', () => {
    // A combining acute is zero columns by the built-in rule. A user whose terminal reserves a
    // cell for it says so, and the override has to win or it is decorative.
    register({ name: 'reserves-marks', widths: { marks: { ranges: [[0x03_01, 0x03_01]] as const, columns: 1, why: 'this terminal advances the cursor on a combining acute' } } });
    expect(width('́')).toBe(1);
  });
});

describe('a claim on a printable ASCII code point is honoured on every fast path', () => {
  // The ASCII fast paths answered one column per code unit without asking the plugin, so a
  // claim on `~` held only once a non-ASCII character pushed the string off the fast path.
  const wideTilde = { name: 'wide-tilde', widths: { tilde: { ranges: [[0x7e, 0x7e]] as const, columns: 2, why: 'this font draws a two-column tilde' } } };

  it('in width, alone and beside a non-ASCII character', () => {
    register(wideTilde);
    expect(width('~'), 'the fast path answered the string length').toBe(2);
    expect(width('~é')).toBe(3);
  });

  it('in wrap, which breaks a hard-wrapped run of them at the claimed width', () => {
    expect(wrap('~~', 2, { hard: true })).toBe('~~');
    register(wideTilde);
    expect(wrap('~~', 2, { hard: true })).toBe('~\n~');
  });

  it('in slice, which counts the claimed columns', () => {
    expect(slice('~~', 0, 2)).toBe('~~');
    register(wideTilde);
    expect(slice('~~', 0, 2)).toBe('~');
  });
});

describe('a refused plugin says what is wrong and what to do (R6)', () => {
  it('needs a name', () => {
    expect(problems({ widths: {} })[0]?.code).toBe('E_PLUGIN_SCHEMA');
    expect(() => validate({ widths: {} })).toThrow(PluginError);
  });

  it('refuses a contract it does not speak', () => {
    const [first] = problems({ name: 'x', contract: CONTRACT + 1 });
    expect(first?.code).toBe('E_PLUGIN_CONTRACT');
    expect(first?.fix).toContain(String(CONTRACT));
  });

  it('refuses a range that runs backwards, which would otherwise match nothing and never fire', () => {
    const [first] = problems({ name: 'x', widths: { bad: { ranges: [[0xf8_ff, 0xe0_00]], columns: 2, why: 'typo' } } });
    expect(first?.line).toContain('runs backwards');
  });

  it('refuses a column count outside 0..2', () => {
    expect(problems({ name: 'x', widths: { bad: { ranges: [[1, 2]], columns: 3, why: 'why not' } } })[0]?.line).toContain('columns is 0, 1 or 2');
  });

  it('requires `why`, because a width table with no provenance cannot be audited', () => {
    const [first] = problems({ name: 'x', widths: { bad: { ranges: [[1, 2]], columns: 2 } } });
    expect(first?.line).toContain('why is required');
    expect(first?.fix).toContain('which terminal');
  });

  it('refuses a field the schema does not name, which would otherwise register and be ignored', () => {
    expect(problems({ name: 'x', widths: { bad: { ranges: [[1, 2]], columns: 2, why: 'w', reason: 'typo' } } })).toEqual([
      { code: 'E_PLUGIN_SCHEMA', line: 'widths.bad.reason is not a field of a width override', fix: 'an override has only ranges, columns and why' },
    ]);
  });

  it('ignores every key another package in the family reads', () => {
    expect(problems({ name: 'x', spinners: { dots: {} }, tokens: { error: 'red' }, capabilities: {} })).toEqual([]);
  });
});

describe('an override applies only inside its own ranges', () => {
  it('leaves every code point outside them to the built-in answer', () => {
    register({ name: 'hide-one', widths: { gone: { ranges: [[0xe0_a0, 0xe0_a0]] as const, columns: 0, why: 'this terminal draws nothing there' } } });
    expect(width(NERD)).toBe(0);
    expect(width('é'), 'a code point no range names took the override anyway').toBe(1);
    expect(width('日')).toBe(2);
  });

  it('takes a plugin down when it registers again with no `widths`', () => {
    register(nerdFont);
    register({ name: 'nerd-font' });
    expect(overrides().has('nerd-font')).toBe(false);
    expect(width(NERD)).toBe(1);
  });
});

describe('the document shape is checked before anything inside it (R6)', () => {
  it.each([[null], [[]], ['nerd-font'], [42]])('refuses %j as a plugin, and says what one looks like', (plugin) => {
    expect(problems(plugin)).toEqual([{ code: 'E_PLUGIN_SCHEMA', line: 'a plugin is an object', fix: 'export default { name: "my-widths", widths: { … } }' }]);
  });

  it.each([[null], [[]], ['wide']])('refuses `widths: %j`, and reports the header problems beside it', (widths) => {
    expect(problems({ widths }).map((p) => p.line)).toEqual(['a plugin needs a non-empty `name`', '`widths` is an object keyed by name']);
  });

  it.each([[2], [null], [[[0, 1]]]])('refuses an override that is %j rather than an object', (value) => {
    expect(problems({ name: 'x', widths: { icons: value } })).toEqual([{ code: 'E_PLUGIN_SCHEMA', line: 'widths.icons is not an object', fix: 'each override is { ranges, columns, why }' }]);
  });

  it.each([[[]], [undefined], ['0xE000-0xF8FF']])('refuses `ranges: %j`, which could never fire', (ranges) => {
    expect(problems({ name: 'x', widths: { icons: { ranges, columns: 2, why: 'x' } } }).map((p) => p.line)).toEqual(['widths.icons.ranges is a non-empty array of [low, high] pairs']);
  });
});

/** The problem lines for one override carrying `ranges`, everything else about it valid. */
const lines = (...ranges: unknown[]): string[] => problems({ name: 'x', widths: { r: { ranges, columns: 1, why: 'x' } } }).map((p) => p.line);

describe('each range is checked on its own, and named by its index', () => {
  it('refuses anything but a [low, high] pair', () => {
    expect(lines([1], [1, 2, 3], 5, [0, 1])).toEqual(['widths.r.ranges[0] is not a [low, high] pair', 'widths.r.ranges[1] is not a [low, high] pair', 'widths.r.ranges[2] is not a [low, high] pair']);
  });

  it('refuses a bound that is not an integer, on either side', () => {
    expect(lines([1.5, 2], [1, '2'], [1, 2])).toEqual(['widths.r.ranges[0] has a non-integer bound', 'widths.r.ranges[1] has a non-integer bound']);
  });

  it('refuses a bound outside U+0000..U+10FFFF, and accepts both ends of it', () => {
    expect(lines([-1, 2], [0, 0x11_00_00], [0, 0x10_ff_ff])).toEqual(['widths.r.ranges[0] is outside U+0000..U+10FFFF', 'widths.r.ranges[1] is outside U+0000..U+10FFFF']);
  });
});

/** What `run` threw, or undefined when it returned. */
function thrown(run: () => void): PluginError | undefined {
  try {
    run();
  } catch (caught) {
    return caught as PluginError;
  }
  return undefined;
}

describe('every field is refused with its own line and fix', () => {
  it('refuses an empty name, and throws a PluginError saying so', () => {
    expect(problems({ name: '' })).toEqual([{ code: 'E_PLUGIN_SCHEMA', line: 'a plugin needs a non-empty `name`', fix: 'add `name: "my-widths"` — it is what `linegauge check` and a later registration call it' }]);
    const error = thrown(() => validate({ name: '' }));
    expect(error?.name).toBe('PluginError');
    expect(error?.message).toBe('a plugin needs a non-empty `name`');
    expect(error?.code).toBe('E_PLUGIN_SCHEMA');
  });

  it('speaks contract 1, and says so when refusing another', () => {
    expect(CONTRACT).toBe(1);
    expect(problems({ name: 'x', contract: 1 })).toEqual([]);
    expect(problems({ name: 'x', contract: 2 })).toEqual([{ code: 'E_PLUGIN_CONTRACT', line: 'contract 2 is not 1', fix: 'set `contract: 1`, or drop the field — the family is on one version' }]);
  });

  it.each([[-1], [1.5], [Number.NaN], ['2']])('refuses `columns: %j`', (columns) => {
    expect(problems({ name: 'x', widths: { a: { ranges: [[1, 2]], columns, why: 'x' } } })).toEqual([{ code: 'E_PLUGIN_SCHEMA', line: 'widths.a.columns is 0, 1 or 2', fix: '0 for a zero-width mark, 1 narrow, 2 wide' }]);
  });

  it.each([[0], [2]])('accepts `columns: %j`', (columns) => {
    expect(problems({ name: 'x', widths: { a: { ranges: [[1, 2]], columns, why: 'x' } } })).toEqual([]);
  });

  it('refuses an empty `why`', () => {
    expect(problems({ name: 'x', widths: { a: { ranges: [[1, 2]], columns: 1, why: '' } } })).toEqual([
      {
        code: 'E_PLUGIN_SCHEMA',
        line: 'widths.a.why is required',
        fix: 'say which terminal or font disagrees, and how you measured it — ambiguous width is wrong often enough that the next reader needs the provenance',
      },
    ]);
  });
});
