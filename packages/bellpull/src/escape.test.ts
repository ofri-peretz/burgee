/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * The injection suite. This is the one file in this package where a failure is a
 * vulnerability rather than a bug.
 *
 * ## How Windows escaping is tested from a Mac
 *
 * `escape.ts` exists for a platform this repository's CI does not run, so "it passed on
 * Windows" is not available as evidence and "it looks right" is not evidence at all. What is
 * available is that both of the parsers involved are **specified**, so both can be
 * simulated, and the escaping can be checked by round-trip:
 *
 *     argument → escapeArgument → [cmd.exe tokenizer] → [CommandLineToArgvW] → argument
 *
 * {@link cmdTokenize} and {@link argvParse} below are those two parsers, written from their
 * documented rules and not from `escape.ts`. If the round-trip returns what went in, the
 * argument survived both interpreters intact, which is the entire claim. If it returns
 * anything else — including *more than one* argument — that is an injection.
 *
 * ## Proving the check fails on the unfixed state
 *
 * `naiveQuote` is the fix a reader reaches for first and the one this repository already
 * wrote: wrap it in quotes, or hand the line to a shell. Every vector below is asserted to
 * **break** under it before it is asserted to survive under `escapeArgument`, so the test is
 * known to be able to fail rather than assumed to be.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { discard } from './__fixtures__/scratch-dir.js';
import { escapeArgument, escapeBatchArgument, escapeCommand, isBatchFile, isDirectlyExecutable } from './escape.js';
import { run } from './run.js';
import { type Runtime } from './runtime.js';

const WINDOWS = process.platform === 'win32';

/**
 * `cmd.exe`'s `%VAR%` expansion, which runs before carets mean anything, so `^%PATH^%` still
 * expands. `%cd:~,%` (an empty substring of `%cd%`) expands to nothing; a `%` that closes an
 * empty name is literal; any other `%NAME%` is an expansion, reported as live.
 */
function expandPercent(line: string, live: string[]): string {
  let text = '';
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] !== '%') {
      text += line[i];
    } else if (line.startsWith('%cd:~,%', i)) {
      i += 6;
    } else {
      const close = line.indexOf('%', i + 1);
      if (close > i + 1 && !line.startsWith('%cd:~,%', close)) live.push('%');
      text += '%';
    }
  }
  return text;
}

/**
 * `cmd.exe`'s tokenizer, which runs after `%` expansion and knows nothing about quotes.
 *
 * Its rule for our purposes is one line: `^` escapes the next character, and every other
 * character is passed through — including the ones that would otherwise redirect, pipe or
 * separate commands. A `&` that is still live after this step is a command separator.
 */
function cmdTokenize(input: string): { text: string; live: string[] } {
  const SPECIAL = new Set(['&', '|', '<', '>', '(', ')', '!', '^', '"', ',', ';', ' ']);
  let text = '';
  const live: string[] = [];
  const line = expandPercent(input, live);
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] as string;
    if (ch === '^') {
      // Escaped: the next character is data, whatever it is.
      i += 1;
      if (i < line.length) text += line[i];
      continue;
    }
    // Unescaped and special: cmd.exe would act on it. Quotes do not protect it here,
    // because this pass happens before anything is treated as a quoted string.
    if (SPECIAL.has(ch) && ch !== '"' && ch !== ' ') live.push(ch);
    text += ch;
  }
  return { text, live };
}

/**
 * `CommandLineToArgvW`, the parser every C-runtime program uses to turn one command line
 * back into an argv array. Microsoft's documented rules, and qntm's write-up of them:
 *
 *  - `"` toggles in/out of a quoted run and is not itself literal;
 *  - `2n` backslashes before a `"` are `n` backslashes and the quote toggles;
 *  - `2n+1` backslashes before a `"` are `n` backslashes and a **literal** quote;
 *  - backslashes not before a quote are literal;
 *  - whitespace outside quotes separates arguments.
 */
interface ArgvState {
  out: string[];
  current: string;
  quoted: boolean;
  started: boolean;
  backslashes: number;
}

/** Emit `n` or `n/2` backslashes, depending on whether a quote follows them. */
function flushBackslashes(state: ArgvState, halve: boolean): void {
  state.current += '\\'.repeat(halve ? Math.floor(state.backslashes / 2) : state.backslashes);
  state.backslashes = 0;
}

/** A quote: `2n` backslashes toggle it, `2n+1` make it literal. */
function takeQuote(state: ArgvState): void {
  const odd = state.backslashes % 2 === 1;
  flushBackslashes(state, true);
  state.started = true;
  if (odd) state.current += '"';
  else state.quoted = !state.quoted;
}

/** Unquoted whitespace ends the argument. */
function takeSeparator(state: ArgvState): void {
  if (state.started) state.out.push(state.current);
  state.current = '';
  state.started = false;
}

function argvParse(line: string): string[] {
  const state: ArgvState = { out: [], current: '', quoted: false, started: false, backslashes: 0 };

  for (const ch of line) {
    if (ch === '\\') {
      state.backslashes += 1;
      state.started = true;
      continue;
    }
    if (ch === '"') {
      takeQuote(state);
      continue;
    }
    flushBackslashes(state, false);
    if ((ch === ' ' || ch === '\t') && !state.quoted) {
      takeSeparator(state);
      continue;
    }
    state.started = true;
    state.current += ch;
  }
  flushBackslashes(state, false);
  if (state.started) state.out.push(state.current);
  return state.out;
}

/** The whole trip: what a callee's `argv` would hold, and what `cmd.exe` acted on. */
function roundTrip(argument: string): { argv: string[]; live: string[] } {
  const escaped = escapeArgument(argument);
  const { text, live } = cmdTokenize(escaped);
  return { argv: argvParse(text), live };
}

/**
 * The unfixed state: quote it and hope. This is what `shell: true` amounts to once Node has
 * joined the arguments into a command line, and it is the approach
 * `packages/burgee/src/shape.test.ts:25` currently takes for `npm.cmd`.
 */
const naiveQuote = (argument: string): string => `"${argument}"`;

function naiveRoundTrip(argument: string): { argv: string[]; live: string[] } {
  const { text, live } = cmdTokenize(naiveQuote(argument));
  return { argv: argvParse(text), live };
}

/**
 * The corpus. The first group is `cross-spawn`'s own
 * `should handle arguments with shell special chars`; the rest are the injection cases the
 * brief names — `&`, `|`, `"`, `^`, a newline — plus the backslash cases that are the
 * classic way to break out of a naive quoting scheme.
 */
const VECTORS: Record<string, string> = {
  'command separator': 'foo & calc',
  'background separator': 'foo && calc',
  pipe: 'foo | calc',
  'pipe inside quotes': '"foo|bar>baz"',
  'nested pipes and parens': '"(foo|bar>baz|foz)"',
  redirect: 'foo > owned.txt',
  'caret escape': 'foo ^& calc',
  'double caret': 'foo ^^& calc',
  'bare quote': 'say "hi"',
  'quote then separator': 'foo" & calc & "bar',
  'trailing backslash': 'bar\\',
  'trailing backslashes': 'bar\\\\\\',
  'backslash quote': 'a\\"b',
  'backslashes before quote': 'a\\\\\\"b',
  'escape the closing quote': 'foo\\',
  'delayed expansion': 'foo !PATH! bar',
  'env expansion': '%PATH%',
  'for loop': 'foo %%i calc',
  parens: '()',
  brackets: '[]',
  'percent bang': '%!',
  'caret lt': '^<',
  'gt amp': '>&',
  'pipe semi': '|;',
  'comma space': ', ',
  'bang eq': '!=',
  'escaped star': '\\*',
  'quoted f': '"f"',
  'question dot': '?.',
  'eq backtick': '=`',
  'single quote': "'",
  'backslash quote pair': '\\"',
  'unicode with spaces': 'André Cruz',
  empty: '',
  'just a space': ' ',
};

describe('escapeArgument survives cmd.exe and then the argv parser', () => {
  it.each(Object.entries(VECTORS))('%s: comes back as exactly one argument, unchanged', (_name, argument) => {
    const { argv, live } = roundTrip(argument);
    // One argument in, one argument out. Two would mean the separator split it.
    expect(argv).toEqual([argument]);
    // Nothing reached cmd.exe as a live metacharacter, so nothing could be acted on.
    expect(live).toEqual([]);
  });
});

/**
 * The bytes, for the metacharacters the round trip above cannot see.
 *
 * `[`, `]`, `` ` ``, `*` and `?` do nothing to this file's model of `cmd.exe` or the argv
 * parser, so a set that forgot them would still round-trip. A drop-in has to give the same
 * command line, so the expected strings are `cross-spawn` 7.1.2's own output for these inputs
 * (`lib/util/escape.js`: `command`, `argument`, `batchArgument`).
 */
const CROSS_SPAWN_BYTES: [string, string, string, string][] = [
  ['[a]`*?', '"[a]`*?"', '^"^[a^]^`^*^?^"', '"[a]`*?"'],
  ['foo & calc', '"foo & calc"', '^"foo^ ^&^ calc^"', '"foo & calc"'],
  ['%PATH%', '"%%cd:~,%PATH%%cd:~,%"', '^"%%cd:~,%PATH%%cd:~,%^"', '"%%cd:~,%PATH%%cd:~,%"'],
  ['bar\\', '"bar\\"', '^"bar\\\\^"', '"bar\\\\"'],
  ['a"b', '"a"b"', '^"a\\^"b^"', '"a""b"'],
];

describe('the escapers give cross-spawn 7.1.2’s bytes', () => {
  it.each(CROSS_SPAWN_BYTES)('%j', (input, command, argument, batchArgument) => {
    expect(escapeCommand(input)).toBe(command);
    expect(escapeArgument(input)).toBe(argument);
    expect(escapeBatchArgument(input)).toBe(batchArgument);
  });
});

describe('which files take which path', () => {
  it.each([
    ['C:\\p\\node_modules\\.bin\\x.cmd', true],
    ['C:\\tools\\x.BAT', true],
    // A backup sitting beside a batch file is not one; the extension has to end the name.
    ['C:\\p\\x.cmd.bak', false],
    ['C:\\p\\tools\\x.exe', false],
  ])('isBatchFile(%j) is %s', (file, expected) => {
    expect(isBatchFile(file)).toBe(expected);
  });

  it.each([
    ['C:\\tools\\node.exe', true],
    ['C:\\tools\\fmt.COM', true],
    // A directory named like an image does not make the file in it one.
    ['C:\\a.com\\tool.cmd', false],
    ['C:\\a.exe.cmd', false],
  ])('isDirectlyExecutable(%j) is %s', (file, expected) => {
    expect(isDirectlyExecutable(file)).toBe(expected);
  });
});

/**
 * The half that proves the assertions above can fail.
 *
 * Not every vector breaks under naive quoting — `()` and `[]` are harmless to the argv
 * parser, and asserting that they break would be asserting something false. What is asserted
 * is that the vectors *that carry an attack* break, and that the set is not empty.
 */
describe('the naive fix — quote it and hand it to a shell — is broken on these', () => {
  const DANGEROUS = [
    'command separator',
    'background separator',
    'pipe',
    'redirect',
    'quote then separator',
    'trailing backslash',
    'delayed expansion',
    'env expansion',
  ];
  it.each(DANGEROUS)('%s: naive quoting lets it through, escapeArgument does not', (name) => {
    const argument = VECTORS[name] as string;
    const naive = naiveRoundTrip(argument);
    const safe = roundTrip(argument);

    // The naive form either hands cmd.exe a live metacharacter or loses the argument's
    // shape. At least one of the two, or this vector is not dangerous and does not belong
    // in this list.
    const naiveIsBroken = naive.live.length > 0 || JSON.stringify(naive.argv) !== JSON.stringify([argument]);
    expect(naiveIsBroken, `${name} is in DANGEROUS but naive quoting handles it — remove it or the list is lying`).toBe(true);

    expect(safe.live).toEqual([]);
    expect(safe.argv).toEqual([argument]);
  });

  it('is not an empty list, so the contrast above is a real one', () => {
    expect(DANGEROUS.length).toBeGreaterThan(0);
  });
});

/**
 * CR and LF end a `cmd.exe` command line and no escape survives them, so the escapers refuse
 * them, as `cross-spawn` 7.1 does. On POSIX, where `run()` passes an argv array to `execve`,
 * a newline is not special at all and the suite below proves it.
 */
describe('CR and LF are refused on the way into cmd.exe', () => {
  const message = 'The command and its arguments cannot contain line breaks when executed through cmd.exe';
  it.each(['foo\ncalc', 'foo\rcalc'])('%j', (text) => {
    expect(() => escapeArgument(text)).toThrow(new TypeError(message));
    expect(() => escapeBatchArgument(text)).toThrow(new TypeError(message));
    expect(() => escapeCommand(text)).toThrow(new TypeError(message));
  });
});

describe('escapeCommand', () => {
  it('quotes the name, so it cannot end early at a space or a metacharacter', () => {
    expect(escapeCommand('C:\\Program Files\\node.exe')).toBe('"C:\\Program Files\\node.exe"');
    expect(cmdTokenize(escapeCommand('%COMSPEC%')).live).toEqual([]);
  });
});

/**
 * `cmd.exe` with quotes: metacharacters inside a quoted run are literal, outside it `^`
 * escapes and specials are live. A batch file's `%*` puts its arguments through this twice.
 */
function cmdQuotedTokenize(input: string, expand = true): { text: string; live: string[] } {
  const live: string[] = [];
  // `%*` is substituted in the expansion phase, so what it inserts is not expanded again.
  const line = expand ? expandPercent(input, live) : input;
  let text = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] as string;
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '^') {
      i += 1;
      text += line[i] ?? '';
      continue;
    } else if (!quoted && '&|<>()'.includes(ch)) live.push(ch);
    text += ch;
  }
  return { text, live };
}

describe('a batch argument survives both of cmd.exe’s parses (BatBadBut)', () => {
  it.each(['foo & calc', '"(foo|bar>baz|foz)"', 'bar\\', 'x" & calc & "', '%PATH%', '"&calc'])('%j', (argument) => {
    const once = cmdQuotedTokenize(escapeBatchArgument(argument));
    expect(once.live).toEqual([]);
    expect(cmdQuotedTokenize(once.text, false).live).toEqual([]);
  });

  it('the caret escaping is what breaks there, so the check can fail', () => {
    // Carets are consumed by the first parse; the second sees a live `&`.
    const once = cmdQuotedTokenize(escapeArgument('x" & calc & "'));
    expect(once.live).toEqual([]);
    expect(cmdQuotedTokenize(once.text, false).live).not.toEqual([]);
  });
});

/**
 * The argv array is the boundary, and a shell removes it — on **both** platforms.
 *
 * `spawn` without a shell takes an argv array straight to `execve` on POSIX, and on Windows
 * `escapeArgument` plus `windowsVerbatimArguments` rebuilds that array on the far side of
 * `cmd.exe`. Either way the argument is data. With `shell: true` it is text in a command
 * line, and this suite runs the injection to show that — because a default is only
 * load-bearing if the thing it refuses is actually exploitable.
 *
 * ## The half that used to be a lie on Windows
 *
 * This block was titled *"on POSIX the argv array is the boundary"* and ran unconditionally.
 * Its injection vector was `x; touch <marker>`, and on Windows there is no `touch` and `;`
 * is not a command separator, so the injection could not fire and the marker was never
 * created — `expected false to be true`. The claim was not wrong, it was untested: the shell
 * being demonstrated was `/bin/sh` and the runner was `cmd.exe`.
 *
 * A skip would have been the cheap fix. Windows escaping is the half of this package with no
 * end-to-end coverage at all, so the vector is written for each platform's own shell instead
 * and the claim is now graded on both.
 */
describe('the argv array is the boundary, and a shell removes it', () => {
  let dir: string;
  let echo: string;
  let marker: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'bellpull-escape-'));
    echo = join(dir, 'echo-argv.mjs');
    marker = join(dir, 'OWNED');
    writeFileSync(echo, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
    chmodSync(echo, 0o755);
  });

  afterAll(() => discard(dir));

  /**
   * Vectors that mean something to the platform's own interpreter.
   *
   * `;` and `$(…)` are `sh`; `&` and `%…%` are `cmd.exe`. A vector that is inert in the shell
   * under test proves nothing about it, which is the trap this block just fell into.
   */
  const VERBATIM = WINDOWS
    ? ['foo & calc', 'foo | calc', 'foo > owned.txt', '%PATH%', 'foo^& calc', 'a"b', '*']
    : ['foo & calc', 'foo | calc', 'foo; calc', '$(calc)', '`calc`', 'foo\ncalc', "it's", 'a"b', '*'];

  it.each(VERBATIM)('%j arrives verbatim through an argv array', (argument) => {
    const out = execFileSync(process.execPath, [echo, argument], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([argument]);
  });

  it('the same argument through a shell executes the injected command — which is why shell is off by default', () => {
    // `shell: true` is the unfixed state. This does not assert that bellpull is safe; it
    // asserts that the thing bellpull refuses to do by default is exploitable, so the default
    // is load-bearing rather than a preference.
    //
    // `&` separates commands for `cmd.exe` as `;` does for `sh`, and `type nul >` is how a
    // batch line creates an empty file where POSIX would reach for `touch`.
    const injected = WINDOWS ? `x & type nul > "${marker}"` : `x; touch ${marker}`;
    execFileSync(`"${process.execPath}" "${echo}"`, [injected], { shell: true, encoding: 'utf8' });
    expect(existsSync(marker), 'shell: true executed the injected command — this is the behaviour bellpull declines').toBe(true);
  });
});

/**
 * The same claim, end to end, through the path this package exists for: a `.cmd` on Windows.
 *
 * Everything above models `cmd.exe` and `CommandLineToArgvW` in TypeScript, which is the best
 * a Mac can do and is explicitly *not* evidence that the real interpreters agree. This block
 * is that evidence, and it can only ever run on a Windows runner.
 *
 * The fixture is a `node_modules/.bin/*.cmd` shim on purpose. That is the shape npm actually
 * installs, it forwards with `%*`, and a batch line is re-parsed by `cmd.exe` *after*
 * parameter substitution — which is precisely why `escapeArgument`'s caret pass runs twice
 * for this path and once for everything else. `isCmdShim` is the predicate that decides, and
 * until a Windows runner existed nothing had ever executed either branch of it.
 *
 * If this block is red, the finding is real and belongs in `issues.md`: it would mean the
 * single/double escaping split is wrong for the shape the whole npm ecosystem ships. That is
 * worth more than a green skip, which is why it is written rather than guarded away.
 */
/**
 * An environment with **exactly one** key spelling `PATH`.
 *
 * Windows environment variables are case-insensitive and a JavaScript object's keys are not.
 * `{ ...process.env, Path: … }` therefore produces two entries whenever the runner spelled it
 * `PATH`, and the two halves of a spawn then read different ones: `pathKey` walks the keys in
 * reverse and takes the override, while the environment block handed to the child is built by
 * libuv, which uppercases and de-duplicates on its own terms. The parent resolves against one
 * `PATH` and the child searches the other.
 *
 * That is not a hypothesis. It is what the first version of the block below did, and the
 * symptom was `cmd.exe` reporting `'echo-argv' is not recognized` — bellpull had found the
 * shim (or `run()` would have rejected with `NotFoundError` before spawning anything) and
 * `cmd.exe`, searching the environment it was actually given, had not.
 *
 * `matrix.test.ts` builds its fixture environment this way for this reason. Not reusing it
 * here is the whole of the defect.
 */
function envWithPathPrefix(prefix: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(process.env)) if (key.toUpperCase() !== 'PATH') env[key] = value;
  env[WINDOWS ? 'Path' : 'PATH'] = `${prefix}${delimiter}${process.env['PATH'] ?? ''}`;
  return env;
}

/**
 * The lock for the paragraph above, and it runs on every platform.
 *
 * The bug it catches is Windows-only in its *effect*, but "this object has two keys that mean
 * the same variable" is a fact about the object, checkable anywhere. A fixture defect that can
 * only be caught on the platform it breaks is a fixture defect that gets rediscovered.
 */
describe('a fixture environment is unambiguous about PATH', () => {
  it('carries exactly one key that spells PATH, whatever case the platform used', () => {
    const keys = Object.keys(envWithPathPrefix('/somewhere')).filter((key) => key.toUpperCase() === 'PATH');
    expect(keys, 'two keys differing only in case make the parent and the child read different PATHs').toHaveLength(1);
  });

  it('is what a naive spread does not give you', () => {
    // The unfixed state, asserted so the check above is known to be able to fail. On a
    // platform that spells it `PATH` this spread yields `PATH` and `Path` both; on one that
    // spells it `Path` the override collides and there is only one. Either way the naive form
    // is a coin toss about the runner, which is what makes it wrong.
    const naive = { ...process.env, Path: '/somewhere' };
    const keys = Object.keys(naive).filter((key) => key.toUpperCase() === 'PATH');
    expect(keys.length, 'the naive spread is only ever safe by luck').toBeGreaterThanOrEqual(1);
    if (!WINDOWS) expect(keys).toEqual(['PATH', 'Path']);
  });
});

/**
 * The same claim, end to end, through the path this package exists for: a `.cmd` on Windows.
 *
 * Everything above models `cmd.exe` and `CommandLineToArgvW` in TypeScript, which is the best
 * a Mac can do and is explicitly *not* evidence that the real interpreters agree. This block
 * is that evidence, and it can only ever run on a Windows runner.
 *
 * The fixture is a `node_modules/.bin/*.cmd` shim on purpose. That is the shape npm installs,
 * it forwards with `%*`, and a batch line is re-parsed by `cmd.exe` *after* parameter
 * substitution — which is why `escapeArgument`'s caret pass runs twice for this path and once
 * for everything else. `isCmdShim` is the predicate that decides, and until a Windows runner
 * existed nothing had ever executed either branch of it.
 *
 * ## Two variables, separated, after confounding them cost a CI round
 *
 * The first version invoked the shim **by bare name** and put its directory on `PATH`. That
 * made one case depend on two things at once: whether the escaping survives two interpreters,
 * and whether the child received the `PATH` the parent resolved against. The second failed, and
 * the resulting `'echo-argv' is not recognized` said nothing about the first.
 *
 * So the escaping claim is now made **by path**, which is how `cross-spawn`'s own suite makes
 * it — `should double escape when executing node_modules/.bin/<file>.cmd` spawns
 * `${__dirname}/fixtures/node_modules/.bin/echo-cmd-shim`, a path with the extension left to
 * `PATHEXT`, and never a `PATH` lookup. No environment is overridden, so nothing but the
 * escaping can fail. The `PATH` round trip keeps its own case, which asserts what bellpull
 * resolved *before* it asserts what came back, so the next failure of this kind names its own
 * half.
 */
describe.runIf(WINDOWS)('a hostile argument through a real cmd-shim on Windows', () => {
  let dir: string;
  let bin: string;
  let shim: string;
  let marker: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'bellpull-cmdshim-'));
    bin = join(dir, 'node_modules', '.bin');
    // Named without the extension, as `cross-spawn`'s own case names it: supplying `.cmd` is
    // `PATHEXT`'s job and leaving it out keeps that half in the test.
    shim = join(bin, 'echo-argv');
    marker = join(dir, 'OWNED');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'echo-argv.mjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
    // What npm writes: a batch file that re-invokes the interpreter and forwards `%*`.
    writeFileSync(join(bin, 'echo-argv.cmd'), '@echo off\r\nnode "%~dp0echo-argv.mjs" %*\r\n');
  });

  afterAll(() => discard(dir));

  /** No override at all: the ambient environment, which is unambiguous by construction. */
  const plain = (): Runtime => ({ platform: process.platform, env: { ...process.env }, cwd: dir });

  describe('named by path, so only the escaping is under test', () => {
    it.each(['foo & calc', '"(foo|bar>baz|foz)"', 'bar\\', '%PATH%', 'a b'])('%j survives two interpreters and comes back as one argument', async (argument) => {
      const result = await run(shim, [argument], { runtime: plain(), timeout: 30_000 });
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout)).toEqual([argument]);
    }, 60_000);

    it('an argument that would create a file does not create it', async () => {
      const injected = `x & type nul > "${marker}"`;
      const result = await run(shim, [injected], { runtime: plain(), timeout: 30_000 });
      expect(JSON.parse(result.stdout)).toEqual([injected]);
      expect(existsSync(marker), 'the injected command ran — escapeArgument did not hold across the shim').toBe(false);
    }, 60_000);
  });

  describe('named on PATH, which is the npm-script shape', () => {
    it('resolves the shim and runs the file it resolved', async () => {
      const result = await run('echo-argv', ['plain'], { runtime: { platform: process.platform, env: envWithPathPrefix(bin), cwd: dir }, timeout: 30_000 });

      // Asserted first, and deliberately: this is what bellpull *resolved*. If it holds the
      // `.cmd` and the run still failed, resolution was right and the child's environment was
      // wrong — which is the one thing the previous version of this block could not tell you.
      expect(result.executable?.path.toLowerCase()).toBe(`${shim}.cmd`.toLowerCase());
      expect(result.executable?.from.toLowerCase()).toBe(bin.toLowerCase());
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout)).toEqual(['plain']);
    }, 60_000);
  });
});

