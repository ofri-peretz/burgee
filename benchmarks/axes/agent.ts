/**
 * B1 — what an agent spends to get a task done, on a CLI that meets the floor versus one
 * that does not.
 *
 * **This axis does not run without a credential, and it says so rather than estimating.**
 * It needs `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` (or a stored `claude` login
 * opted into with `BURGEE_USE_CLAUDE_LOGIN=1`) and the `claude` binary. It first ran on
 * 2026-09-24 (D-147); without a credential it returns a reason and `run.ts` marks the axis `skipped`, which
 * `emit.ts` turns into a band entry carrying that reason instead of a number. Nothing in
 * this file can produce a plausible-looking figure from a run that did not happen — that
 * is deliberate, and `emit.test.ts` proves it: the roadmap's headline claim ("≥40% fewer
 * tokens and ≥30% fewer turns") has never been measured, and a suite that quietly
 * extrapolated it would be worse than the suite not existing.
 *
 * Everything that does not need the credential is exercised: `parseClaudeJson` is pinned
 * against a canned response, `runOne` **and `run()` itself** are driven end to end against
 * a stub `claude` binary (`agent.test.ts`), and every task's `check` is proved to fail on
 * the un-run state (`tasks.test.ts`). `run()` is on that list deliberately: the honesty
 * rule in `emit.ts` can prove a band value came from a record produced by a measured
 * axis, but not that the axis produced that record by measuring anything — a `run()`
 * returning a table of plausible numbers would pass every other check in the repository.
 * What remains untested is the model's behaviour, which is the thing the credential buys.
 *
 * The first run (`results/agent-cli-bench/2026-09-24-2a51440-local.json`): tokens ratio
 * 0.601 against the ≤ 0.6 claim — not met, by 0.001 — and turns 0.600 against ≤ 0.7, met.
 * It ran `claude` 2.1.145; CI runs the pinned 2.1.283, and its first reading (burgee 6 turns
 * to the local 3) is a different agent's, not a regression (D-20260930-b1-ci-environment).
 * Every record now names the `claude` version and the environment it ran in.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type BenchRecord } from '../record.js';
import { execFile, spawnSync } from '../spawn.js';
import { median, p95, round } from '../stats.js';

const BENCH_ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPO_ROOT = resolve(BENCH_ROOT, '..');
const TASKS_DIR = join(BENCH_ROOT, 'tasks');
const RESULTS_DIR = join(BENCH_ROOT, 'results', 'agent-cli-bench');

/**
 * The surfaces a task can be stated in (`.sdlc/intents/b1-mcp-arm/` R1): the CLI through
 * `Bash(demo:*)`, or the same program's MCP server through its tools and no shell.
 */
export const MODALITIES = ['cli', 'mcp'] as const;
export type Modality = (typeof MODALITIES)[number];

export interface Task {
  id: string;
  requirement: string;
  prompt: string;
  setup: string[];
  check: string;
  maxTurns: number;
  /** Which arms the task holds for word for word; `tasks/README.md` says why for each CLI-only one. */
  modalities: readonly Modality[];
}

/**
 * The two builds under test. The repo stopped being "a layer over commander" on
 * 2026-09-06 and became the engine, so `LAYER=off` is no longer a build flag: the honest
 * off-state is the same demo program on commander, which has none of the floor — no
 * `--schema`, no `{ ok, data }` envelope, no provenance, help text on a runtime failure.
 * One variable, two bins the repo already builds and the conformance suite already
 * proves behave identically where the floor does not apply.
 */
export interface Variant {
  id: string;
  /** Repo-relative, or absolute when a test supplies its own. */
  bin: string;
  /** Whether this build meets the agent-native floor: the one variable under test. */
  floor: boolean;
  /** How the agent reaches the build. Absent is `cli`: `Bash(demo:*)` on a shim named `demo`. */
  modality?: Modality;
  /**
   * The shim's name on the agent's PATH, and so the one command `Bash(<tool>:*)` allows: the name
   * the CLI prints (D-20261008-b1-tool-name). Absent is `demo`, the name both demos print.
   */
  tool?: string;
  /** More `--allowedTools` patterns, each reaching the same build some other way. Absent on the demo arms. */
  allow?: readonly string[];
}

const BURGEE_DEMO = 'examples/demo-cli-burgee/dist/bin.js';

/**
 * `burgee-mcp` is the third: the burgee demo again, the same build, served over `--mcp`
 * (`.sdlc/intents/b1-mcp-arm/` R2). Both surfaces are projections of one declaration, so the only
 * thing that differs from `burgee` is the tool the agent is allowed: the demo's MCP tools instead
 * of `Bash(demo:*)`. It runs only the tasks that declare `"mcp"` and only when opted into
 * (`variantsFor`), because every run of it is a paid agent session.
 */
export const VARIANTS: readonly Variant[] = [
  { id: 'burgee', bin: BURGEE_DEMO, floor: true },
  { id: 'commander', bin: 'examples/demo-cli-commander/dist/bin.js', floor: false },
  { id: 'burgee-mcp', bin: BURGEE_DEMO, floor: true, modality: 'mcp' },
];

/**
 * The opt-in for the MCP arm. `bench.yml` sets it to `1` on the weekly schedule, on a PR labelled
 * `bench:agent` and on a manual dispatch with its `mcp-arm` input set, and nowhere else (R4, held by
 * `ci-axes.test.ts`). Opt-in rather than opt-out so that a missing variable spends nothing: a push
 * to `main`, a dispatch without the input and a laptop's `npm run bench -- --axis agent` run the two
 * existing variants only.
 */
export const MCP_ARM_OPT_IN = 'BENCH_AGENT_MCP';

export const variantsFor = (env: NodeJS.ProcessEnv): readonly Variant[] =>
  VARIANTS.filter((v) => (v.modality ?? 'cli') === 'cli' || env[MCP_ARM_OPT_IN] === '1');

/** The tasks an arm can be stated in: every task for the CLI, the mapped ones for MCP. */
export const tasksFor = (modality: Modality, tasks: readonly Task[]): Task[] => tasks.filter((t) => t.modalities.includes(modality));

export type VariantId = string;

export interface ClaudeUsage {
  tokensIn: number;
  tokensOut: number;
  turns: number;
  isError: boolean;
  result: string;
  /** `permission_denials` as the CLI counts them: tool calls it refused, each one a turn spent. */
  denials: number;
}

const NUMBER_FIELDS = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'] as const;

/** A missing usage field reads as zero, never NaN: one NaN poisons a median. */
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

/**
 * The run's result object out of what `claude -p` printed. `--output-format json` prints it
 * alone; `--output-format stream-json --verbose`, which the harness uses so that every turn
 * is on the record, prints one JSON event per line and the result last. Either is read.
 */
export function resultObject(stdout: string): Record<string, unknown> | undefined {
  const whole = tryParse(stdout);
  if (whole !== undefined) return whole;
  const lines = stdout.split('\n').filter((l) => l.trim() !== '');
  for (let i = lines.length - 1; i >= 0; i--) {
    const event = tryParse(lines[i] ?? '');
    if (event?.['type'] === 'result') return event;
  }
  return undefined;
}

/**
 * `claude -p` reports usage in its own shape. Cache reads are input
 * tokens the run actually consumed, so they are counted: leaving them out would make a
 * cached run look free, and a benchmark that rewards caching is measuring the cache.
 *
 * "Turns" is `num_turns` as the CLI reports it — the definition is the CLI's, recorded in
 * `results.schema.json`, so nobody has to guess later what the number counted.
 */
export function parseClaudeJson(stdout: string): ClaudeUsage {
  const raw = resultObject(stdout) ?? (JSON.parse(stdout) as Record<string, unknown>);
  const usage = (raw['usage'] ?? {}) as Record<string, unknown>;
  const tokensIn = NUMBER_FIELDS.reduce((sum, f) => sum + num(usage[f]), 0);
  return {
    tokensIn,
    tokensOut: num(usage['output_tokens']),
    turns: num(raw['num_turns']),
    isError: raw['is_error'] === true,
    result: typeof raw['result'] === 'string' ? raw['result'] : '',
    denials: Array.isArray(raw['permission_denials']) ? raw['permission_denials'].length : 0,
  };
}

/** The task files directly in `dir`: the demo's five by default. An arm's set is a subdirectory, which this does not descend into. */
export const readTasks = (dir: string = TASKS_DIR): Task[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .toSorted()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Task);

/** A scratch PATH holding one executable called `demo` — the name both demo CLIs declare and print, so the command an agent reads in their help and errors is the one it can run (D-20261008-b1-tool-name). An arm names its own. */
export function installTool(binPath: string, name: string = TOOL_NAME): string {
  const dir = mkdtempSync(join(tmpdir(), 'bench-tool-'));
  const shim = join(dir, name);
  writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${binPath}" "$@"\n`);
  const EXECUTABLE = 0o755;
  chmodSync(shim, EXECUTABLE);
  return dir;
}

const TOOL_NAME = 'demo';
const toolOf = (variant: Variant): string => variant.tool ?? TOOL_NAME;
/** What a CLI run of the variant is allowed: its shim, and any other way it reaches the same build. */
const allowedOf = (variant: Variant): { tool: string; allow?: readonly string[] } => ({ tool: toolOf(variant), ...(variant.allow === undefined ? {} : { allow: variant.allow }) });

/** An MCP client configuration, the `mcpServers` shape `claude --mcp-config` reads. */
export interface McpConfig {
  mcpServers: Record<string, McpServer>;
}

/** One server in that shape: what a client spawns to start it. */
export interface McpServer {
  command: string;
  args?: string[];
}

/** How long `--print-config` may take before the config is derived instead. */
export const PRINT_CONFIG_TIMEOUT_MS = 10_000;

/** The one server a printed config names, or nothing when what was printed is not that shape. */
function printedServer(raw: Record<string, unknown> | undefined): [string, McpServer] | undefined {
  const servers = raw?.['mcpServers'];
  if (typeof servers !== 'object' || servers === null) return undefined;
  const entries = Object.entries(servers as Record<string, unknown>);
  const command = (entries[0]?.[1] as { command?: unknown } | null | undefined)?.command;
  return entries.length === 1 && typeof command === 'string' ? (entries[0] as [string, McpServer]) : undefined;
}

/**
 * The configuration that starts the installed demo's MCP server, and the server's name in it.
 *
 * The spec wants it generated by the program itself (`--mcp --print-config`, `mcp-current` R6)
 * rather than hand-written, so that is asked first, and the server's name and its arguments are
 * the ones it prints. Its command is not: the demo prints its bin's name, `demo-burgee`, which a
 * user's install puts on PATH and nothing here does. Handed to `claude` as printed, it resolved
 * through whatever PATH the runner had, and on the 2026-10-20 weekly reading (run 39407740629)
 * every one of the 15 runs began with the server `failed`. The command is the shim the CLI arms
 * run, by its absolute path, so the server is the build under test and nothing else.
 *
 * A demo that prints nothing (before R6) gets the same shim and `--mcp`. `source` records which.
 * `timeoutMs` is `PRINT_CONFIG_TIMEOUT_MS` everywhere but the test that waits it out.
 */
export function mcpConfig(toolDir: string, timeoutMs = PRINT_CONFIG_TIMEOUT_MS): { config: McpConfig; server: string; source: 'print-config' | 'derived' } {
  const shim = join(toolDir, TOOL_NAME);
  // Stryker disable next-line StringLiteral: equivalent — without `utf8` stdout is a Buffer, and JSON.parse reads a Buffer as its text
  const printed = spawnSync(shim, ['--mcp', '--print-config'], { encoding: 'utf8', timeout: timeoutMs });
  const found = printedServer(printed.status === 0 ? tryParse(printed.stdout) : undefined);
  if (found !== undefined) {
    const [server, { args = [] }] = found;
    return { config: { mcpServers: { [server]: { command: shim, args } } }, server, source: 'print-config' };
  }
  return { config: { mcpServers: { [TOOL_NAME]: { command: shim, args: ['--mcp'] } } }, server: TOOL_NAME, source: 'derived' };
}

/** The config written where `claude --mcp-config` reads it: once per sweep, outside every task's workdir. */
export interface McpSpawn {
  file: string;
  server: string;
  source: 'print-config' | 'derived';
  /** The one server the file names, as a client starts it. */
  entry: McpServer;
}

export function writeMcpConfig(toolDir: string): McpSpawn {
  const { config, server, source } = mcpConfig(toolDir);
  const file = join(mkdtempSync(join(tmpdir(), 'bench-mcp-')), 'mcp.json');
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return { file, server, source, entry: config.mcpServers[server] as McpServer };
}

const PROBE_TIMEOUT_MS = 10_000;
const LIST_ID = 2;
/** What a client sends a stdio server first: `initialize`, the notification, then `tools/list`. */
const PROBE = `${[
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'b1-preflight', version: '0' } } },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: LIST_ID, method: 'tools/list' },
]
  .map((m) => JSON.stringify(m))
  .join('\n')}\n`;

/**
 * The server the config names, started the way a client starts it, asked for its tools. Before
 * the arm spends a single paid run: a server that does not start, or lists nothing, is a broken
 * arm, and the reason says why in the server's own words.
 */
export function probeServer(entry: McpServer, env: NodeJS.ProcessEnv): { tools: string[] } | { reason: string } {
  const args = entry.args ?? [];
  const r = spawnSync(entry.command, args, { input: PROBE, encoding: 'utf8', timeout: PROBE_TIMEOUT_MS, env });
  const listed = (r.stdout ?? '')
    .split('\n')
    .map((line) => tryParse(line))
    .find((m) => m?.['id'] === LIST_ID)?.['result'] as { tools?: unknown } | undefined;
  const tools = Array.isArray(listed?.tools) ? (listed.tools as { name?: unknown }[]).map((t) => String(t.name)) : [];
  if (tools.length > 0) return { tools };
  const why = r.error === undefined ? `exit ${String(r.status)}` : r.error.message;
  const stderr = excerptOf(r.stderr ?? '');
  return { reason: `\`${[entry.command, ...args].join(' ')}\` listed no tools (${why})${stderr === '' ? '' : `: ${redact(stderr, env)}`}` };
}

/**
 * The status `claude` gave the arm's server in the `init` event it prints first: `connected`, the
 * status it gave instead (`failed`), `absent` when the server is not in the event, or `no init
 * event`. Anything but `connected` is a run with no MCP tool to call.
 */
export function serverStatus(transcript: string, server: string): string {
  for (const line of transcript.split('\n')) {
    const event = tryParse(line);
    if (event?.['type'] !== 'system' || event['subtype'] !== 'init') continue;
    const servers: unknown = event['mcp_servers'];
    const mine = Array.isArray(servers) ? (servers as ({ name?: unknown; status?: unknown } | null)[]).find((s) => s?.name === server) : undefined;
    const status = mine?.status;
    return typeof status === 'string' ? status : 'absent';
  }
  return 'no init event';
}

const guardFiles = new Map<string, string>();
/**
 * The `--settings` file whose PreToolUse hook lets only `commands` run (`bash-guard.ts`), one file
 * a process for each list.
 */
function guardSettings(commands: readonly string[]): string {
  const key = commands.join('\n');
  const known = guardFiles.get(key);
  if (known !== undefined) return known;
  const guard = fileURLToPath(new URL('bash-guard.ts', import.meta.url));
  const command = [process.execPath, guard, ...commands].map((a) => `"${a}"`).join(' ');
  const settings = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }] } };
  const file = join(mkdtempSync(join(tmpdir(), 'bench-guard-')), 'settings.json');
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  guardFiles.set(key, file);
  return file;
}

/**
 * The tool flags, the only part of the spawn that differs between the arms. `--allowedTools` only
 * pre-approves: the Read tool and read-only Bash (`ls`, `cat`, `grep`...) run without it
 * (D-20261101-b1-tool-isolation). So `--tools` names the built-in tools there are at all. The CLI
 * arms have Bash alone, with `Bash(demo:*)` allowed and `bash-guard.ts` refusing any other
 * command. The MCP arm has no built-in tool, loads one server from `--mcp-config` (with
 * `--strict-mcp-config` in `ISOLATION`, nothing else) and allows that server's tools, `mcp__<server>`.
 */
export function toolArgs(modality: Modality, mcp?: McpSpawn, tool: string = TOOL_NAME, allow: readonly string[] = []): string[] {
  const allowed = [`Bash(${tool}:*)`, ...allow];
  if (modality === 'cli') return ['--tools', 'Bash', '--allowedTools', ...allowed, '--settings', guardSettings(allowed.flatMap((a) => /^Bash\((.+):\*\)$/u.exec(a)?.[1] ?? []))];
  if (mcp === undefined) throw new Error('the MCP arm needs a config to spawn with');
  return ['--tools', '', '--mcp-config', mcp.file, '--allowedTools', `mcp__${mcp.server}`];
}

export interface RunOne {
  claudeBin: string;
  /** The caller's environment, before `agentEnv` controls it. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  task: Task;
  toolDir: string;
  workdir: string;
  model: string;
  timeoutMs: number;
  /** Defaults to `cli`. `mcp` needs `mcp`, the config `writeMcpConfig` wrote. */
  modality?: Modality;
  mcp?: McpSpawn;
  /** The shim's name in `toolDir`, which the CLI arms allow Bash on. Defaults to `demo`. */
  tool?: string;
  /** The variant's further `--allowedTools` patterns (`Variant.allow`). */
  allow?: readonly string[];
}

export interface Attempt extends ClaudeUsage {
  /** The task's id, so a per-task breakdown can be read off the attempts. */
  task: string;
  success: boolean;
  /** Whether `claude` reported usage at all. A run that did not is excluded from the medians. */
  usage: boolean;
  /**
   * The agent never ran: zero tokens and no model billed (evals-record-not-run R6). Such a run
   * has `usage: false`, so it is in no median or total, and a sweep holding one is not a reading.
   */
  notRun?: true;
  transcript: string;
  /** Why a failed run failed, in a shape a skip reason can carry. Absent on success. */
  failure?: Failure;
}

/**
 * What went wrong, sorted by where it went wrong. The first CI run with a credential
 * (run 36352045743) failed all 25 burgee runs in about 2.4 s each and said only that
 * nothing passed a check — which could have been a rejected token, a model the account
 * cannot use, a permission denial or a wrong answer, and each of those is fixed somewhere
 * different. `claude -p --output-format json` says which in its own fields; this keeps them.
 */
export type FailureKind =
  | 'timeout'
  | 'no-output'
  | 'unparseable-output'
  | 'auth'
  | 'rate-limit'
  | 'max-turns'
  | 'api-error'
  | 'permission-denied'
  | 'cli-error'
  | 'exit-nonzero'
  | 'check-failed'
  | 'mcp-unavailable';

export interface Failure {
  task: string;
  kind: FailureKind;
  /** The process exit status, or the signal that ended it. */
  exit: string;
  /** `claude`'s own fields, when it produced a JSON result at all. */
  subtype?: string;
  isError?: boolean;
  apiErrorStatus?: number;
  terminalReason?: string;
  permissionDenials?: number;
  /** The first ~200 characters of `result`, or of stderr when there is no result — redacted. */
  excerpt: string;
}

const EXCERPT_CHARS = 200;

/**
 * Anything shaped like an Anthropic credential, and the literal values of the two
 * credential variables. A skip reason lands in a results file, a job summary and a public
 * issue body, and `claude`'s output is text this repository does not control: an error
 * that ever echoed a token would publish it three times. Over-redacting a diagnostic costs
 * nothing; under-redacting one costs a credential.
 */
const TOKEN_SHAPES = [/sk-ant-[\w-]+/g, /\boat\d*[-_][\w-]{6,}/g];
const CREDENTIAL_VARS = ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'] as const;
const MIN_SECRET_CHARS = 8;
const REDACTED = '[REDACTED]';

export function redact(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  for (const name of CREDENTIAL_VARS) {
    const value = (env[name] ?? '').trim();
    if (value.length >= MIN_SECRET_CHARS) out = out.split(value).join(REDACTED);
  }
  for (const shape of TOKEN_SHAPES) out = out.replace(shape, REDACTED);
  return out;
}

const excerptOf = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > EXCERPT_CHARS ? `${flat.slice(0, EXCERPT_CHARS)}…` : flat;
};

const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY = 429;
const AUTH_TEXT = /authenticat|not logged in|\/login|oauth|api key|invalid.*token|token.*(invalid|expired|revoked)/i;
const RATE_TEXT = /rate.?limit|usage limit|quota|overloaded/i;

function tryParse(stdout: string): Record<string, unknown> | undefined {
  try {
    const raw = JSON.parse(stdout) as unknown;
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

interface Outcome {
  task: string;
  status: number | null;
  signal: string | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

/** Sorts one failed run. Only called for a run that did not succeed. */
type ClaudeFields = Omit<Failure, 'task' | 'kind' | 'exit' | 'excerpt'>;

/** `claude`'s own fields off its JSON result, each kept only when it is there. */
function claudeFields(raw: Record<string, unknown>): ClaudeFields {
  const denials = Array.isArray(raw['permission_denials']) ? raw['permission_denials'].length : 0;
  return {
    ...(typeof raw['subtype'] === 'string' ? { subtype: raw['subtype'] } : {}),
    isError: raw['is_error'] === true,
    ...(typeof raw['api_error_status'] === 'number' ? { apiErrorStatus: raw['api_error_status'] } : {}),
    ...(typeof raw['terminal_reason'] === 'string' ? { terminalReason: raw['terminal_reason'] } : {}),
    ...(denials > 0 ? { permissionDenials: denials } : {}),
  };
}

const isAuth = (f: ClaudeFields, result: string): boolean =>
  f.apiErrorStatus === HTTP_UNAUTHORIZED || f.apiErrorStatus === HTTP_FORBIDDEN || (f.isError === true && AUTH_TEXT.test(result));
const isRateLimit = (f: ClaudeFields, result: string): boolean => f.apiErrorStatus === HTTP_TOO_MANY || (f.isError === true && RATE_TEXT.test(result));
const isApiError = (f: ClaudeFields): boolean => f.apiErrorStatus !== undefined || f.terminalReason === 'api_error';

/**
 * evals-record-not-run R6 — the agent never ran: its result's four usage counts all read 0 (an
 * absent count reads 0, as `parseClaudeJson` reads it) and it bills no model. The same rule as
 * `neverRan` in `scripts/run-evals.ts`; `scripts/` and `benchmarks/` share no module, so both
 * copies are held by one fixture, `evals/fixtures/claude-usage-limit.json`. The message never
 * decides it: the weekly limit's wording is not in `RATE_TEXT`, and the counts were 0 either way.
 */
const USAGE_COUNTS = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'] as const;
export function neverRan(raw: Record<string, unknown>): boolean {
  const usage = raw['usage'];
  const models = raw['modelUsage'];
  const zero = typeof usage === 'object' && usage !== null && USAGE_COUNTS.every((k) => num((usage as Record<string, unknown>)[k]) === 0);
  return zero && !(typeof models === 'object' && models !== null && Object.keys(models).length > 0);
}

/** Why a run never ran, in the eval history's vocabulary: the status first, then the wording. */
const LIMIT_TEXT = /rate.?limit|usage limit|quota|overloaded|hit your .*limit/i;
export function notRunReason(f: Failure | undefined): 'usage-limit' | 'auth' | 'did-not-start' {
  if (f?.apiErrorStatus === HTTP_TOO_MANY) return 'usage-limit';
  if (f?.apiErrorStatus === HTTP_UNAUTHORIZED || f?.apiErrorStatus === HTTP_FORBIDDEN) return 'auth';
  if (LIMIT_TEXT.test(f?.excerpt ?? '')) return 'usage-limit';
  if (AUTH_TEXT.test(f?.excerpt ?? '')) return 'auth';
  return 'did-not-start';
}

/** Most specific first: a 401 is an auth failure before it is an API error or an `is_error`. */
function kindOf(f: ClaudeFields, result: string, status: number | null): FailureKind {
  if (isAuth(f, result)) return 'auth';
  if (isRateLimit(f, result)) return 'rate-limit';
  if (f.subtype === 'error_max_turns') return 'max-turns';
  if (isApiError(f)) return 'api-error';
  if (f.permissionDenials !== undefined) return 'permission-denied';
  if (f.isError === true) return 'cli-error';
  return status === 0 ? 'check-failed' : 'exit-nonzero';
}

/** The text worth quoting: `result`, else stderr, else stdout when it was not JSON. */
function quotable(o: Outcome, raw: Record<string, unknown> | undefined, result: string): string {
  if (result !== '') return result;
  if (o.stderr !== '') return o.stderr;
  return raw === undefined ? o.stdout : '';
}

/** Sorts one failed run. Only called for a run that did not succeed. */
export function classifyFailure(o: Outcome, env: NodeJS.ProcessEnv = process.env): Failure {
  const exit = o.status === null ? `signal ${o.signal ?? '?'}` : String(o.status);
  const raw = resultObject(o.stdout);
  const result = typeof raw?.['result'] === 'string' ? raw['result'] : '';
  const base = { task: o.task, exit, excerpt: redact(excerptOf(quotable(o, raw, result)), env) };
  if (o.timedOut) return { ...base, kind: 'timeout' };
  if (raw === undefined) return { ...base, kind: o.stdout.trim() === '' ? 'no-output' : 'unparseable-output' };
  const fields = claudeFields(raw);
  return { ...base, ...fields, kind: kindOf(fields, result, o.status) };
}

const describeFailure = (f: Failure): string => {
  const parts = [`exit ${f.exit}`];
  if (f.isError !== undefined) parts.push(`is_error ${String(f.isError)}`);
  if (f.subtype !== undefined) parts.push(`subtype ${f.subtype}`);
  if (f.apiErrorStatus !== undefined) parts.push(`api ${String(f.apiErrorStatus)}`);
  if (f.terminalReason !== undefined) parts.push(`terminal_reason ${f.terminalReason}`);
  if (f.permissionDenials !== undefined) parts.push(`${String(f.permissionDenials)} permission denial(s)`);
  return `[${f.task}] ${f.kind} (${parts.join(', ')})${f.excerpt === '' ? '' : `: "${f.excerpt}"`}`;
};

const DISTINCT_EXAMPLES = 3;

/**
 * One line — it is written to `$GITHUB_OUTPUT` as `reason=…`, where a newline would end
 * the value — saying how many runs failed in each way and the first run of each distinct
 * way, so the next CI log names the cause instead of the symptom.
 */
export function summariseFailures(attempts: readonly Attempt[]): string {
  const failures = attempts.flatMap((a) => (a.failure === undefined ? [] : [a.failure]));
  if (failures.length === 0) return '';
  const counts = new Map<FailureKind, number>();
  for (const f of failures) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  const byKind = [...counts].map(([kind, n]) => `${kind}×${String(n)}`).join(', ');
  const seen = new Set<string>();
  const examples: string[] = [];
  for (const f of failures) {
    const key = `${f.kind}|${f.excerpt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    examples.push(describeFailure(f));
    if (examples.length === DISTINCT_EXAMPLES) break;
  }
  return `failures by kind: ${byKind}; first: ${examples.join(' | ')}`;
}

const SHELL = '/bin/sh';

/**
 * A task's `check` and its `setup` are POSIX shell one-liners, and the tool is installed
 * as a `#!/bin/sh` shim on `PATH` — so the B1 harness runs on POSIX and says so, rather
 * than half-running on Windows and reporting failures that are the harness's own.
 */
export const POSIX_ONLY = 'the B1 harness runs task checks through /bin/sh; this platform is win32';
export const isPosix = (platform: string = process.platform): boolean => platform !== 'win32';

/**
 * The environment `claude` — and through its Bash tool, the CLI under test — runs in. It is
 * the caller's, minus every variable a CI runner sets and a laptop does not: `CI` and the
 * `GITHUB_*`, `RUNNER_*` and `ACTIONS_*` families. A CLI is entitled to behave differently
 * on CI (burgee's output policy reads `CI`), and a benchmark whose measured tool saw
 * `CI=true` on the runner and not on the laptop would be comparing two environments, not
 * two CLIs. Credentials, `HOME` and `PATH` pass through, the tool's directory goes first
 * on `PATH`. The rule is recorded in every record's `detail.env`.
 */
const RUNNER_ONLY = /^(CI|GITHUB_\w*|RUNNER_\w*|ACTIONS_\w*)$/;
export const AGENT_ENV_RULE = 'caller env minus CI, GITHUB_*, RUNNER_*, ACTIONS_*; demo first on PATH';

export function agentEnv(env: NodeJS.ProcessEnv, toolDir: string): NodeJS.ProcessEnv {
  const kept = Object.entries(env).filter(([k]) => !RUNNER_ONLY.test(k));
  return { ...Object.fromEntries(kept), PATH: `${toolDir}:${env['PATH'] ?? ''}` };
}

const FIXTURES_DIR = join(BENCH_ROOT, 'fixtures');

/**
 * Where a task's `setup` runs: the agent's environment, so the tool is on PATH, plus where the
 * fixtures and the repository are, so a task can copy a project in and link `node_modules` for
 * the project's own test runner. The demo's tasks have no setup.
 */
const setupEnv = (env: NodeJS.ProcessEnv, toolDir: string): NodeJS.ProcessEnv => ({ ...agentEnv(env, toolDir), BENCH_FIXTURES: FIXTURES_DIR, BENCH_REPO: REPO_ROOT });

/**
 * One task, once. The agent sees Bash on `demo` and nothing else (intent constraint 2):
 * no file reads, so the CLI's own output is the only channel through which it can learn
 * anything — which is the whole hypothesis under test. On the MCP arm it sees the demo's
 * MCP tools and nothing else, for the same reason.
 */
export function runOne(opts: RunOne): Attempt {
  const { claudeBin, task, toolDir, workdir, model, timeoutMs } = opts;
  for (const cmd of task.setup) execFile(SHELL, ['-c', cmd], { cwd: workdir, stdio: 'ignore', env: setupEnv(opts.env ?? process.env, toolDir) });
  const argv = ['-p', task.prompt, ...toolArgs(opts.modality ?? 'cli', opts.mcp, opts.tool, opts.allow), '--max-turns', String(task.maxTurns), ...OUTPUT_FORMAT, '--model', model, ...ISOLATION];
  const r = spawnSync(claudeBin, argv, {
    cwd: workdir,
    encoding: 'utf8',
    timeout: timeoutMs,
    env: agentEnv(opts.env ?? process.env, toolDir),
  });
  const transcript = r.stdout ?? '';
  const outcome: Outcome = {
    task: task.id,
    status: r.status,
    signal: r.signal,
    timedOut: (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT',
    stdout: transcript,
    stderr: r.stderr ?? '',
  };
  // A run that timed out or died without a result has no usage to report and is a failed
  // task, not a zero-token success: `usage: false` keeps it out of the medians, and
  // `success: false` counts it against the success rate.
  //
  // A run that printed its result and exited non-zero is different: `claude` exits 1 on
  // `error_max_turns`, after spending every turn it was allowed. Its usage used to be
  // discarded and counted as 0 tokens and 0 turns, so a variant's medians went *down* for
  // each run it failed by exhausting its turns — the opposite of what those runs cost.
  const raw = outcome.timedOut ? undefined : resultObject(transcript);
  if (raw === undefined) {
    return { task: task.id, tokensIn: 0, tokensOut: 0, turns: 0, denials: 0, isError: true, result: '', success: false, usage: false, transcript, failure: classifyFailure(outcome) };
  }
  if (neverRan(raw)) {
    return { task: task.id, tokensIn: 0, tokensOut: 0, turns: 0, denials: 0, isError: true, result: '', success: false, usage: false, notRun: true, transcript, failure: classifyFailure(outcome) };
  }
  const usage = parseClaudeJson(transcript);
  // The MCP arm's run is a run of the arm only if `claude` started its server. When it did not,
  // the agent had no MCP tool, and whatever it answered is not the measurement: on 2026-10-20 one
  // such run passed its check. It is a failure of its own kind, and it is in no median.
  if (opts.mcp !== undefined) {
    const status = serverStatus(transcript, opts.mcp.server);
    if (status !== 'connected') return { task: task.id, ...usage, success: false, usage: false, transcript, failure: { ...classifyFailure(outcome), kind: 'mcp-unavailable', excerpt: `${opts.mcp.server} MCP server: ${status}` } };
  }
  const resultFile = join(workdir, '.bench-result');
  writeFileSync(resultFile, usage.result);
  const check = spawnSync(SHELL, ['-c', task.check], {
    cwd: workdir,
    env: { ...process.env, BENCH_RESULT: resultFile, BENCH_EXIT: String(r.status) },
    stdio: 'ignore',
  });
  const success = r.status === 0 && !usage.isError && check.status === 0;
  return { task: task.id, ...usage, success, usage: true, transcript, ...(success ? {} : { failure: classifyFailure(outcome) }) };
}

/**
 * Every reason this axis cannot run, checked before anything is spawned or spent.
 *
 * The three inputs are parameters rather than globals so that `agent.test.ts` can drive
 * the real `run()` end to end against a stub `claude` and two stub bins — see the note on
 * `run()`. Defaults are the real environment, so nothing about production behaviour
 * changes.
 */
/** Present and non-blank. An unset GitHub secret arrives as `''`, not as absent. */
const hasCredential = (value: string | undefined): boolean => (value ?? '').trim() !== '';

/**
 * The opt-in for the login `claude` already holds — a `claude.ai` login in the keychain on a
 * developer's machine, which bills the same subscription `CLAUDE_CODE_OAUTH_TOKEN` does but
 * lives in no variable. Opt-in rather than automatic, because a logged-in `claude` on PATH
 * is the normal state of the machine this repository is written on, and a suite that
 * started spending on it unasked would spend on every `npm run bench`.
 */
export const STORED_LOGIN_OPT_IN = 'BURGEE_USE_CLAUDE_LOGIN';

/**
 * Asked, never assumed: `claude auth status` is the CLI's own answer to whether its stored
 * login works, and a login that has expired says `"loggedIn": false` — the axis then
 * reports the missing credential instead of spending 50 runs failing to authenticate
 * (the #276 shape, reached from the other side).
 */
export function storedLogin(env: NodeJS.ProcessEnv, claudeBin: string): boolean {
  if (env[STORED_LOGIN_OPT_IN] !== '1') return false;
  const r = spawnSync(claudeBin, ['auth', 'status'], { encoding: 'utf8', env });
  try {
    return r.status === 0 && (JSON.parse(r.stdout) as { loggedIn?: unknown }).loggedIn === true;
  } catch {
    return false;
  }
}

/**
 * Only the configuration this repository controls. On a developer's machine `claude` would
 * otherwise load the owner's `~/.claude` — its CLAUDE.md, hooks, plugins and MCP servers —
 * into every turn: measured on 2026-09-24 at 10,228 tokens a turn (35,597 → 25,369 for the
 * same one-word reply), a constant added to both builds that drags the ratio toward 1 and
 * that a CI runner, having no `~/.claude`, never pays. On CI both flags change nothing.
 */
export const ISOLATION = ['--setting-sources', 'project,local', '--strict-mcp-config'] as const;

/**
 * Every event of the run, one JSON object a line, the result last: the per-turn record of
 * what the agent ran and what the CLI answered, which `--output-format json` does not keep.
 * The usage fields are the same object either way (`resultObject`).
 */
export const OUTPUT_FORMAT = ['--output-format', 'stream-json', '--verbose'] as const;

/**
 * The `claude` CI runs is the one `.github/tools/claude-code` pins, and a local run uses the
 * same one when it is installed there (`npm ci --prefix .github/tools/claude-code`). The
 * first local run (D-147) used whatever `claude` was on PATH — 2.1.145 — and the first CI run
 * used the pinned 2.1.283: the same tasks, the same CLIs and a different agent, which is
 * why their turn counts could not be compared (D-20260930-b1-ci-environment).
 */
export const PINNED_CLAUDE = join(REPO_ROOT, '.github/tools/claude-code/node_modules/.bin/claude');
const PINNED_MANIFEST = join(REPO_ROOT, '.github/tools/claude-code/package.json');
export const defaultClaudeBin = (): string => (existsSync(PINNED_CLAUDE) ? PINNED_CLAUDE : 'claude');

/** The version `.github/tools/claude-code/package.json` pins, or '' when it cannot be read. */
export function pinnedClaudeVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(PINNED_MANIFEST, 'utf8')) as { devDependencies?: Record<string, string> };
    return pkg.devDependencies?.['@anthropic-ai/claude-code'] ?? '';
  } catch {
    return '';
  }
}

export function blockers(env: NodeJS.ProcessEnv = process.env, claudeBin = defaultClaudeBin(), variants: readonly Variant[] = VARIANTS): string[] {
  const reasons: string[] = [];
  if (!isPosix()) reasons.push(POSIX_ONLY);
  // Empty counts as absent, which is the only reading that matches how this runs.
  // A workflow that maps an unset repository secret into the environment does not leave
  // the variable missing — GitHub interpolates it to the empty string, so the variable is
  // present and a test against undefined was false. The guard never fired, the axis ran,
  // `claude` failed to authenticate on all 25 runs, and the skip blamed the prompts
  // (#276). A credential that is the empty string is not a credential.
  if (!hasCredential(env['ANTHROPIC_API_KEY']) && !hasCredential(env['CLAUDE_CODE_OAUTH_TOKEN']) && !storedLogin(env, claudeBin)) {
    reasons.push(`no CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY in the environment, and no stored \`claude\` login opted into with ${STORED_LOGIN_OPT_IN}=1`);
  }
  if (spawnSync(claudeBin, ['--version'], { stdio: 'ignore' }).status !== 0) reasons.push(`the \`${claudeBin}\` binary is not on PATH`);
  for (const bin of new Set(variants.map((v) => v.bin))) {
    if (!existsSync(resolve(REPO_ROOT, bin))) reasons.push(`${bin} is not built`);
  }
  return reasons;
}

/** B1: runs per task and per build; the median is over at least five (cli-benchmarks B1). */
export const RUNS_PER_TASK = 5;
const DEFAULT_TIMEOUT_MS = 300_000;
/**
 * Pinned by id in every results file, and a change starts a new band history: the same
 * task costs a different number of tokens on a different model, so a series that mixed
 * two models would be a series of nothing. `$BENCH_AGENT_MODEL` (a repo variable in CI) overrides it,
 * so a retired model moves without a code change; claude-sonnet-4-5 was retired under this pin
 * (bench run 47715815705, 2026-12-06: 25 of 25 runs api 404).
 */
export const DEFAULT_MODEL = 'claude-sonnet-5-5';
/** Names the model when no `model` option does; empty or unset means `DEFAULT_MODEL`. */
export const MODEL_ENV = 'BENCH_AGENT_MODEL';
const modelFor = (option: string | undefined, env: NodeJS.ProcessEnv): string => option ?? (env[MODEL_ENV] || DEFAULT_MODEL);

const RATIO_PLACES = 3;
/** See the gate below: a floor on the harness, not on the model. */
const SUCCESS_FLOOR = 0.8;
const tokensOf = (a: Attempt): number => a.tokensIn + a.tokensOut;
const turnsOf = (a: Attempt): number => a.turns;
/** The runs that reported usage: a run that died without a result has no numbers, not zero. */
const measured = (attempts: readonly Attempt[]): Attempt[] => attempts.filter((a) => a.usage);

/** What every record of one invocation shares: the model, the agent and its environment. */
type Detail = Record<string, string | number | boolean>;

/**
 * The layered build's median against the plain build's, for tokens and for turns. The
 * roadmap's ≥40% / ≥30% claim was settled against these until D-20261009-b1-totals-and-explain;
 * they stay on the record so the series keeps its history. Both variants are run in one
 * invocation because a ratio between two numbers measured on different days by different model
 * versions would not be a comparison of the CLIs.
 */
function ratioRecords(byVariant: Map<VariantId, Attempt[]>, detail: Detail): BenchRecord[] {
  const ours = measured(byVariant.get('burgee') ?? []);
  const theirs = measured(byVariant.get('commander') ?? []);
  if (ours.length === 0 || theirs.length === 0) return [];
  const ratio = (pick: (a: Attempt) => number): number => round(median(ours.map(pick)) / median(theirs.map(pick)), RATIO_PLACES);
  const common = { axis: 'agent', variant: 'burgee ÷ commander', unit: 'ratio', samples: Math.min(ours.length, theirs.length), detail } as const;
  return [
    { ...common, metric: 'tokens-per-task-ratio', median: ratio(tokensOf), p95: ratio(tokensOf), note: 'median tokens on the floor-meeting build over median tokens on the plain one; kept for history, the claim reads tokens-total-ratio' },
    { ...common, metric: 'turns-per-task-ratio', median: ratio(turnsOf), p95: ratio(turnsOf), note: 'median turns on the floor-meeting build over median turns on the plain one; kept for history, the claim reads turns-total-ratio' },
  ];
}

/** A variant's tokens or turns summed over its task-runs. */
const sum = (runs: readonly Attempt[], pick: (a: Attempt) => number): number => runs.reduce((total, a) => total + pick(a), 0);

/**
 * What the roadmap's ≥40% / ≥30% claim is settled against (D-20261009-b1-totals-and-explain):
 * each variant's tokens and turns summed over its task-runs, and burgee's sum over commander's.
 *
 * The pooled median of 25 task-runs is set by the task mix. burgee holds at 3 turns, and
 * commander's median lands at 4 or 6 depending on how many of its agents guess one command
 * straight away, so the median ratio read 0.5 or 0.75 on the same build. It cannot see where
 * burgee's lead is: recover-failure in 3 turns against 8 to 16, diagnose-provenance in about 9
 * against 11. A total counts every turn spent.
 *
 * The ratio is taken per measured run, `(Σ ours / n ours) ÷ (Σ theirs / n theirs)`, which is the
 * ratio of the totals whenever both sides measured the same number of runs, as they do on every
 * landed reading (25 and 25). A run that reported no usage has no numbers; dividing raw sums
 * would let it shrink one side's total and flatter it.
 */
export function totalRecords(byVariant: ReadonlyMap<VariantId, readonly Attempt[]>, detail: Detail): BenchRecord[] {
  const ours = measured(byVariant.get('burgee') ?? []);
  const theirs = measured(byVariant.get('commander') ?? []);
  if (ours.length === 0 || theirs.length === 0) return [];
  const totals = (variant: VariantId, runs: readonly Attempt[]): BenchRecord[] => {
    const common = { axis: 'agent', variant, samples: runs.length, detail } as const;
    const note = `sum over ${String(runs.length)} task-runs that reported usage`;
    return [
      { ...common, metric: 'tokens-total', unit: 'tokens', median: sum(runs, tokensOf), p95: sum(runs, tokensOf), note },
      { ...common, metric: 'turns-total', unit: 'turns', median: sum(runs, turnsOf), p95: sum(runs, turnsOf), note },
    ];
  };
  const ratio = (pick: (a: Attempt) => number): number => round(sum(ours, pick) / ours.length / (sum(theirs, pick) / theirs.length), RATIO_PLACES);
  const common = { axis: 'agent', variant: 'burgee ÷ commander', unit: 'ratio', samples: Math.min(ours.length, theirs.length), detail } as const;
  return [
    ...totals('burgee', ours),
    ...totals('commander', theirs),
    { ...common, metric: 'tokens-total-ratio', median: ratio(tokensOf), p95: ratio(tokensOf), note: 'tokens summed over every task-run on the floor-meeting build over the same on the plain one, per run; 0.6 or below confirms the ≥40% claim' },
    { ...common, metric: 'turns-total-ratio', median: ratio(turnsOf), p95: ratio(turnsOf), note: 'turns summed over every task-run on the floor-meeting build over the same on the plain one, per run; 0.7 or below confirms the ≥30% claim' },
  ];
}

/** The MCP arm against the CLI arm of the same build: the variant its ratio records carry. */
export const MCP_RATIO = 'burgee-mcp ÷ burgee';
/** The per-reading ratio the claim `cli-vs-mcp-tokens` is settled on, over the readings that carry it. */
const MCP_COST_RATIO = 'mcp-tokens-total-ratio';
/** The record `cli-vs-mcp-tokens` reads: the median of every reading's tokens ratio, once there are enough. */
export const READINGS_METRIC = 'mcp-tokens-total-ratio-readings-median';
/**
 * B1's run-to-run swing is large: the pooled token medians read 0.491 to 0.995 across consecutive
 * readings (D-20261009-b1-totals-and-explain). The intent's constraint is to never conclude from
 * one run, and its success criterion is four readings from scheduled or owner-dispatched runs,
 * reported as their median and range, before a verdict (D-20261027-b1-mcp-arm-owner-dispatch).
 */
export const READINGS_FOR_VERDICT = 4;

/** One reading of the MCP arm: the results file it landed in, and its tokens ratio. */
export interface Reading {
  file: string;
  ratio: number;
}

/**
 * A landed CI reading: `<date>-<sha>-ci.json` from a push, `<date>-<sha>-weekly-ci.json` from the
 * schedule, `<date>-<sha>-dispatch-<run id>-ci.json` from an owner's dispatch with `mcp-arm` set
 * (`bench.yml`). A `-local.json` is a laptop's and never counts toward the verdict.
 */
const isLandedCi = (file: string): boolean => /^\d{4}-\d{2}-\d{2}-[0-9a-f]{7}(?:-weekly|-dispatch-\d+)?-ci\.json$/u.test(file);

/** Every landed reading that carries the MCP arm's ratio, oldest first by name. */
export function priorReadings(dir: string = RESULTS_DIR): Reading[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => isLandedCi(f))
    .toSorted()
    .flatMap((file) => {
      const doc = tryParse(readFileSync(join(dir, file), 'utf8'));
      const records = Array.isArray(doc?.['records']) ? (doc['records'] as BenchRecord[]) : [];
      const found = records.find((r) => r.axis === 'agent' && r.variant === MCP_RATIO && r.metric === MCP_COST_RATIO);
      return found === undefined ? [] : [{ file, ratio: found.median }];
    });
}

/**
 * The middle of the readings, and with an even count the midpoint of the middle two. The suite's
 * nearest-rank median takes the lower of the two, and with four readings of a ratio whose lower
 * values all favour the MCP arm, that rule would lean the verdict one way by construction.
 */
function midpoint(xs: readonly number[]): number {
  const sorted = xs.toSorted((x, y) => x - y);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? Number.NaN;
  return sorted.length % 2 === 1 ? upper : ((sorted[half - 1] ?? Number.NaN) + upper) / 2;
}

/** One arm over the mapped tasks: tokens or turns, pooled, with the range and each task's median and range. */
interface Spread {
  variant: VariantId;
  runs: readonly Attempt[];
  mapped: readonly string[];
  detail: Detail;
  what: 'tokens' | 'turns';
}

function spread({ variant, runs, mapped, detail, what }: Spread): BenchRecord | undefined {
  const pick = what === 'tokens' ? tokensOf : turnsOf;
  const values = measured(runs).map(pick);
  if (values.length === 0) return undefined;
  const perTask: Detail = {};
  for (const id of mapped) {
    const mine = runs.filter((a) => a.task === id);
    const got = measured(mine).map(pick);
    perTask[`${id}.runs`] = mine.length;
    if (got.length === 0) continue;
    perTask[`${id}.median`] = median(got);
    perTask[`${id}.min`] = Math.min(...got);
    perTask[`${id}.max`] = Math.max(...got);
  }
  return {
    axis: 'agent',
    variant,
    metric: `mcp-mapped-${what}-per-task`,
    unit: what,
    samples: values.length,
    median: median(values),
    p95: p95(values),
    note: `over the ${String(mapped.length)} tasks both surfaces can state; ${String(values.length)} of ${String(runs.length)} task-runs reported usage`,
    detail: { ...detail, tasks: mapped.join(','), runs: runs.length, passed: runs.filter((a) => a.success).length, min: Math.min(...values), max: Math.max(...values), ...perTask },
  };
}

/**
 * `.sdlc/intents/b1-mcp-arm/` R3. For `burgee` and `burgee-mcp` over the tasks both can state:
 * median tokens and turns with their range, each task's median and range, the success rate and
 * the run count; then `burgee-mcp ÷ burgee` over that same task set only (per measured run, the
 * ratio of the totals when both measured the same number, as `totalRecords` does); and, once at
 * least four readings carry that ratio, their median, which is what `cli-vs-mcp-tokens` reads.
 * Below four there is no such record, so the claim reads `unmeasured` rather than a verdict.
 *
 * Nothing here when the arm did not run, which is every push to `main` (R4).
 */
export function armRecords(byVariant: ReadonlyMap<VariantId, readonly Attempt[]>, mapped: readonly string[], detail: Detail, prior: readonly Reading[]): BenchRecord[] {
  const arm = byVariant.get('burgee-mcp');
  if (arm === undefined) return [];
  const onMapped = (runs: readonly Attempt[]): Attempt[] => runs.filter((a) => mapped.includes(a.task));
  const cli = onMapped(byVariant.get('burgee') ?? []);
  const mcp = onMapped(arm);
  const records: BenchRecord[] = [];
  for (const [variant, runs] of [['burgee', cli], ['burgee-mcp', mcp]] as const) {
    if (runs.length === 0) continue;
    for (const what of ['tokens', 'turns'] as const) {
      const r = spread({ variant, runs, mapped, detail, what });
      if (r !== undefined) records.push(r);
    }
    const rate = round(runs.filter((a) => a.success).length / runs.length, RATIO_PLACES);
    records.push({ axis: 'agent', variant, metric: 'mcp-mapped-success-rate', unit: 'ratio', samples: runs.length, median: rate, p95: rate, note: 'task-runs over the mapped tasks that passed their own check', detail: { ...detail, tasks: mapped.join(',') } });
  }
  const ours = measured(mcp);
  const theirs = measured(cli);
  if (ours.length === 0 || theirs.length === 0) return records;
  const ratio = (pick: (a: Attempt) => number): number => round(sum(ours, pick) / ours.length / (sum(theirs, pick) / theirs.length), RATIO_PLACES);
  const common = { axis: 'agent', variant: MCP_RATIO, unit: 'ratio', samples: Math.min(ours.length, theirs.length), detail: { ...detail, tasks: mapped.join(',') } } as const;
  const tokens = ratio(tokensOf);
  records.push(
    { ...common, metric: MCP_COST_RATIO, median: tokens, p95: tokens, note: 'tokens per task-run on the MCP server over the same on the CLI, one build, the mapped tasks only' },
    { ...common, metric: 'mcp-turns-total-ratio', median: ratio(turnsOf), p95: ratio(turnsOf), note: 'turns per task-run on the MCP server over the same on the CLI, one build, the mapped tasks only' },
  );
  const readings = [...prior, { file: 'this reading', ratio: tokens }];
  if (readings.length < READINGS_FOR_VERDICT) return records;
  const ratios = readings.map((r) => r.ratio);
  const settled = round(midpoint(ratios), RATIO_PLACES);
  records.push({
    ...common,
    metric: READINGS_METRIC,
    samples: readings.length,
    median: settled,
    p95: p95(ratios),
    note: `the median of ${String(readings.length)} readings of ${MCP_COST_RATIO}, this one included; never one run`,
    detail: { ...common.detail, min: Math.min(...ratios), max: Math.max(...ratios), readings: readings.map((r) => `${r.file}=${String(r.ratio)}`).join(', ') },
  });
  return records;
}

/**
 * Per task, the raw numbers behind a variant's medians, flattened into `detail` (which holds
 * scalars only): `<task>.turns` and `<task>.tokens` list every run in order, `-` for one
 * that reported no usage; `<task>.passed` is `k/n`; `<task>.denials` sums the tool calls
 * `claude` refused; `<task>.failures` counts the failed runs by kind. The first CI run
 * (36740119305) reported burgee at 6 turns against a local 3 and said nothing a reader
 * could use to find out which task moved — this is what that reader needed.
 */
export function perTaskDetail(attempts: readonly Attempt[]): Detail {
  const out: Detail = {};
  const ids = [...new Set(attempts.map((a) => a.task))];
  for (const id of ids) {
    const runs = attempts.filter((a) => a.task === id);
    const list = (pick: (a: Attempt) => number): string => runs.map((a) => (a.usage ? String(pick(a)) : '-')).join(',');
    out[`${id}.turns`] = list(turnsOf);
    out[`${id}.tokens`] = list(tokensOf);
    out[`${id}.passed`] = `${String(runs.filter((a) => a.success).length)}/${String(runs.length)}`;
    out[`${id}.denials`] = runs.reduce((sum, a) => sum + a.denials, 0);
    const kinds = new Map<string, number>();
    for (const a of runs) if (a.failure !== undefined) kinds.set(a.failure.kind, (kinds.get(a.failure.kind) ?? 0) + 1);
    if (kinds.size > 0) out[`${id}.failures`] = [...kinds].map(([k, n]) => `${k}×${String(n)}`).join(', ');
  }
  return out;
}

function variantRecords(variant: VariantId, attempts: Attempt[], detail: Detail): BenchRecord[] {
  const withUsage = measured(attempts);
  const tokens = withUsage.map(tokensOf);
  const turns = withUsage.map(turnsOf);
  const successes = attempts.filter((a) => a.success).length;
  const rate = round(successes / attempts.length, RATIO_PLACES);
  const common = { axis: 'agent', variant, detail } as const;
  const model = String(detail['model']);
  const noUsage = attempts.length - withUsage.length;
  return [
    // p95 is the 95th percentile, not a second copy of the median. It was the latter, so
    // the field labelled p95 in a banded results document carried the median — and the
    // one thing a tail statistic is for, showing that a median is hiding a long tail,
    // was structurally impossible to see.
    { ...common, samples: withUsage.length, metric: 'tokens-per-task', unit: 'tokens', median: median(tokens), p95: p95(tokens), note: `median over ${String(withUsage.length)} task-runs on model ${model}${noUsage > 0 ? `; ${String(noUsage)} run(s) reported no usage and are not in it` : ''}` },
    { ...common, samples: withUsage.length, metric: 'turns-per-task', unit: 'turns', median: median(turns), p95: p95(turns), note: "`num_turns` as `claude -p` reports it, including runs that ended at --max-turns" },
    {
      ...common,
      samples: attempts.length,
      metric: 'success-rate',
      unit: 'ratio',
      median: rate,
      p95: rate,
      // The only gated record on this axis, and it gates the harness rather than the
      // model: a run where a third of the tasks failed still produces tokens and turns
      // medians, and those medians are then medians over whichever runs happened to
      // survive. Without this the document builds cleanly and the band moves for a
      // reason nothing records. The floor is provisional — B1 has never run, so it is
      // set from what the harness must clear to be worth reading, and the first measured
      // run is where it gets set from data.
      gate: { min: SUCCESS_FLOOR, why: 'below this the tokens and turns medians are taken over whichever task-runs happened to survive, which is a different measurement from the one the band is watching' },
      note: `${String(successes)} of ${String(attempts.length)} task-runs passed their own check`,
      detail: { ...detail, failed: attempts.length - successes, ...perTaskDetail(attempts) },
    },
  ];
}

export interface AgentOptions {
  runs?: number;
  /** Defaults to `$BENCH_AGENT_MODEL`, then `DEFAULT_MODEL`. */
  model?: string;
  timeoutMs?: number;
  claudeBin?: string;
  /** Injected by `agent.test.ts`; the real run uses the real ones. */
  variants?: readonly Variant[];
  env?: NodeJS.ProcessEnv;
  tasks?: readonly Task[];
  /** Earlier readings of the MCP arm's ratio. Defaults to the landed CI results (`priorReadings`). */
  readings?: readonly Reading[];
  /**
   * Where each run's full event stream is written, one `<variant>-<task>-<n>.jsonl` a run,
   * redacted. Defaults to `$BENCH_AGENT_TRANSCRIPTS`; unset, nothing is written. CI sets it
   * and uploads the directory, so the last run's every turn can be read after the fact.
   */
  transcriptDir?: string;
  /** Run one arm of `ARMS` alone, on its own tasks (`npm run bench -- --axis agent --arm <id>`). */
  arm?: string;
  /** The arm's earlier readings. Defaults to its results directory (`armResultsDir`). */
  readingsDir?: string;
}

/**
 * A B1 arm that runs on its own: a CLI that is not the demo, its own tasks, and what it must do
 * before a paid run. oxmutate is the first (first-adopter A5, D-20261101-b1-oxmutate-arm).
 */
export interface Arm {
  variant: Variant;
  tasksDir: string;
  /** Shell commands run with the tool on PATH in a scratch directory; all must exit 0 before any agent run is spent. */
  preflight: readonly string[];
}

/** The fixture the oxmutate tasks copy in: six mutants, four killed, two survivors on the boundary. */
const OXMUTATE_FIXTURE = ['cp -R "$BENCH_FIXTURES/oxmutate/adult/." .', 'ln -s "$BENCH_REPO/node_modules" node_modules'];

export const ARMS: { readonly oxmutate: Arm } = {
  oxmutate: {
    // `npx oxmutate` in the fixture reaches the same build through the linked `node_modules/.bin`,
    // and it is what an agent in a project with `node_modules` reaches for: reading 1 lost four of
    // five `oxmutate-score` runs to its denial, which measured the sandbox, not the CLI.
    variant: { id: 'oxmutate', bin: 'packages/oxmutate/dist/bin.js', floor: true, tool: 'oxmutate', allow: ['Bash(npx oxmutate:*)'] },
    tasksDir: join(TASKS_DIR, 'oxmutate'),
    preflight: [...OXMUTATE_FIXTURE, 'oxmutate run --quiet'],
  },
};

/** Own entries only: `toString` is on every object and is not an arm. */
const ARM_BY_ID: ReadonlyMap<string, Arm> = new Map(Object.entries(ARMS));

/** The arm, or a throw naming the ones there are: a typo must not run the demo arms instead. */
export function armOf(id: string): Arm {
  const arm = ARM_BY_ID.get(id);
  if (arm === undefined) throw new Error(`unknown arm: ${id} (have ${Object.keys(ARMS).join(', ')})`);
  return arm;
}

/** Each arm's readings, beside the agent suite's own directory and never in it. */
export const armResultsDir = (id: string): string => `${RESULTS_DIR}-${id}`;

/**
 * The owner, 2026-11-01: "No oxmutate in GHA" (PR #1421). An arm runs on the owner's machine:
 * under GitHub Actions, or any CI, it is refused before anything is spent. `oxmutate-arm.test.ts`
 * also holds that no workflow asks for one.
 */
const isSet = (v: string | undefined): boolean => !['', '0', 'false'].includes((v ?? '').trim().toLowerCase());
const localOnly = (env: NodeJS.ProcessEnv, id: string): string | undefined =>
  isSet(env['GITHUB_ACTIONS']) || isSet(env['CI']) ? `the ${id} arm runs on the owner's machine only, never in GitHub Actions or another CI (owner, 2026-11-01: "No oxmutate in GHA"); run \`npm run bench -- --axis agent --arm ${id}\` locally` : undefined;

/** The arm's own CLI runs its own fixture, or the reason it cannot, before a paid run. */
function preflight(arm: Arm, variant: Variant, env: NodeJS.ProcessEnv): string | undefined {
  const toolDir = installTool(resolve(REPO_ROOT, variant.bin), toolOf(variant));
  const dir = mkdtempSync(join(tmpdir(), 'bench-preflight-'));
  try {
    for (const cmd of arm.preflight) {
      const r = spawnSync(SHELL, ['-c', cmd], { cwd: dir, encoding: 'utf8', env: setupEnv(env, toolDir), timeout: DEFAULT_TIMEOUT_MS });
      if (r.status !== 0) return `the ${variant.id} arm's CLI did not run its own fixture: \`${cmd}\` exited ${String(r.status ?? r.signal)}: ${redact(excerptOf(r.stderr || r.stdout || ''), env)}; no agent run was spent on it`;
    }
    return undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One reading of an arm, as its results directory holds it. */
export interface ArmReading {
  file: string;
  successRate: number;
  tokensPerTask: number;
}

/** Every earlier reading of `id` in `dir`, oldest first by name. Anything else in the directory is not one. */
export function armReadings(dir: string, id: string): ArmReading[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .toSorted()
    .flatMap((file) => {
      const doc = tryParse(readFileSync(join(dir, file), 'utf8'));
      if (doc?.['arm'] !== id || !Array.isArray(doc['records'])) return [];
      const records = doc['records'] as BenchRecord[];
      const pick = (metric: string): number | undefined => records.find((r) => r.variant === id && r.metric === metric)?.median;
      const successRate = pick('success-rate');
      const tokensPerTask = pick('tokens-per-task');
      return successRate === undefined || tokensPerTask === undefined ? [] : [{ file, successRate, tokensPerTask }];
    });
}

/** Never one reading (D-20261009-b1-totals-and-explain): an arm is graded on at least this many, as their median and range. */
export const ARM_READINGS_FOR_GRADE = 3;

/** What `claude` says the run cost, as its result reports it; a run that did not say counts 0. */
const costOf = (a: Attempt): number => num(resultObject(a.transcript)?.['total_cost_usd']);
const COST_PLACES = 4;

/**
 * An arm's own records beyond the variant's three: what its runs cost, and, once there are
 * `ARM_READINGS_FOR_GRADE` readings with this one, their median success rate and tokens per task
 * with the range. The success rate's median is gated where a reading's is: it is the grade.
 */
interface ArmOwn {
  variant: VariantId;
  attempts: readonly Attempt[];
  /** The reading's records so far: the variant's success rate and tokens per task are read off them. */
  records: readonly BenchRecord[];
  prior: readonly ArmReading[];
  detail: Detail;
}

function armOwnRecords({ variant, attempts, records, prior, detail }: ArmOwn): BenchRecord[] {
  const ran = measured(attempts);
  const cost = round(sum(ran, costOf), COST_PLACES);
  const out: BenchRecord[] = [
    { axis: 'agent', variant, metric: 'cost-usd-total', unit: 'usd', samples: ran.length, median: cost, p95: cost, note: `\`total_cost_usd\` as \`claude\` reported it, summed over ${String(ran.length)} task-runs; on a subscription login it is the list-price equivalent, not a charge`, detail },
  ];
  const pick = (metric: string): number => records.find((r) => r.variant === variant && r.metric === metric)?.median ?? Number.NaN;
  const readings = [...prior, { file: 'this reading', successRate: pick('success-rate'), tokensPerTask: pick('tokens-per-task') }];
  if (readings.length < ARM_READINGS_FOR_GRADE) return out;
  const files = readings.map((r) => `${r.file}=${String(r.successRate)}/${String(r.tokensPerTask)}`).join(', ');
  const graded = (metric: string, unit: string, xs: number[], gate?: BenchRecord['gate']): BenchRecord => {
    const mid = round(midpoint(xs), RATIO_PLACES);
    return { axis: 'agent', variant, metric, unit, samples: xs.length, median: mid, p95: p95(xs), note: `the median of ${String(xs.length)} readings, this one included; never one run`, detail: { ...detail, min: Math.min(...xs), max: Math.max(...xs), readings: files }, ...(gate === undefined ? {} : { gate }) };
  };
  out.push(
    graded('success-rate-readings-median', 'ratio', readings.map((r) => r.successRate), { min: SUCCESS_FLOOR, why: `the arm's grade (first-adopter A5): the median success rate of at least ${String(ARM_READINGS_FOR_GRADE)} readings, held to the floor every reading is held to` }),
    graded('tokens-per-task-readings-median', 'tokens', readings.map((r) => r.tokensPerTask)),
  );
  return out;
}

/**
 * The whole axis, and — because every parameter above has a real default — the same
 * function `agent.test.ts` drives end to end against a stub `claude` and two stub bins.
 *
 * That matters more here than anywhere else in the suite. `emit.ts` can prove a band
 * value came from a record produced by a measured axis; it cannot prove the axis produced
 * that record by measuring anything, and replacing this function's body with a table of
 * plausible numbers would satisfy every other check in the repository. `runOne` was
 * already pinned that way. This is the wiring above it: tasks in, attempts out, medians
 * over the attempts that actually came back.
 */
interface Sweep {
  variant: Variant;
  tasks: readonly Task[];
  runs: number;
  claudeBin: string;
  model: string;
  timeoutMs: number;
  env: NodeJS.ProcessEnv;
  transcriptDir: string | undefined;
}

/**
 * Every task the build's surface can state, `runs` times, on one build. The MCP arm first starts
 * the server its config names and asks for its tools: when that fails, the arm is broken, and it
 * says so without spending a run.
 */
function sweep({ variant, tasks, runs, claudeBin, model, timeoutMs, env, transcriptDir }: Sweep): Attempt[] | { broken: string } {
  const toolDir = installTool(resolve(REPO_ROOT, variant.bin), toolOf(variant));
  const modality = variant.modality ?? 'cli';
  const mcp = modality === 'mcp' ? writeMcpConfig(toolDir) : undefined;
  if (mcp !== undefined) {
    const probed = probeServer(mcp.entry, agentEnv(env, toolDir));
    if ('reason' in probed) return { broken: `the ${variant.id} arm's MCP server (config: ${mcp.source}) did not start: ${probed.reason}; no agent run was spent on it` };
  }
  const attempts: Attempt[] = [];
  if (transcriptDir !== undefined) mkdirSync(transcriptDir, { recursive: true });
  for (const task of tasksFor(modality, tasks)) {
    for (let i = 0; i < runs; i++) {
      const workdir = mkdtempSync(join(tmpdir(), `bench-${task.id}-`));
      mkdirSync(workdir, { recursive: true });
      const attempt = runOne({ claudeBin, task, toolDir, workdir, model, timeoutMs, env, modality, ...allowedOf(variant), ...(mcp === undefined ? {} : { mcp }) });
      if (transcriptDir !== undefined) writeFileSync(join(transcriptDir, `${variant.id}-${task.id}-${String(i)}.jsonl`), redact(attempt.transcript, env));
      attempts.push(attempt);
    }
  }
  return attempts;
}

/**
 * A `claude` that authenticates and then fails every single run is the one shape this axis
 * could not tell apart from a measurement. `runOne` returns zeros on a dead run, so the
 * axis reported `measured` with a tokens median of 0, a turns median of 0 and a ratio of
 * 0/0 — and only the accidental NaN stopped the document, as a crash rather than a skip.
 * `record.ts` requires a reader to be able to tell "we measured nothing" from "we measured
 * and it was zero"; nothing came back, so nothing was measured, and the axis says so the
 * same way a missing credential does.
 */
export function nothingCameBack(variant: Variant, attempts: readonly Attempt[], claudeVersion = ''): string {
  const onlyChecks = attempts.every((a) => a.failure?.kind === 'check-failed');
  // "`claude` answered but nothing passed a check" was the sentence for every failure,
  // including 25 runs `claude` rejected before the model saw a prompt — which sent the
  // reader after the prompts. It is now said only when it is what happened.
  const what = onlyChecks
    ? "`claude` answered but nothing it produced passed a task's own check"
    : '`claude` did not complete them';
  const version = claudeVersion === '' ? '' : ` — ${claudeVersion}`;
  const summary = summariseFailures(attempts);
  return `every one of the ${String(attempts.length)} ${variant.id} task-runs failed; ${what}, so this axis measured nothing${version}${summary === '' ? '' : `; ${summary}`}`;
}

/** Which `claude` ran: an unpinned global install moves under the harness between runs. */
function claudeVersionOf(claudeBin: string): string {
  const r = spawnSync(claudeBin, ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? `claude ${redact(excerptOf(r.stdout ?? ''))}` : '';
}

/**
 * What every record carries so two results files can be compared, or told apart: the model,
 * the agent's exact version, whether that is the version CI pins, and the environment rule.
 */
function invocationDetail(model: string, claudeBin: string): Detail {
  const version = claudeVersionOf(claudeBin);
  const pinned = pinnedClaudeVersion();
  return { model, claude: version, claudePinned: pinned !== '' && version.includes(pinned), env: AGENT_ENV_RULE };
}

/**
 * evals-record-not-run R6 — what a sweep the limit cut short says: how many runs did not run, why,
 * and the first one's words. One line, because it becomes `reason=…` in `$GITHUB_OUTPUT`.
 */
export function cutShort(variant: Variant, attempts: readonly Attempt[], claudeVersion = ''): string {
  const cut = attempts.filter((a) => a.notRun === true);
  const reasons = new Set(cut.map((a) => notRunReason(a.failure)));
  const reason = reasons.size === 1 ? [...reasons][0] : 'mixed';
  const version = claudeVersion === '' ? '' : ` — ${claudeVersion}`;
  return `${String(cut.length)} of ${String(attempts.length)} ${variant.id} task-runs did not run (${String(reason)}): "${cut[0]?.failure?.excerpt ?? ''}"; no model ran in them, and a sweep cut short compares a different task mix, so this axis measured nothing${version}`;
}

/** The arm's success rate over the runs that ran, ungated, with why the arm left no ratio. */
function armCutShort(variant: Variant, attempts: readonly Attempt[], detail: Detail): BenchRecord {
  const reason = cutShort(variant, attempts, String(detail['claude']));
  console.error(`\n⚠ ${reason}`);
  const ran = attempts.filter((a) => a.notRun !== true);
  const rate = ran.length === 0 ? 0 : round(ran.filter((a) => a.success).length / ran.length, RATIO_PLACES);
  return { axis: 'agent', variant: variant.id, metric: 'success-rate', unit: 'ratio', samples: ran.length, median: rate, p95: rate, note: reason, detail: { ...detail, notRun: attempts.length - ran.length, ...perTaskDetail(ran) } };
}

/** The arm's success rate with the reason it left no reading, ungated: `--check` stays green so the CLI arms' reading lands. */
function armNoReading(variant: Variant, attempts: readonly Attempt[], detail: Detail, reason: string): BenchRecord {
  console.error(`\n⚠ ${reason}`);
  const passed = attempts.filter((a) => a.success).length;
  const rate = attempts.length === 0 ? 0 : round(passed / attempts.length, RATIO_PLACES);
  return { axis: 'agent', variant: variant.id, metric: 'success-rate', unit: 'ratio', samples: attempts.length, median: rate, p95: rate, note: reason, detail: { ...detail, failed: attempts.length - passed, ...perTaskDetail(attempts) } };
}

/**
 * Why a sweep of the MCP arm that ran is still no reading of it, or nothing when it is one.
 *
 * - A run that started without the server is not a run of the arm, so one such run voids the
 *   reading: the comparison is every mapped task over MCP, not whichever runs found the server.
 * - Below the success floor the CLI arms are gated at, the medians are over survivors. A CLI arm
 *   there fails the job, which is right for the arm the band watches. The MCP arm failing the job
 *   cost the 2026-10-20 CLI reading too, so it leaves its success rate, ungated, and no ratio.
 */
export function armUnread(variant: Variant, attempts: readonly Attempt[]): string | undefined {
  const lost = attempts.flatMap((a) => (a.failure?.kind === 'mcp-unavailable' ? [a.failure] : []));
  const n = String(attempts.length);
  const [first] = lost;
  if (first !== undefined) return `${String(lost.length)} of ${n} ${variant.id} task-runs started without the demo MCP server ("${first.excerpt}"); a run without the server is not a run of the arm, so this reading has no ratio`;
  const passed = attempts.filter((a) => a.success).length;
  if (passed / attempts.length >= SUCCESS_FLOOR) return undefined;
  return `${String(passed)} of ${n} ${variant.id} task-runs passed their own check, below the ${String(SUCCESS_FLOOR)} floor the CLI arms are gated at; medians over the runs that survived are a different measurement, so this reading has no ratio`;
}

/** Every build in turn: its records, or the reason the axis measured nothing. */
function sweepAll(variants: readonly Variant[], common: Omit<Sweep, 'variant'>, detail: Detail): { records: BenchRecord[]; byVariant: Map<VariantId, Attempt[]> } | { reason: string } {
  const records: BenchRecord[] = [];
  const byVariant = new Map<VariantId, Attempt[]>();
  for (const variant of variants) {
    const attempts = sweep({ variant, ...common });
    // Only the MCP arm can be broken before it runs: its config names a server that did not start.
    if (!Array.isArray(attempts)) {
      records.push(armNoReading(variant, [], detail, attempts.broken));
      continue;
    }
    const lost = noReading(variant, attempts, detail);
    if (lost !== undefined && 'reason' in lost) return lost;
    if (lost !== undefined) {
      records.push(lost);
      continue;
    }
    byVariant.set(variant.id, attempts);
    records.push(...variantRecords(variant.id, attempts, detail));
  }
  return { records, byVariant };
}

/**
 * Why a sweep that ran is no reading, or nothing when it is one: for a CLI arm the reason the axis
 * measured nothing, for the MCP arm its ungated record.
 */
function noReading(variant: Variant, attempts: readonly Attempt[], detail: Detail): { reason: string } | BenchRecord | undefined {
  const claude = String(detail['claude']);
  const arm = variant.modality === 'mcp';
  // The MCP arm has failure modes the CLI arms do not (its config, a stdio server, two flags
  // `claude` must accept together). Its failing every run is a broken arm, not a reading of
  // nothing, so the week's CLI readings still land: the arm leaves an ungated record saying
  // why, and no ratio, so a lost week never counts toward the verdict.
  if (!attempts.some((a) => a.success)) {
    const reason = nothingCameBack(variant, attempts, claude);
    return arm ? armNoReading(variant, attempts, detail, reason) : { reason };
  }
  // Some runs measured and the limit stopped the rest (evals-record-not-run R6). A CLI sweep
  // with a hole in it compares two task mixes, so it is no reading at all. The MCP arm leaves
  // its ungated record and no ratio, as above, and the week's CLI readings stand.
  if (attempts.some((a) => a.notRun === true)) return arm ? armCutShort(variant, attempts, detail) : { reason: cutShort(variant, attempts, claude) };
  const unread = arm ? armUnread(variant, attempts) : undefined;
  return unread === undefined ? undefined : armNoReading(variant, attempts, detail, unread);
}

/**
 * Why the axis cannot run, checked before anything is spent: for an arm, that it is local-only
 * first, then the blockers every arm has, then that its CLI runs its own fixture.
 */
function stoppedBy(arm: Arm | undefined, env: NodeJS.ProcessEnv, claudeBin: string, variants: readonly Variant[]): string | undefined {
  const refused = arm === undefined ? undefined : localOnly(env, arm.variant.id);
  if (refused !== undefined) return refused;
  const blocked = blockers(env, claudeBin, variants);
  if (blocked.length > 0) return blocked.join('; ');
  return arm === undefined ? undefined : variants.map((variant) => preflight(arm, variant, env)).find((reason) => reason !== undefined);
}

/** An arm's own records, read against its earlier readings. */
function armRecordsOf(arm: Arm, swept: { records: BenchRecord[]; byVariant: Map<VariantId, Attempt[]> }, readingsDir: string | undefined, detail: Detail): BenchRecord[] {
  const id = arm.variant.id;
  const prior = armReadings(readingsDir ?? armResultsDir(id), id);
  return [...swept.byVariant].flatMap(([variant, attempts]) => armOwnRecords({ variant, attempts, records: swept.records, prior, detail }));
}

export function run(options: AgentOptions = {}): { records: BenchRecord[] } | { reason: string } {
  const arm = options.arm === undefined ? undefined : armOf(options.arm);
  const env = options.env ?? process.env;
  const variants = options.variants ?? (arm === undefined ? variantsFor(env) : [arm.variant]);
  const claudeBin = options.claudeBin ?? defaultClaudeBin();
  const stopped = stoppedBy(arm, env, claudeBin, variants);
  if (stopped !== undefined) return { reason: stopped };
  const model = modelFor(options.model, env);
  const transcriptDir = options.transcriptDir ?? (env['BENCH_AGENT_TRANSCRIPTS'] || undefined);
  const common = { tasks: options.tasks ?? readTasks(arm?.tasksDir), runs: options.runs ?? RUNS_PER_TASK, claudeBin, model, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS, env, transcriptDir };
  const detail = invocationDetail(model, claudeBin);
  const swept = sweepAll(variants, common, detail);
  if ('reason' in swept) return swept;
  // An arm runs alone: it has no off build to divide by, and no MCP arm beside it.
  if (arm !== undefined) return { records: [...swept.records, ...armRecordsOf(arm, swept, options.readingsDir, detail)] };
  const { records, byVariant } = swept;
  records.push(...ratioRecords(byVariant, detail), ...totalRecords(byVariant, detail));
  const mapped = tasksFor('mcp', common.tasks).map((t) => t.id);
  records.push(...armRecords(byVariant, mapped, detail, options.readings ?? priorReadings()));
  return { records };
}

/** How an arm run alone measured, for its document's `method` (D-20261101-b1-oxmutate-arm). */
export function armMethod(id: string): string {
  const arm = armOf(id);
  const tool = toolOf(arm.variant);
  const allowed = [`Bash(${tool}:*)`, ...(arm.variant.allow ?? [])].map((a) => `'${a}'`).join(' ');
  return `The ${id} arm, run alone on the owner's machine and never in CI: for each of its ${String(readTasks(arm.tasksDir).length)} tasks (\`benchmarks/tasks/${id}/\`), the same \`claude -p\` spawn as the CLI arms with \`--allowedTools ${allowed}\` and a hook that refuses any other Bash call, in a scratch directory with \`${arm.variant.bin}\` installed as \`${tool}\`, ${String(RUNS_PER_TASK)} times; a task's setup runs with that shim on PATH. Before the first run the arm runs \`${arm.preflight.join(' && ')}\`, and spends nothing if it fails. The task's own \`check\` decides success. Tokens, turns and success are absolute, with no ratio: the CLI has no build without burgee. \`cost-usd-total\` sums \`total_cost_usd\` as \`claude\` reports it. Once ${String(ARM_READINGS_FOR_GRADE)} readings are in \`benchmarks/results/agent-cli-bench-${id}/\`, the median of their success rates, with the range, is the grade, gated at ${String(SUCCESS_FLOOR)}.`;
}

export const method = `For each of the ${String(readTasks().length)} tasks and each of the two CLI builds, \`claude -p <prompt> --tools Bash --allowedTools 'Bash(demo:*)' --settings <file> --max-turns <n> --output-format stream-json --verbose --setting-sources project,local --strict-mcp-config\` — the \`claude\` pinned in \`.github/tools/claude-code\` when it is installed there — is spawned in a scratch directory with the build installed as \`demo\`, ${String(RUNS_PER_TASK)} times, in the caller's environment minus \`CI\`, \`GITHUB_*\`, \`RUNNER_*\` and \`ACTIONS_*\`; the task's own \`check\` decides success. Bash is the only built-in tool, and the settings file's PreToolUse hook (\`benchmarks/axes/bash-guard.ts\`) refuses every Bash call that is not \`demo\` with arguments, with no other shell syntax but \`2>&1\`, so the CLI's own output is the agent's only channel. Tokens are input + cache + output as the CLI reports them; turns is its \`num_turns\`, including runs that ended at the turn limit; a run that reported no usage is left out of the medians and totals and counted as a failure. The claims are settled on each build's tokens and turns summed over its task-runs, burgee's over commander's (per run, which is the ratio of the totals when both measured the same number); the pooled medians are reported beside them. The model and the \`claude\` version are recorded per results file, and a change of either starts a new band history. On the weekly schedule, a \`bench:agent\` PR and an owner's dispatch with \`mcp-arm\` set only (\`${MCP_ARM_OPT_IN}=1\`), a third arm, \`burgee-mcp\`, runs the same burgee build over \`--mcp\` on the ${String(tasksFor('mcp', readTasks()).length)} tasks that hold word for word without a shell, with \`--tools '' --mcp-config <file> --allowedTools mcp__demo\` in place of Bash and its hook, so no built-in tool at all, and every other flag the same; it is compared with \`burgee\` over those tasks only. The config takes the server's name and arguments from the demo's \`--mcp --print-config\` and starts the same shim; before the arm's first run the harness starts that server and asks for its tools, and a server that lists none spends no run. A run whose \`init\` event does not report the server \`connected\` is a failure in no median, and the arm leaves a ratio only when every run connected and at least ${String(SUCCESS_FLOOR)} of them passed.`;
