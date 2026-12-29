/**
 * The manifest — the one thing every surface is a projection of.
 *
 * Commands reach it through a façade (`burgee/commander`, `burgee/yargs`) or
 * natively, and it does not record which. That is the whole reason a plugin
 * written once works on every rung of the adoption ladder (J7, J8).
 *
 * The plugin *shape* and its refusals live in `./plugin.js`, which is this package's host in
 * the sense `plugin-contract` means: one file per package owning `Plugin`, `validate()` and
 * the error vocabulary. `use()` below is burgee's `register()`.
 */
import { type Plugin, validate } from './plugin.js';

/**
 * The Standard Schema interface (standardschema.dev), declared here so any implementation
 * — zod, valibot, arktype — is accepted as an option's `schema` without a dependency (S1).
 */
export interface StandardSchemaV1<Output = unknown> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>;
  };
}
export type StandardResult<Output> = { readonly value: Output; readonly issues?: undefined } | { readonly issues: readonly { readonly message: string }[] };

/**
 * One option, declared once (S1). The key is the canonical camelCase name the handler
 * reads; the CLI form is derived as kebab-case (S5): `dryRun` is typed `--dry-run`.
 */
/**
 * completion-context R1 — what a completer is told about the line, beside the partial word.
 * Only what was typed before the cursor: no env, config or default is read on TAB.
 */
export interface CompletionContext {
  /** The command's path as declared, without the program's own name: `['deploy']`. */
  readonly path: readonly string[];
  /**
   * The options typed before the cursor, coerced the way a run coerces them (numbers, choices,
   * Standard Schema) and keyed camelCase. The line is unfinished, so nothing is required and no
   * relation is checked, and the option whose value is being completed is not here.
   */
  readonly options: Readonly<Record<string, unknown>>;
  /** The positionals typed before the cursor, as typed. */
  readonly positionals: readonly string[];
  /**
   * An option whose value failed coercion, as typed, and not in `options` (R2). A repeatable
   * option is coerced whole, so one bad element puts every value it was given here, joined by its
   * separator (`--level 1 --level x` with `separator: ':'` is `level: '1:x'`), or by a newline
   * when it declares `separator: false`, whose values may carry commas.
   */
  readonly raw: Readonly<Record<string, string>>;
}

/**
 * D3 / D-119 — values computed when a person presses TAB. A completer that takes one parameter
 * is called as it always was; the second is the rest of the line (completion-context R1).
 */
export type Completer = (partial: string, context: CompletionContext) => Iterable<string> | Promise<Iterable<string>>;

export interface OptionSpec {
  /** `boolean` never consumes a value (S7); `number` rejects NaN and Infinity (S3). */
  type: 'string' | 'boolean' | 'number';
  /**
   * D3 / D-119 — values computed when a person presses TAB: the generated script calls the
   * program back (`<program> __complete <words before the cursor> <partial>`) for this option
   * and no other. Declaring it is the opt-in; an option without one completes from `choices`, or
   * not at all, and never runs the program.
   */
  complete?: Completer;
  description?: string;
  required?: boolean;
  short?: string;
  default?: string | boolean | number | readonly string[] | readonly number[];
  /** Environment variable consulted when the flag is absent (V2). Read from the injected env, never process.env directly. */
  env?: string;
  /** Allowed values, enforced and shown as `(one of: a, b)` (yargs #1408, #1186). */
  choices?: readonly string[];
  /** Repeatable, and split on `separator` (`,` unless declared): `--tag a --tag b,c` → `['a', 'b', 'c']` (S8). */
  multiple?: boolean;
  /** What a repeatable value is split on; `false` keeps each value whole, for prose that carries commas. */
  separator?: string | false;
  /**
   * The other options this one requires: `--out --dependsOn force` is a usage error without
   * `--force` (S2). Sugar for a `{ implies: [this, other] }` relation per name, and nothing
   * else — one engine, one order, one error vocabulary.
   *
   * It exists as a second spelling because the first states the constraint away from the
   * option it constrains: a reader looking at `out` learns nothing from a `relations` entry
   * three keys down, and neither does the help line for `--out`. Both incumbents spell it on
   * the option (commander `.implies()`, yargs `.implies()`), and so does Fig, whose `Option`
   * declares this exact key.
   */
  dependsOn?: readonly string[];
  /**
   * The other options this one may not be given with (S2): `{ conflicts: [this, other] }` per
   * name. Commander's `.conflicts()`, yargs' `.conflicts()`, Fig's `exclusiveOn`.
   *
   * One-sided is enough — the relation it compiles to holds whichever of the two argv names
   * first — so declare it once, on whichever option the constraint belongs to.
   */
  exclusive?: readonly string[];
  /** `number` only. */
  minimum?: number;
  maximum?: number;
  integer?: boolean;
  /** Any Standard Schema, run on the parsed value; its issues become a usage error (S1). */
  schema?: StandardSchemaV1;
  /** The value's name in help: `--id <dataset-id>` (yargs #833). */
  placeholder?: string;
  /** `true` renders `(deprecated)`; a string names the replacement: `(deprecated: use --force)` (yargs #2248). */
  deprecated?: boolean | string;
  hidden?: boolean;
  /**
   * `boolean` only: whether `--no-<name>` is accepted. Every boolean is negatable unless this
   * says `false`. burgee's own parser negates every boolean (see `toParseConfig`); the
   * commander façade sets `false` where commander would refuse the negation, so completions
   * and `--mcp` never offer or send a flag the parser behind them rejects.
   */
  negatable?: boolean;
  /** The shared set this option was copied from (M4); `--schema` carries it, help lists the option like any other. */
  sharedFrom?: string;
  /**
   * P1 — the question a person is asked when this option has no value from any source, resolved
   * by the handler's prompt binding (caique's `promptFor`, R1). Declaring it moves a missing
   * required value's refusal from the engine to that binding, which asks on a terminal and
   * refuses, naming the flag, everywhere else; help and `--schema` still say it is required.
   * Declare it through `promptFor`, which also keeps the question out of `--schema`: a program
   * reading it is never asked. Typed structurally: burgee never imports caique.
   */
  prompt?: PromptDeclaration;
}

/** caique's `PromptSpec`, as burgee holds it: a kind and a message, and whatever else the binding reads. */
export interface PromptDeclaration {
  kind: string;
  message: string;
  [field: string]: unknown;
}

/** What a lazily loaded command module exports: the handler as `run` or as the default export (M2). */
export interface LazyModule {
  default?: (ctx: RunContext) => unknown;
  run?: (ctx: RunContext) => unknown;
}

/**
 * What running a command does to the world (N6). Declared, never inferred: it decides
 * whether the command is exposed as an MCP tool at all (N2) and generates the tool's
 * `readOnlyHint` / `idempotentHint` / `destructiveHint` — MCP defaults `destructiveHint`
 * to true, so silence is the dangerous reading.
 */
export type Effects = 'read_only' | 'idempotent' | 'non_idempotent';

/**
 * What a command may declare under `effects`: one of the three above, or `'withheld'`.
 *
 * `'withheld'` is not an effect and is deliberately not spelled like one. It answers a
 * different question — *may an agent call this?* — and it exists because the two questions
 * used to share one absence. `effects: undefined` meant both "I decided agents should not
 * have this" and "I forgot", and the second is the one that ships: the tool an author built
 * for an agent was simply not in `tools/list`, and nothing said so (N6).
 *
 * It is not `'none'`, which reads as *this command has no effects* — which is `read_only`,
 * the one value it could be confused with and the one confusion that would matter. Nor is it
 * a second field: a boolean beside a now-required `effects` would mean that declaring what a
 * command does to the world silently opts it in, and the default for *that* field would be
 * the silence this change exists to remove. One field, four answers, no default.
 *
 * {@link Effects} stays the three, because `annotationsOf` is total on them: a withheld
 * command has no hints, because it has no tool.
 */
export type DeclaredEffects = Effects | 'withheld';

/**
 * A relationship between options, validated after parsing and before choices and the
 * handler (S2, S6). `implies` takes a second option name, or a predicate over the values.
 */
export type Relation =
  | { exactlyOneOf: readonly string[] }
  | { atLeastOneOf: readonly string[] }
  | { atMostOneOf: readonly string[] }
  | { conflicts: readonly string[] }
  | { implies: readonly [string, string | ((values: Record<string, unknown>) => boolean)] };

/**
 * The option-level `dependsOn` / `exclusive` of {@link OptionSpec}, as the `Relation` union
 * the engine already enforces. Declaration order, options then their names, so two runs of
 * the same manifest publish the same list.
 */
export function optionRelations(options: Record<string, OptionSpec>): Relation[] {
  const out: Relation[] = [];
  for (const [key, spec] of Object.entries(options)) {
    for (const other of spec.dependsOn ?? []) out.push({ implies: [key, other] });
    for (const other of spec.exclusive ?? []) out.push({ conflicts: [key, other] });
  }
  return out;
}

/**
 * Every constraint on a command, from wherever it was declared: the command's own
 * `relations` first, then the ones its options spell on themselves.
 *
 * One function because there must be one answer. `validate.ts` enforces this list and
 * `schema.ts` publishes it, and a surface that computed its own would be the defect
 * `relations-schema.test.ts` was written for — an agent learning a constraint by being
 * refused, one round trip at a time.
 */
export function relationsOf(node: Pick<CommandNode, 'options' | 'relations'>): Relation[] {
  return [...(node.relations ?? []), ...optionRelations(node.options)];
}

/** A positional, as help documents it (yargs #2012). */
export interface ArgumentSpec {
  name: string;
  description?: string;
  required?: boolean;
  variadic?: boolean;
  default?: string;
  /**
   * The values the positional accepts, published as `enum` the way an option's `choices` are
   * (facade-projection-fidelity R3), and enforced: the commander façade while parsing, the
   * engine before the handler (typed-positionals R3). A string type's alone, as on an option.
   */
  choices?: readonly string[];
  /**
   * What the word is (typed-positionals R1, D-20261012-typed-positionals-shape): `ctx.args`
   * carries it as that type, and a word that is not one is a usage error. Absent is `string`.
   * `'file'` is a path, where `-` means standard input — handed to the handler as `ctx.stdin` (S4).
   */
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'file';
  /**
   * completion-context R3 — values computed when TAB lands on this positional, called as an
   * option's completer is. zsh still offers files for a `type: 'file'` argument.
   */
  complete?: Completer;
  /** P1 — as an option's: a missing required positional is asked for by the handler's prompt binding (caique's `promptFor`). */
  prompt?: PromptDeclaration;
}

/** One example: a single copy-pasteable command line, the description below it (H2). */
export interface Example {
  command: string;
  description?: string;
}

/**
 * clispec-conformance R5 — what a command's result is, declared, so `--schema` can say what
 * comes back and how much of it before the first call (clispec v0.3's `output_kind`,
 * `cardinality`, `stdout_schema` and `media_type`).
 *
 * - `kind`: `data` (the default) is a result an agent parses; `stream` is records one per line
 *   (declared only: burgee has no `--format=ndjson` yet); `opaque` is bytes that are not data,
 *   such as a shell script, and names its `mediaType`.
 * - `cardinality`: `single` is one value, `bounded` a list with a known ceiling, `unbounded` a
 *   list that grows with the world. clispec has no safe default, so neither does this.
 * - `schema`: a JSON Schema for what `run` returns (the envelope's `data`). TypeScript checks
 *   the handler against it (`OutputOf`).
 */
export interface CommandOutput {
  kind?: 'data' | 'stream' | 'opaque';
  cardinality?: 'single' | 'bounded' | 'unbounded';
  schema?: OutputSchema;
  /** `opaque` only: what the bytes are, such as `text/plain`. */
  mediaType?: string;
}

/** A JSON Schema, as far as `OutputOf` reads one: the shape is checked by the type below, and anything else is passed through. */
export type OutputSchema = Readonly<Record<string, unknown>>;

/**
 * The TypeScript type a JSON Schema describes, for `run`'s return under `output.schema`: `const`,
 * `enum`, the scalar types, arrays by `items`, and objects by `properties`, with the keys in
 * `required` required and the rest optional. Anything it does not read is `unknown`, so a schema
 * it cannot follow never refuses a handler.
 */
export type OutputOf<J> = J extends { const: infer C }
  ? C
  : J extends { enum: readonly (infer E)[] }
    ? E
    : J extends { type: 'string' }
      ? string
      : J extends { type: 'number' | 'integer' }
        ? number
        : J extends { type: 'boolean' }
          ? boolean
          : J extends { type: 'null' }
            ? null
            : J extends { type: 'array'; items: infer I }
              ? OutputOf<I>[]
              : J extends { type: 'object'; properties: infer P }
                ? ObjectOf<P, J extends { required: readonly (infer R)[] } ? R : never>
                : unknown;

type ObjectOf<P, R> = { [K in keyof P as K extends R ? K : never]: OutputOf<P[K]> } & { [K in keyof P as K extends R ? never : K]?: OutputOf<P[K]> };

/** What a handler receives. `passthrough` is everything after `--`, verbatim (G5). */
/** What a caller must do before the command can continue (N11): synthesised into the envelope. */
export interface ActionRequiredSpec {
  /** A short machine-readable reason: `login`, `confirm`, `missing-config` … */
  reason: string;
  message: string;
  /** Runnable commands, each with when to run it; the engine prefixes the program and carries the caller's flags. */
  next?: readonly { command: string; when: string }[];
  hint?: string;
}

export interface RunContext {
  options: Record<string, unknown>;
  /**
   * The declared positionals by name, typed (typed-positionals R2): a variadic one as an array,
   * an absent optional one as its `default`. `positionals` beside it is the words as typed.
   */
  args: Record<string, unknown>;
  positionals: string[];
  passthrough: string[];
  /**
   * Standard input, present only when a `type: 'file'` argument was given `-` (S4). The
   * positional still reads `-`, so a handler checks it the same way it checks a path.
   */
  stdin?: NodeJS.ReadableStream;
  env: Record<string, string | undefined>;
  /** Exit with an E1 code. Unwinds cleanly: the code is honoured and nothing is printed. */
  exit: (code: number) => never;
  /**
   * A person may be asked and be expected to answer (N12): roundel's `interactive()`, the
   * family's one rule — a terminal on stdin, no `CI`, no detected agent — or `FORCE_TTY=1`.
   */
  interactive: boolean;
  /** The agent the environment names, if any (N12). */
  agent?: string;
  /** Stop and tell the caller what to do instead of blocking on a prompt (N11). */
  actionRequired: (spec: ActionRequiredSpec) => never;
  /**
   * Cleanup that runs on **every** path out of the run (E5): a normal return, `ctx.exit`,
   * Ctrl-C, SIGTERM, a terminal closing, an uncaught throw. Returns the function that
   * unregisters it, for a command that cleaned up on its own.
   *
   * The handler runs after stdout has been drained (O5) and before the terminal is handed
   * back, and it runs exactly once however many of those arrive together. `label` is what a
   * breached shutdown deadline calls it; without one an arrow is reported as `(anonymous)`,
   * and the anonymous arrow is the shape that hangs.
   *
   * Typed here rather than re-exported from `closeout`, so a command's signature does not
   * change when that package's does.
   */
  onExit: (handler: () => void | Promise<void>, label?: string) => () => void;
  /**
   * agent-lint-conformance R3 — aborts when the `--timeout` the caller set has passed, with the
   * timeout error as its `reason`. Hand it to `fetch`, a child process or anything else that
   * takes a signal, so the work stops when the run does. A run without `--timeout` still has one;
   * it never aborts.
   */
  signal: AbortSignal;
  /**
   * mcp-current R5 — report how far the command has got: `done` of `total` units, with an
   * optional `message`. Inside an `--mcp` tool call whose client sent a `progressToken`, each
   * call is a `notifications/progress`; everywhere else it does nothing, so call it
   * unconditionally. `flagstaff/progress` reports through it on its own inside such a call.
   */
  progress: (done: number, total?: number, message?: string) => void;
  /** agent-lint-conformance R2 — the caller passed `--quiet`: draw no progress and print no hints. Data and errors still print. */
  quiet: boolean;
  /**
   * The caller asked for `--json`, and an `--mcp` tool call always does: a machine reads stdout,
   * so nobody is there to answer a question (caique R6) and nothing animates (`roundel/policy`'s
   * `json` mode). The engine's knowledge, handed on so a handler never sniffs argv for it.
   */
  json: boolean;
  /**
   * The output policy's runtime for this run (`roundel/policy`'s `Runtime`, typed structurally):
   * the environment, whether stdout is a terminal, the colour flag the caller typed (`--no-color`,
   * `--color=always`; R1) and `quiet` (R2). Spread it into what you hand flagstaff's `hoist` or
   * roundel's `colorLevel`, and they decide colour and drawing the way the caller asked.
   */
  runtime: { env: Record<string, string | undefined>; argv: readonly string[]; isTTY: { stdout: boolean }; quiet: boolean };
}

export interface CommandNode {
  path: string[];
  /**
   * Other words that name this command where its own last path segment would be typed:
   * commander's `.alias()`, yargs' `['serve', 's']` (facade-projection-fidelity R5). A field on
   * the command, never a second command, so `--schema` and an MCP tool list do not double.
   * The engine reads them in `aliases.ts`; a façade dispatches its own.
   */
  aliases?: readonly string[];
  /** The command that runs when argv names none at its parent's level (default-command R2); one per level. */
  default?: boolean;
  description?: string;
  /** Shown in command lists instead of the description (yargs #1265). */
  summary?: string;
  options: Record<string, OptionSpec>;
  relations?: readonly Relation[];
  arguments?: ArgumentSpec[];
  examples?: Example[];
  /** Heading this command is listed under in its parent's help (yargs #684). */
  group?: string;
  epilogue?: string;
  hidden?: boolean;
  deprecated?: boolean | string;
  /**
   * What running it does to the world, or `'withheld'` (N2, N6). Required on a node that
   * runs — `checkCommand` refuses one that omits it — and optional on the type, because a
   * group carries no `effects` and the host front-ends build nodes that never reach that
   * door: commander and yargs have no notion of effects and their graded suites declare
   * none, so a façade's command is withheld in fact and cannot be made to say so.
   */
  effects?: DeclaredEffects;
  /** The result's top-level fields, as declared (N14); what `--json=` lists. */
  fields?: readonly string[];
  /** What the result is and how much of it (clispec-conformance R5). */
  output?: CommandOutput;
  allowExcess?: boolean;
  run?: (ctx: RunContext) => unknown;
  /**
   * The handler's module, imported on dispatch only (M2): the manifest — help, schema,
   * completions, MCP tool list — is complete from this node without loading it. A node
   * with `load` and no `run` gets a `run` that imports on first call.
   */
  load?: () => Promise<LazyModule>;
  /** Which plugin contributed this, if any. Declared, never diffed (M3). */
  plugin?: string;
}

/** `run` for a lazy node: the module is imported on the first call and never before (M2). */
export function lazyRun(load: () => Promise<LazyModule>): (ctx: RunContext) => unknown {
  let loaded: Promise<LazyModule> | undefined;
  return async (ctx) => {
    loaded ??= load();
    const mod = await loaded;
    const handler = mod.run ?? mod.default;
    if (handler === undefined) throw new Error('burgee: a lazy command module must export its handler as run or as the default export');
    return await handler(ctx);
  };
}

/** A hook may declare which commands it applies to, as data. */
export interface HookFilter {
  command?: RegExp;
}

/** What a hook is handed. `argv` on `parse` only; `options` is empty on `parse` and `shutdown`. */
export interface HookContext {
  command: string;
  options: Record<string, unknown>;
  argv?: string[];
}

export interface Hook {
  filter?: HookFilter;
  /** `parse` may return the argv to use instead; every other stage's return is ignored. */
  handler: (ctx: HookContext) => unknown;
}

/** The stages a plugin hook fires at. `parse` and `shutdown` bracket the run (D-122). */
export type HookStage = 'parse' | 'preRun' | 'postRun' | 'onError' | 'shutdown';

/** Rolldown's lesson: evaluate the filter before crossing the boundary. */
export function hookApplies(hook: Hook | undefined, command: string): hook is Hook {
  if (hook === undefined) return false;
  return hook.filter?.command === undefined || hook.filter.command.test(command);
}

// Stryker disable next-line NumericLiteral: only the order against an unordered plugin's 1 matters
const ORDER = { pre: 0, post: 2 } as const;

export class Manifest {
  readonly commands: CommandNode[] = [];
  readonly plugins: Plugin[] = [];
  /** The program's own name, which the user never types; `execute` strips it. */
  rootPath: string[] = [];
  /** Reported by `--schema`, `--version` and the MCP handshake; the owning package.json otherwise (V4). */
  version?: string;
  /** With a prefix, every option reads `PREFIX_OPTION_NAME` unless it names its own env (V2). */
  envPrefix?: string;
  /** Config discovery is opt-in; the name is the file stem and the package.json field (V6). */
  config?: { name: string };
  /** Characters of `--schema` output above which it is summarised (N13). */
  schemaBudget?: number;
  /** The variable a non-interactive caller sets for the credential, when the program declares one (agent-lint-conformance R8). */
  auth?: { env: string };

  add(node: CommandNode): void {
    // A lazy node is runnable from the descriptor alone; its module loads on dispatch (M2).
    this.commands.push(node.load !== undefined && node.run === undefined ? { ...node, run: lazyRun(node.load) } : node);
  }

  /**
   * Register a plugin, after the plugin host has read it (`plugin.ts`).
   *
   * Nothing is pushed until everything has been checked, so a refused plugin contributes no
   * command and leaves no half-registration behind: `use()` used to push first and read the
   * object afterwards, which is how `use(undefined)` became a `TypeError` one line later.
   */
  use(plugin: Plugin): void {
    validate(
      plugin,
      this.commands.map((c) => c.path.join(' ')),
    );
    this.plugins.push(plugin);
    // Through the same guard `defineCommand` runs (V5 + checkDefinition), by way of `validate`
    // above — a plugin's command is declared exactly as a first-party one and is read as one.
    for (const command of plugin.commands ?? []) this.add({ ...command, plugin: plugin.name });
  }

  /** `enforce: 'pre'` first, then unordered, then `'post'` — the Vite/Rolldown convention. */
  private ordered(): Plugin[] {
    return [...this.plugins].sort(
      (a, b) => (a.enforce === undefined ? 1 : ORDER[a.enforce]) - (b.enforce === undefined ? 1 : ORDER[b.enforce]),
    );
  }

  /** Whether any registered plugin declares a hook at `stage` — so a run without one pays nothing. */
  declares(stage: HookStage): boolean {
    return this.plugins.some((p) => p.hooks?.[stage] !== undefined);
  }

  /**
   * `parse` (D-122): argv in, argv out, before the command is resolved. Each plugin, in
   * `enforce` order, is handed what the previous one returned; returning nothing keeps it.
   * A filter is matched against the typed argv, since no command has been resolved yet.
   */
  async parse(argv: string[]): Promise<string[]> {
    // Its own chunk: only a program with a `parse` hook loads the loop that runs one.
    return (await import('./parse-hooks.js')).runParseHooks(this.ordered(), argv);
  }

  async fire(
    stage: Exclude<HookStage, 'parse'>,
    command: string,
    options: Record<string, unknown>,
  ): Promise<void> {
    for (const plugin of this.ordered()) {
      const hook = plugin.hooks?.[stage];
      if (!hookApplies(hook, command)) continue;
      try {
        await hook.handler({ command, options });
      } catch (error) {
        // Its own chunk: only a hook that throws loads what decides whether that ends the run.
        (await import('./hook-failure.js')).hookFailed(stage, plugin.name, error);
      }
    }
  }

  find(path: string[]): CommandNode | undefined {
    const key = path.join(' ');
    return this.commands.find((c) => c.path.join(' ') === key);
  }

  /**
   * Longest-prefix match of argv against declared command paths. The root's own
   * name is not typed by the user, so it is skipped when matching.
   */
  resolve(argv: string[], root: string[] = []): { node: CommandNode | undefined; rest: string[] } {
    let best: CommandNode | undefined;
    let depth = 0;
    for (const node of this.commands) {
      const typed = node.path.slice(root.length);
      // Stryker disable next-line ConditionalExpression: a path longer than argv fails every() below anyway; this only skips the walk
      if (typed.length > argv.length) continue;
      if (typed.every((seg, i) => argv[i] === seg) && typed.length >= depth) {
        best = node;
        depth = typed.length;
      }
    }
    return { node: best, rest: argv.slice(depth) };
  }
}

/**
 * Re-exported so a façade importing `Plugin` keeps importing it from the module it registers
 * against. The declaration itself lives in `./plugin.js`, which is the host file the family's
 * locks read.
 */
export type { Plugin };
