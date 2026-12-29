/**
 * What a failed run says, and with which exit code — kept off the entry point that runs it (U5).
 *
 * `execute.ts` reaches this module through `await import()` from its `catch` and nowhere else,
 * so a run that succeeds never loads a byte of it: the classification table, the refusal
 * lookup, the envelope and the prose all sit in their own chunk, fetched on the path that
 * prints them. The failure path was already asynchronous — `describeFailure` awaited
 * `unknown-option.js` — so moving it here costs a microtask on a run that is about to exit
 * non-zero and nothing on one that is not.
 */
import { ConfigError } from 'seniority/precedence';

import { definedErrors, kindOf } from './error-kinds.js';
import { AuthError, UsageError } from './errors.js';
import { ExitCode, isExitCode, type ExitCode as ExitCodeType } from './exit-code.js';
import { type ActionRequiredSpec, type CommandNode, type Manifest } from './manifest.js';
import { kebab } from './names.js';
import { PluginError } from './plugin.js';
// The failure path's own vocabulary, in this chunk with it: a run that succeeds loads neither (K6).
import { adviceOf } from './root-help.js';
import { plainUnknown, Again, shellLine, singleDashHint, unknownOption } from './unknown-option.js';
import { commandUsage, type Usage, usageText } from './usage.js';

/**
 * parseArgs reports every malformed-argv case with an ERR_PARSE_ARGS_* code. Each one is
 * the caller mistyping something, which is USAGE (2) — never RUNTIME (1), because 1 is
 * the code an agent reads as "the command ran and failed".
 */
function isParseArgsFailure(cause: unknown): boolean {
  if (!(cause instanceof Error)) return false;
  const { code } = cause as Error & { code?: unknown };
  return typeof code === 'string' && code.startsWith('ERR_PARSE_ARGS_');
}

/**
 * An option left without its value, or a yes/no option given one, in burgee's words. Node.js says it two ways: "argument missing"
 * when nothing follows, and "argument is ambiguous" when the next word starts with a dash. Both
 * name the long spelling, so `-u` is answered with `--url` too.
 */
function valueMisuse(message: string): { message: string; hint: string } | undefined {
  // The quote or space Node.js puts before the name leaves one place to start, so a long run of dashes is read once.
  const [, option, tail = ''] = /[' ]--([\w-]+)( <value>' argument missing|=-XYZ'|' does not take an argument)/u.exec(message) ?? [];
  if (option === undefined) return undefined;
  if (tail.startsWith("'")) return { message: `--${option} takes no value`, hint: 'pass it without "="' };
  return { message: `--${option} needs a value`, hint: tail.startsWith('=') ? `pass --${option}=<value>` : `pass --${option} <value>` };
}

/**
 * `ctx.exit(code)` or a harness exit: an E1 code to honour, with nothing to print. A `ctx.exit` with
 * a code outside the contract (a child's 137) leaves RUNTIME, as silent: the program
 * already said what happened, and the command's usage is no help with a run that was killed.
 */
function exitSignal(cause: unknown): ExitCodeType | undefined {
  const code = (cause as { code?: unknown } | null)?.code;
  if (typeof code !== 'number') return undefined;
  if (isExitCode(code)) return code;
  // Known by the message `ctxExit` gives it, not by a marker: the entry point pays no byte for a path only a failure loads.
  return cause instanceof Error && cause.message === `exit ${String(code)}` ? ExitCode.RUNTIME : undefined;
}

export interface Failure {
  code: ExitCodeType;
  /**
   * clispec-conformance R2 — the word the failure is (`usage`, `auth`, a defined error's own),
   * so a consumer branches on a word rather than parsing prose. Set by `describeFailure`.
   */
  kind?: string | undefined;
  message: string;
  hint?: string;
  /** E3 — the exact command or flag to run next, where one exists. Never a guess. */
  fix?: string;
  /** An exit signal: honour the code, print nothing. */
  silent?: boolean;
  /** N11: the caller must act; carried into the envelope with the runnable `next[]`. */
  action?: ActionRequiredSpec;
  /** What the failing command takes, when there is no `fix` to run instead (E3, D-20260930). */
  usage?: Usage;
  /**
   * The line to run instead of reporting, program first: set only when the one thing wrong was how
   * JSON was asked for (`--format json`), so it runs the command as typed (D-20261009-json-asked-is-json).
   */
  again?: string[] | undefined;
}

/**
 * The error classes that name their own exit code — a table rather than a chain of
 * `instanceof`, which is the shape E7 asks for: an author classifies an error and the
 * framework maps it to a stable code.
 *
 * Order is the answer when a class extends another; none of these do today, and `find` takes
 * the first match so the list is the precedence if one ever does. **`AuthError` sits apart from
 * `ConfigError` on purpose**: a missing credential is not a broken config file. `CONFIG` says
 * *fix the runner* and `AUTH` says *get a credential*, which are different actions, and
 * collapsing them is what having one code for everything looks like.
 */
const CLASSIFIED: readonly (readonly [new (...args: never[]) => Error, ExitCodeType])[] = [
  [UsageError, ExitCode.USAGE],
  [AuthError, ExitCode.AUTH],
  [ConfigError, ExitCode.CONFIG],
];

/** The refusals a thrown value may name by string; `RUNTIME` is the default, never a claim. */
// A Map, not an object: `'toString' in {…}` is true, and a thrown `{ code: 'toString' }` must not claim anything.
const NAMED: ReadonlyMap<unknown, ExitCodeType> = new Map([
  ['USAGE', ExitCode.USAGE],
  ['CONFIG', ExitCode.CONFIG],
  ['CANCELLED', ExitCode.CANCELLED],
  ['AUTH', ExitCode.AUTH],
  // agent-lint-conformance R3: the error `globals.js` throws when `--timeout` passes, and one a
  // handler may throw itself on a deadline of its own.
  ['TIMEOUT', ExitCode.TIMEOUT],
]);

function namedCode(cause: unknown): ExitCodeType | undefined {
  return NAMED.get((cause as { code?: unknown } | null | undefined)?.code);
}

/** What went wrong, in words: an Error's message, a refusal object's `message`, or the value itself. */
function messageOf(cause: unknown): string {
  const said = (cause as { message?: unknown } | null | undefined)?.message;
  return typeof said === 'string' ? said : String(cause);
}

/**
 * `hint`, `fix` and `usage` off an error that carries them, and nothing when it does not (E3).
 *
 * parse-refusals R4 — a refusal of dropped input names the words to leave out instead of a line,
 * as `omit`: their places counted from the end of `line`, the whole line as typed. The chunk that
 * threw saw only the command's own words, which are the line's tail; the program and the command
 * in front are here, so the `fix` is that line without them, quoted as every fix line is.
 */
function carried(cause: unknown, line: readonly string[]): { hint?: string; fix?: string; usage?: Usage } {
  // Never nullish here: each caller has already matched `cause` by its class or its `code`.
  const { hint, fix, usage, omit, swap } = cause as { hint?: unknown; fix?: unknown; usage?: unknown; omit?: unknown; swap?: [number, string] };
  return {
    ...(typeof hint === 'string' ? { hint } : {}),
    ...(typeof fix === 'string' ? { fix } : {}),
    ...(Array.isArray(omit) ? { fix: shellLine(line.filter((_, i) => !omit.includes(line.length - i))) } : {}),
    // typed-positionals R3 — one word replaced, at its place from the end: the closest choice, the rounded integer.
    ...(swap ? { fix: shellLine(line.map((word, i) => (line.length - i === swap[0] ? swap[1] : word))) } : {}),
    ...(typeof (usage as Usage | null | undefined)?.command === 'string' ? { usage: usage as Usage } : {}),
  };
}

/**
 * E2/E3 — a usage error never prints a stack, a runtime failure never prints help.
 *
 * `action` is the spec of a `ctx.actionRequired(…)` unwind, which the engine recognises by its
 * own class and hands over; the class stays in `execute.ts` because a handler throws it on the
 * startup path.
 */
export async function describeFailure(cause: unknown, { manifest, argv }: { manifest: Pick<Manifest, 'rootPath' | 'auth'>; argv: readonly string[] }, node: CommandNode | undefined, action: ActionRequiredSpec | undefined): Promise<Failure> {
  const { rootPath: root, auth } = manifest;
  // The line as typed, program first: a fix that corrects an option names the whole line.
  const failure = await classify(cause, [...root, ...argv], node, action);
  // R2 — every failure has a kind: a defined error's own, else the contract's word for its code.
  failure.kind ??= kindOf(failure.code) as string;
  // agent-lint-conformance R8 — a credential refused with no hint of its own is told the variable
  // the program declared in `auth`: the recovery an agent can perform without a person.
  if (failure.code === ExitCode.AUTH && auth !== undefined) failure.hint ??= adviceOf('AUTH', { auth });
  // A line to run instead is argv, without the program in front (D-20261009-json-asked-is-json).
  if (failure.again) failure.again = failure.again.slice(root.length);
  // D-20260930 — a failure with nothing to run next says what the command takes: its usage
  // line and options, so the recovery is in the refusal and not one `--help` away. Only for
  // the two codes that mean *the command* (USAGE: how it was typed; RUNTIME: what it did), and
  // only on a command that runs — a group's words come from `surfaces.js` with the error.
  const teaches = failure.fix === undefined && failure.usage === undefined && failure.silent !== true && (failure.code === ExitCode.USAGE || failure.code === ExitCode.RUNTIME);
  return teaches && node?.run !== undefined ? { ...failure, usage: commandUsage(node) } : failure;
}

async function classify(cause: unknown, argv: string[], node: CommandNode | undefined, action: ActionRequiredSpec | undefined): Promise<Failure> {
  if (cause instanceof Again) return { code: ExitCode.USAGE, message: '', again: cause.again };
  const signal = exitSignal(cause);
  if (signal !== undefined) return { code: signal, message: '', silent: true };
  const message = messageOf(cause);
  if (action !== undefined) return { code: ExitCode.CANCELLED, message, action, ...(action.hint === undefined ? {} : { hint: action.hint }) };
  const named = CLASSIFIED.find(([Class]) => cause instanceof Class);
  if (named !== undefined) return { code: named[1], message, ...carried(cause, argv) };
  // E7 — an author's own class, from `defineError`: its declared code, read off
  // `Symbol.for('burgee.exitCode')` on the instance's class (or a parent — statics inherit), and
  // rendered like the built-in ones. By symbol, not by import: the engine never loads
  // `define-error.js`, so a program that defines no error pays for this read and nothing else.
  const own = (cause as { constructor?: Record<symbol, unknown> } | null | undefined)?.constructor?.[Symbol.for('burgee.exitCode')];
  // clispec-conformance R2 — and its kind, the one `--schema` lists for that code. Read on this
  // path, which is already a failure's: `error-kinds.js` settles every defined class's kind.
  if (typeof own === 'number') return { code: own as ExitCodeType, kind: definedErrors().find((row) => row.exit_code === own)?.kind, message, ...carried(cause, argv) };
  // P2 / P3 / D-120 — a refusal that names its contract code by string (`code: 'USAGE'`,
  // `'CANCELLED'`, …) leaves with that code. It is how caique's prompt verdicts reach an exit
  // status with no dependency edge between the two packages: caique returns
  // `{ code, message, fix }`, the handler throws it, and nothing here imports caique.
  // localised-human-surfaces R4 — a locale pack refused where it is first used. What is wrong is
  // the program's setup and not the command typed, which is CONFIG's sentence; the family's code
  // leads the message and its fix is the hint, so the refusal reads as it does in `burgee check`.
  if (cause instanceof PluginError) return { code: ExitCode.CONFIG, message: `${cause.code} ${message}`, hint: cause.fix };
  const byName = namedCode(cause);
  if (byName !== undefined) return { code: byName, message, ...carried(cause, argv) };
  if (isParseArgsFailure(cause)) {
    const dash = singleDashHint(argv);
    const value = valueMisuse(message);
    if (dash !== undefined) return { code: ExitCode.USAGE, message: plainUnknown(message), ...value, hint: dash };
    if (value !== undefined) return { code: ExitCode.USAGE, ...value };
    // The flags as typed, not the canonical keys: `fix` is run verbatim, and `--dryRun` is refused.
    const better = unknownOption(cause, Object.keys(node?.options ?? {}).map(kebab), argv);
    return { code: ExitCode.USAGE, message, hint: 'run --help to see the available options', ...better };
  }
  // Anything else is RUNTIME, and keeps the `hint` and `fix` it carries: a handler that knows the
  // one line to run next throws `Object.assign(new Error(message), { fix })` and the caller gets
  // that line instead of the usage block, as a UsageError's or a defined error's would. Before,
  // only a class that claimed a code could carry one, and RUNTIME is the code no class can claim.
  return { code: ExitCode.RUNTIME, message, ...carried(Object(cause), argv) };
}

function textFailure(failure: Failure, say: (english: string) => string): string {
  const hint = failure.hint === undefined ? '' : `hint: ${say(failure.hint)}\n`;
  const fix = failure.fix === undefined ? '' : `fix: ${failure.fix}\n`;
  if (failure.action !== undefined) {
    // Always a list by here: `failureText` has already made each one runnable.
    const next = (failure.action.next as NonNullable<ActionRequiredSpec['next']>).map((n) => `  ${n.command}    ${n.when}\n`).join('');
    return `action required (${failure.action.reason}): ${failure.message}\n${next === '' ? '' : `next:\n${next}`}${hint}`;
  }
  return `error: ${say(failure.message)}\n${hint}${fix}${failure.usage === undefined ? '' : usageText(failure.usage, say)}`;
}

/** The `next[]` commands as the caller can run them: the program in front, the caller's own `--json` carried (N11). */
function runnableNext(manifest: Manifest, spec: ActionRequiredSpec, json: boolean): { command: string; when: string }[] {
  const program = manifest.rootPath.join(' ');
  return (spec.next ?? []).map((n) => ({ command: `${program} ${n.command}${json && !n.command.includes('--json') ? ' --json' : ''}`, when: n.when }));
}

/**
 * What a described failure prints: under `--json` the envelope, for stdout; otherwise the prose,
 * for stderr. The caller picks the stream by the same `json` it passes here (O1, D-140).
 */
function failureText(failure: Failure, manifest: Manifest, json: boolean, say: (english: string) => string): string {
  if (failure.action !== undefined) {
    const next = runnableNext(manifest, failure.action, json);
    const rendered: Failure = { ...failure, action: { ...failure.action, next } };
    const body = { ok: false, status: 'action_required', reason: failure.action.reason, message: failure.message, next, hint: failure.hint, error: { kind: failure.kind, code: failure.code, message: failure.message } };
    return json ? `${JSON.stringify(body)}\n` : textFailure(rendered, say);
  }
  // E3 — `fix` beside `hint`: the exact flag or command, omitted rather than guessed.
  const body = { kind: failure.kind, code: failure.code, message: failure.message, hint: failure.hint, fix: failure.fix, usage: failure.usage };
  return json ? `${JSON.stringify({ ok: false, error: body })}\n` : textFailure(failure, say);
}

/**
 * `localised-human-surfaces` R2 — the prose's language: the identity unless a registered plugin
 * carries `locales`, so a program with no pack never loads `locale.js` or the catalog. Asked of
 * the prose only: the envelope and the stderr error line below are machine surfaces and are
 * written in the base language whatever the locale (R3).
 *
 * A pack that cannot be rendered is refused where it is first used (R4); here, already inside a
 * failure, the refusal would replace the error the caller needs, so the prose stays English and
 * help — where a refused pack is reported — says why.
 */
async function sayFor(manifest: Manifest, json: boolean, io: { env: Record<string, string | undefined>; locale?: string | undefined }): Promise<(english: string) => string> {
  if (json || !manifest.plugins.some((p) => 'locales' in p)) return String;
  try {
    return (await import('./locale.js')).localiserFor(manifest, io)?.say ?? String;
  } catch {
    return String;
  }
}

/**
 * clispec-conformance R6 — a failure, written. The description goes where O1 puts it (the
 * envelope on stdout under `--json`, prose on stderr otherwise), and then, unless stderr is a
 * terminal a person reads, one line on stderr: `{"error":{"kind","code","message"}}`. Last, so
 * a reader taking stderr's last line gets it (clispec's "Structured errors", cli-agent-lint's
 * SD-1). Under `--json` it is written although stdout already has the envelope: the envelope is
 * the published payload (O1, D-140) and stays exactly as it was, and a reader of stderr alone
 * is the reader both checkers model. A stream that does not say it is a terminal is not one:
 * Node leaves `isTTY` undefined on a pipe.
 */
export async function reportFailure(
  failure: Failure,
  manifest: Manifest,
  json: boolean,
  io: { out: { write: (s: string) => unknown }; err: { write: (s: string) => unknown; isTTY?: boolean }; env: Record<string, string | undefined>; locale?: string | undefined },
): Promise<void> {
  (json ? io.out : io.err).write(failureText(failure, manifest, json, await sayFor(manifest, json, io)));
  if (json || io.err.isTTY !== true) io.err.write(`${JSON.stringify({ error: { kind: failure.kind, code: failure.code, message: failure.message } })}\n`);
}
