/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Windows argument escaping — the security boundary of this package.
 *
 * ## Why this file exists at all, stated plainly
 *
 * On Windows a program is not always a program. `npm` is `npm.cmd`, and a `.cmd` file is a
 * batch script: `CreateProcess` will not run one, so **something** has to hand it to
 * `cmd.exe`. The tempting fix is `{ shell: true }`, which this repository has already
 * written once — `packages/burgee/src/shape.test.ts:25` spawns
 * `execFileSync(WINDOWS ? 'npm.cmd' : 'npm', args, { ...options, shell: WINDOWS })`.
 *
 * That fix re-opens command injection. With `shell: true` Node concatenates the arguments
 * into one command line and hands the string to `cmd.exe`, so an argument is no longer an
 * argument: `bellpull & calc` is two commands, and every one of `& | < > ^ " ( ) %` means
 * something to the interpreter. It is safe exactly as long as every argument is a literal the
 * programmer typed, which is a property no library can promise about its caller.
 *
 * `cross-spawn` does not do that, and this is the reason it exists. It spawns `cmd.exe`
 * **itself**, with `windowsVerbatimArguments`, having quoted and escaped every argument so
 * that `cmd.exe` parses them back out as the arguments they were. The escaping is the thing
 * that makes the shell safe to use, and it is why this is a file with tests rather than a
 * boolean.
 *
 * ## The algorithm
 *
 * Two passes, in this order, and the order is load-bearing:
 *
 *  1. **Quote for the C runtime's argv parser** (`CommandLineToArgvW`, described by
 *     qntm's "Everyone quotes command line arguments the wrong way"). The whole argument is
 *     wrapped in `"`; a `"` inside becomes `\"`; a run of *n* backslashes immediately before
 *     a `"` — the one the caller wrote, or the closing one this adds — becomes 2*n*
 *     backslashes, because that parser halves them. Backslashes anywhere else are literal.
 *  2. **Escape for `cmd.exe`'s own tokenizer**, which runs *before* the C runtime sees
 *     anything and does not care about quotes it has not finished reading: each of
 *     ``( ) [ ] ! ^ " ` < > & | ; ,`` and space, `*`, `?` is prefixed with `^`. Then each
 *     `%` is neutralized (below), since a caret does not stop `%VAR%`.
 *
 * Doing (2) first would escape the quotes (1) is about to add, and doing (1) only would
 * leave `&` live inside a quoted string for the tokenizer to find.
 *
 * ## Batch files take a different path
 *
 * A `.bat` or `.cmd` (an npm shim included) forwards its arguments with `%*` or reads them
 * with `"%~1"`, and `cmd.exe` parses that line a second time after the first pass has
 * consumed every caret. Caret escaping cannot survive that (BatBadBut, CVE-2024-24576), so
 * batch arguments are quoted instead, with an inner `"` doubled: quotes keep metacharacters
 * literal in both parses. This is `cross-spawn` 7.1's `escapeBatchArgument`, the same
 * approach Rust took.
 *
 * ## What no escape can fix
 *
 * - `%VAR%` expands inside quotes and after a caret, so each `%` becomes `%%cd:~,%`: an empty
 *   substring of `%cd%` that breaks the variable name apart.
 * - CR and LF end a `cmd.exe` command and have no escape, so they are refused with a
 *   `TypeError` rather than passed through.
 * - `!VAR!` is inert because the shell runs with `/v:off`, not because of anything here.
 *
 * ## Written as a scan, not as a regular expression
 *
 * `cross-spawn` expresses pass (1) as `/(?=(\\+?)?)\1"/g`, a lookahead-and-backreference
 * shape adopted in its PR #160 specifically to stop a crafted argument hanging the process
 * in the regex engine. The hazard is real and the workaround is subtle; a single left-to-
 * right scan has no backtracking to defeat, is linear by construction, and can be read by
 * somebody who has not memorised how JavaScript compiles that lookahead. The two produce
 * the same bytes, and `escape.test.ts` asserts that against the vectors from `cross-spawn`'s
 * own suite plus the injection corpus.
 */

/**
 * Characters `cmd.exe` acts on before any quoting is considered: `cross-spawn` 7.1's set,
 * Rob van der Woude's table without `%`, which a caret does not stop (see `escapePercent`).
 */
const META = new Set(['(', ')', ']', '[', '!', '^', '"', '`', '<', '>', '&', '|', ';', ',', ' ', '*', '?']);

/** Prefix every `cmd.exe` metacharacter with `^`. */
function caretEscape(text: string): string {
  let out = '';
  for (const ch of text) out += META.has(ch) ? `^${ch}` : ch;
  return out;
}

/** CR and LF end the command and cannot be escaped, so a line holding one is refused. */
function assertNoLineBreaks(text: string): void {
  if (/[\r\n]/.test(text)) throw new TypeError('The command and its arguments cannot contain line breaks when executed through cmd.exe');
}

/** `%cd:~,%` expands to nothing, so `%%cd:~,%` leaves a `%` that starts no variable name. */
const escapePercent = (text: string): string => text.replaceAll('%', '%%cd:~,%');

/**
 * Quote for the C runtime's argv parser: a run of backslashes before a `"` (written, or the
 * closing one) is doubled, and the `"` itself becomes `escapedQuote`.
 */
function quoteArgument(text: string, escapedQuote: string): string {
  let quoted = '"';
  let backslashes = 0;
  for (const ch of text) {
    if (ch === '\\') {
      backslashes += 1;
      continue;
    }
    quoted += ch === '"' ? `${'\\'.repeat(backslashes * 2)}${escapedQuote}` : `${'\\'.repeat(backslashes)}${ch}`;
    backslashes = 0;
  }
  // A trailing run sits before the closing quote, so it is doubled too: otherwise `bar\`
  // closes as `"bar\"` and swallows the next argument.
  return `${quoted}${'\\'.repeat(backslashes * 2)}"`;
}

/**
 * Escape a command *name* for `cmd.exe`: quoted, so the name cannot end early at a space,
 * `,`, `;` or `=` and run something else. A name cannot hold `"` (`parse` strips them), and
 * metacharacters are literal inside quotes. Batch files and everything else alike.
 */
export function escapeCommand(command: string): string {
  assertNoLineBreaks(command);
  return `"${escapePercent(command)}"`;
}

/** Escape one argument so `cmd.exe` and then the callee's argv parser give it back unchanged. */
export function escapeArgument(argument: unknown): string {
  const text = `${argument as string}`;
  assertNoLineBreaks(text);
  return escapePercent(caretEscape(quoteArgument(text, '\\"')));
}

/** Escape one argument to a batch file, which parses it twice: quoted, no carets. */
export function escapeBatchArgument(argument: unknown): string {
  const text = `${argument as string}`;
  assertNoLineBreaks(text);
  return escapePercent(quoteArgument(text, '""'));
}

/** A `.bat` or `.cmd`, whose arguments cross `cmd.exe` twice. */
export const isBatchFile = (file: string): boolean => /\.(?:bat|cmd)$/i.test(file);

/** A file Windows can execute directly, so no `cmd.exe` and no escaping are needed. */
export const isDirectlyExecutable = (file: string): boolean => /\.(?:com|exe)$/i.test(file);
