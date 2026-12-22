/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * `linegauge/cli-truncate` — the drop-in path for `cli-truncate` 6 (`graded-override-targets` R5).
 *
 * cli-truncate's default export and its options — `position`, `space`,
 * `preferTruncationOnSpace`, `truncationCharacter` — graded by cli-truncate's own suite in
 * `compat-oracle`. Its arithmetic is cli-truncate's, step for step, because the suite asserts
 * exact strings at every edge: where a middle cut splits an odd budget, when a padded mark
 * gives up its padding, which side of a closing SGR the mark lands on. The measuring and the
 * slicing are linegauge's own `width` and `slice`, each graded level with the incumbent
 * cli-truncate depends on (`string-width`, `slice-ansi`).
 *
 * `linegauge/truncate` stays the family's API. It counts the mark inside the budget and cuts by
 * measured width, which is a different rule at the edges, and other packages depend on it.
 */
import { slice } from './slice.js';
import { strip } from './strip.js';
import { segmenter } from './style.js';
import { width } from './width.js';

/** cli-truncate's options. */
export interface Options {
  /** Which end loses characters. Default `'end'`. */
  readonly position?: 'start' | 'middle' | 'end';
  /** A space between the text and the mark. No effect when the mark is empty. Default `false`. */
  readonly space?: boolean;
  /** Cut at a space within three columns of the break, when there is one. Default `false`. */
  readonly preferTruncationOnSpace?: boolean;
  /** The mark that says something was removed. Default `'…'`. */
  readonly truncationCharacter?: string;
}

const POSITIONS = new Set(['start', 'middle', 'end']);
const ESC = 27;
const LEFT_BRACKET = 91;
const LETTER_M = 109;
const DIGIT_ZERO = 48;
const DIGIT_NINE = 57;
const COLON = 58;
const SEMICOLON = 59;

/**
 * The visible text by terminal column — one entry per column, a wide cluster repeated in each of
 * its own, since only a space and blankness are ever looked for — so a space is found by the column `slice` cuts at. cli-truncate 6.1.1 searched the raw
 * string by UTF-16 index, so an escape or a wide character before the break moved the search off
 * the column it meant; 6.2.0 searches by column, and so does this.
 */
function visibleColumns(text: string): string[] {
  const columns: string[] = [];
  for (const { segment } of segmenter().segment(strip(text))) {
    const cells = width(segment);
    for (let cell = 0; cell < cells; cell += 1) columns.push(segment);
  }
  return columns;
}

/**
 * A space at `wanted`, or within three columns of it in one direction, or `wanted` itself. Since
 * 6.2.1 a space that would leave only blank text does not count, and a right-hand side that
 * already starts at a word stays where it is.
 */
function nearestSpace(columns: readonly string[], wanted: number, right = false): number {
  if (right && columns[wanted - 1] === ' ') return wanted;
  for (let offset = 0; offset <= 3; offset += 1) {
    const at = right ? wanted + offset : wanted - offset;
    if (columns[at] !== ' ') continue;
    const kept = right ? columns.slice(at) : columns.slice(0, at);
    if (kept.join('').trim() !== '') return at;
  }
  return wanted;
}

/**
 * The first column at or after `index` that is not a space, so the text after the mark does
 * not start with one. 6.1.1 `trim()`med the cut instead, which also ate the closing style
 * and the trailing spaces of styled text that plain text kept.
 */
function afterSpaces(columns: readonly string[], index: number): number {
  let at = index;
  while (columns[at] === ' ') at += 1;
  return at;
}

function validate(text: unknown, columns: unknown, position: unknown, mark: unknown): void {
  if (typeof text !== 'string') throw new TypeError(`Expected \`input\` to be a string, got ${typeof text}`);
  if (typeof columns !== 'number') throw new TypeError(`Expected \`columns\` to be a number, got ${typeof columns}`);
  if (!Number.isFinite(columns)) throw new TypeError(`Expected \`columns\` to be a finite number, got ${columns}`);
  if (!POSITIONS.has(position as string)) throw new TypeError(`Expected \`options.position\` to be either \`start\`, \`middle\` or \`end\`, got ${String(position)}`);
  if (typeof mark !== 'string') throw new TypeError(`Expected \`options.truncationCharacter\` to be a string, got ${typeof mark}`);
}

// Stryker disable next-line ConditionalExpression: the bounds are redundant for what reaches here — `codePointAt` answers `undefined` outside the string, and every SGR `slice` writes has only digits, `:` and `;` after its `[`
const isSgrParameter = (code: number | undefined): boolean => code !== undefined && ((code >= DIGIT_ZERO && code <= DIGIT_NINE) || code === COLON || code === SEMICOLON);

/**
 * Where the run of SGR sequences at the start of `string` ends. `string` is what `slice` wrote,
 * and the only CSI `slice` starts with is a whole SGR, so the byte after the parameters is its
 * `m`. No bounds checks: `codePointAt` answers `undefined` past the last code unit, which is
 * neither a parameter nor any of the bytes compared against, so each walk stops there on its own.
 */
function leadingSgrEnd(string: string): number {
  let index = 0;
  while (string.codePointAt(index) === ESC && string.codePointAt(index + 1) === LEFT_BRACKET) {
    // Stryker disable next-line NumericLiteral: starting one later only skips the first parameter byte, and every opener `slice` writes has one there
    index += 2;
    while (isSgrParameter(string.codePointAt(index))) index += 1;
    index += 1;
  }
  return index;
}

/** Where the run of SGR sequences at the end of `string` starts. */
function trailingSgrStart(string: string): number {
  let start = string.length;
  while (string.codePointAt(start - 1) === LETTER_M) {
    let next = start - 2;
    while (isSgrParameter(string.codePointAt(next))) next -= 1;
    if (string.codePointAt(next - 1) !== ESC || string.codePointAt(next) !== LEFT_BRACKET) break;
    start = next - 1;
  }
  return start;
}

/**
 * The mark placed inside the run of styles at `at` — the closing run for an end cut, the opening
 * run for a start cut — so it is drawn in the text's own style.
 */
const markAt = (visible: string, mark: string, at: number): string => visible.slice(0, at) + mark + visible.slice(at);

/** One truncation: the text, its measured width, the budget, and its columns when a space is preferred. */
interface Cut {
  readonly text: string;
  readonly length: number;
  readonly budget: number;
  readonly position: 'start' | 'middle' | 'end';
  readonly cells: readonly string[] | undefined;
}

/** The first `available` columns, or fewer when a space is preferred. */
function leftSide({ text, cells }: Cut, available: number): string {
  return slice(text, 0, cells === undefined ? available : nearestSpace(cells, available));
}

/** The last `available` columns, or fewer when a space is preferred. */
function rightSide({ text, length, cells }: Cut, available: number): string {
  const start = length - available;
  return slice(text, cells === undefined ? start : afterSpaces(cells, nearestSpace(cells, start, true)), length);
}

/** What is kept on each side of the mark, in the `available` columns the mark leaves. */
function sides(cut: Cut, available: number): [left: string, right: string] {
  if (cut.position === 'start') return ['', rightSide(cut, available)];
  if (cut.position === 'end') return [leftSide(cut, available), ''];
  // Half of the whole budget, not of what the mark leaves: the left side takes the odd column.
  const half = Math.min(Math.floor(cut.budget / 2), available);
  return [leftSide(cut, half), rightSide(cut, available - half)];
}

/** The two sides with the mark between them, in the text's own style at a start or an end cut. */
function join(position: Cut['position'], [left, right]: readonly [string, string], mark: string): string {
  if (position === 'start') return markAt(right, mark, leadingSgrEnd(right));
  if (position === 'end') return markAt(left, mark, trailingSgrStart(left));
  return left + mark + right;
}

/** The mark with a space on each side that text is on. */
function pad(position: Cut['position'], mark: string): string {
  if (position === 'start') return `${mark} `;
  if (position === 'end') return ` ${mark}`;
  return ` ${mark} `;
}

/** Truncate `text` to `columns` terminal columns, as cli-truncate does. */
// eslint-disable-next-line import-next/no-default-export -- the incumbent's entry is a default export, and it is the whole point of this file
export default function cliTruncate(text: string, columns: number, options: Options = {}): string {
  const { position = 'end', truncationCharacter: mark = '…' } = options;
  validate(text, columns, position, mark);
  const budget = Math.floor(columns);
  if (budget < 1) return '';
  const length = width(text);
  if (length <= budget) return text;
  const markWidth = width(mark);
  if (markWidth >= budget) return slice(mark, 0, budget);
  const cut: Cut = { text, length, budget, position, cells: options.preferTruncationOnSpace === true ? visibleColumns(text) : undefined };
  if (options.space === true && mark !== '') {
    const padded = pad(position, mark);
    const kept = sides(cut, budget - width(padded));
    // The padding goes when it would leave no visible text: no column left, or a wide character that does not fit.
    if (width(strip(kept.join('')).trim()) > 0) return join(position, kept, padded);
  }
  return join(position, sides(cut, budget - markWidth), mark);
}
