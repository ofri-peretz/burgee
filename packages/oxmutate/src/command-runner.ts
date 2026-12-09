/**
 * The command runner (Stryker's `testRunner: 'command'`): any test command, one process per
 * mutant, the escape hatch for a suite that is not Vitest. A non-zero exit kills the mutant, a run
 * past its budget is a timeout, and a zero exit is a survivor. There is no coverage, so every
 * mutant runs the whole command, as with Stryker's.
 *
 * An arbitrary command cannot be served sources from memory, so this is the one path with a
 * sandbox: a copy of the project under `<root>/.oxmutate-tmp/`, with the instrumented files
 * written into it, one copy per worker. Inside the project, as Stryker's `.stryker-tmp` is, so
 * module resolution walks up to the same `node_modules` (a monorepo's hoisted ones included). The
 * armed mutant reaches the instrumented code twice over: through `__OXMUTATE_ACTIVE_MUTANT__`,
 * which the runtime header reads, and written into each instrumented file (`armed`), for a test
 * host that runs code with no `process` (Claude Code's `claude plugin test`).
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { ambientRuntime, run as spawn } from 'bellpull';

import { ACTIVE_MUTANT_ENV, alive, env, NAMESPACE, pid } from './runtime.js';

export interface CommandMutant {
  id: string;
  status: string;
  statusReason?: string | undefined;
  testsCompleted?: number | undefined;
  /** Taken from the incremental cache, not run. */
  reused?: boolean | undefined;
}

export interface CommandRunOptions {
  root: string;
  command: string;
  /** Instrumented sources, absolute path in the project → code. */
  codeMap: Record<string, string>;
  concurrency: number;
  timeoutMS: number;
  timeoutFactor: number;
  dryRunTimeoutMinutes: number;
  /**
   * `incremental`: the verdicts file, and the key of everything outside the project a verdict
   * depends on (oxmutate, node, lockfile, options). Without coverage, a verdict here depends on
   * every file the sandbox holds, so a cached one is reused only while none of them has changed.
   */
  cache?: { file: string; key: string } | undefined;
}

const SANDBOX_DIR = '.oxmutate-tmp';
/** Stryker's default `ignorePatterns`, plus this sandbox. */
const SKIP = new Set(['node_modules', '.git', 'reports', 'coverage', '.stryker-tmp', SANDBOX_DIR]);

/**
 * A copy of the project under `<root>/.oxmutate-tmp/`, for the paths that need files on disk (the
 * command runner, the type checker). Inside the project so module resolution walks up to the same
 * `node_modules`; entry by entry, since a directory cannot be copied into itself.
 */
export function makeSandbox(root: string): string {
  const parent = path.join(root, SANDBOX_DIR);
  mkdirSync(parent, { recursive: true });
  sweep(parent);
  const sandbox = mkdtempSync(path.join(parent, `sandbox-${String(pid)}-`));
  for (const entry of readdirSync(root)) if (!SKIP.has(entry)) cpSync(path.join(root, entry), path.join(sandbox, entry), { recursive: true, filter: copied });
  rebaseExtends(root, sandbox);
  return sandbox;
}

/**
 * Below the root, neither a `node_modules` nor a nested repository (a directory holding `.git`, as
 * an agent's worktree under `.claude/worktrees/` does): a whole checkout with its own install made
 * each sandbox 271 MB and a run 13 minutes (lanai, 2026-12-07).
 */
const copied = (src: string): boolean => path.basename(src) !== 'node_modules' && !existsSync(path.join(src, '.git'));

/**
 * Removes the sandboxes of a run whose process is gone. A run killed outright (a hook's timeout,
 * SIGKILL) never reaches its `finally`, and what it left would be copied into, and linted with,
 * the next. Each sandbox carries its run's pid; a sandbox of a live run, this one's included, stays.
 */
function sweep(parent: string): void {
  for (const name of readdirSync(parent)) {
    const owner = /^sandbox-(\d+)-/.exec(name)?.[1];
    if (owner !== undefined && !alive(Number(owner))) rmSync(path.join(parent, name), { recursive: true, force: true });
  }
}

/** A relative `"extends"` that a tsconfig holds, quoted: the path is group 2. */
const RELATIVE_EXTENDS = /("extends"\s*:\s*")(\.{1,2}\/[^"]*)(")/g;

/**
 * A tsconfig's relative `extends` resolves from the file that holds it, and the sandbox sits two
 * directories deeper than the project, so one that climbs out of the project (a monorepo package's
 * `../../tsconfig.base.json`) would now point at nothing. Each copied tsconfig is rewritten to
 * reach the same file from its new place. `from` and `to` are the same directory, before and after.
 */
function rebaseExtends(from: string, to: string): void {
  for (const entry of readdirSync(to, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const copied = path.join(to, entry.name);
    if (entry.isDirectory()) rebaseExtends(path.join(from, entry.name), copied);
    else if (/^tsconfig.*\.json$/.test(entry.name)) {
      const text = readFileSync(copied, 'utf8');
      const rebased = text.replace(RELATIVE_EXTENDS, (_match, open: string, rel: string, close: string) => {
        const relative = path.relative(to, path.resolve(from, rel)).split(path.sep).join('/');
        return `${open}${relative.startsWith('.') ? relative : `./${relative}`}${close}`;
      });
      if (rebased !== text) writeFileSync(copied, rebased);
    }
  }
}

/**
 * The hash of everything a sandbox copy holds, as `makeSandbox` copies it: any change to a file the
 * command could read is a new key. `skip` is the cache file itself.
 * ponytail: one key for the whole tree, so one edited file re-runs every mutant; per-mutant keys
 * would need the command's file reads (the Vitest path's module graph) to be safe.
 */
export function treeHash(root: string, skip: string): string {
  const hash = createHash('sha256');
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const abs = path.join(dir, entry.name);
      if (abs === skip || (dir === root && SKIP.has(entry.name)) || !copied(abs)) continue;
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) hash.update(`${path.relative(root, abs)}\0`).update(readFileSync(abs)).update('\0');
    }
  };
  walk(root);
  return hash.digest('hex').slice(0, KEY_LENGTH);
}

/** As long as the coordinator's verdict keys. */
const KEY_LENGTH = 16;
type Cached = Record<string, { fp: string; status: string }>;

/** A first line that runs the file as a script (`#!/usr/bin/env node`): the arming goes after it. */
const SHEBANG = /^#![^\n]*\n/;

/**
 * Instrumented code with one mutant armed in it: a first statement sets the namespace's
 * `activeMutant` on `globalThis`, which the runtime header reads before the env. With no id, the
 * code is left as it is, for the dry run.
 */
export const armed = (code: string, id?: string): string => {
  if (id === undefined) return code;
  const shebang = SHEBANG.exec(code)?.[0] ?? '';
  return `${shebang}(globalThis.${NAMESPACE} || (globalThis.${NAMESPACE} = {})).activeMutant = ${JSON.stringify(id)};\n${code.slice(shebang.length)}`;
};

const MS_PER_MINUTE = 60_000;
/** How much of a failing dry run's output the error keeps. */
const OUTPUT_TAIL = 1500;
/**
 * The least slack a process-per-mutant run gets: Stryker's own default `timeoutMS`. oxmutate's
 * 500 ms default is sized for a warm in-process run; a fresh process's start-up varies by seconds
 * on a loaded machine, and at 500 ms the e2e fixture read false timeouts (2026-10-27).
 */
const PROCESS_SLACK_MS = 5000;

/** Runs the command over every mutant not already decided; returns the dry run's time. */
export async function runCommandMutants(o: CommandRunOptions, mutants: CommandMutant[]): Promise<{ dryMs: number; executions: number }> {
  // ── incremental: a verdict reached on this very tree, under the same command and key, stands ──
  const fp = o.cache ? createHash('sha256').update(`${o.cache.key}:${o.command}:${treeHash(o.root, o.cache.file)}`).digest('hex').slice(0, KEY_LENGTH) : '';
  const stored = new Map(Object.entries(o.cache && existsSync(o.cache.file) ? ((JSON.parse(readFileSync(o.cache.file, 'utf8')) as { mutants?: Cached }).mutants ?? {}) : {}));
  for (const m of mutants) {
    // Not a secret: a content hash of the project.
    const hit = stored.get(m.id);
    if (o.cache && m.status !== 'Ignored' && hit && Object.is(hit.fp, fp)) {
      m.status = hit.status;
      m.reused = true;
    }
  }
  const save = (): void => {
    if (!o.cache) return;
    const next = mutants.filter((m) => ['Killed', 'Survived', 'Timeout'].includes(m.status)).map((m) => [m.id, { fp, status: m.status }]);
    mkdirSync(path.dirname(o.cache.file), { recursive: true });
    writeFileSync(o.cache.file, JSON.stringify({ version: 1, mutants: Object.fromEntries(next) }));
  };
  if (mutants.every((m) => m.reused || m.status === 'Ignored')) {
    save();
    return { dryMs: 0, executions: 0 };
  }

  const workers = Math.max(1, o.concurrency);
  const sandboxes: string[] = [];
  try {
    for (let w = 0; w < workers; w++) sandboxes.push(makeSandbox(o.root));
    const arm = (sandbox: string, id?: string): void => {
      for (const [file, code] of Object.entries(o.codeMap)) writeFileSync(path.join(sandbox, path.relative(o.root, file)), armed(code, id));
    };
    // Stryker splits the command on spaces and runs it without a shell; so does this.
    const [command = '', ...args] = o.command.trim().split(/\s+/);
    const once = (sandbox: string, timeout: number, id?: string): ReturnType<typeof spawn> => {
      arm(sandbox, id);
      return spawn(command, args, { cwd: sandbox, runtime: ambientRuntime(), timeout, env: id ? { ...env, [ACTIVE_MUTANT_ENV]: id } : { ...env } });
    };

    const dryBudget = o.dryRunTimeoutMinutes * MS_PER_MINUTE;
    const dry = await once(sandboxes[0] as string, dryBudget);
    if (!dry.ok) {
      const why = dry.duration >= dryBudget ? `took longer than dryRunTimeoutMinutes (${String(o.dryRunTimeoutMinutes)})` : `exited ${String(dry.code)}`;
      throw new Error(`the command \`${o.command}\` ${why} with no mutant active: ${(dry.stderr || dry.stdout).trim().slice(-OUTPUT_TAIL)}. fix: make the command pass on the unmutated project first`);
    }
    const budget = Math.max(o.timeoutMS, PROCESS_SLACK_MS) + o.timeoutFactor * dry.duration;
    const queue = mutants.filter((m) => m.status !== 'Ignored' && !m.reused);
    let executions = 0;
    const worker = async (sandbox: string): Promise<void> => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        const r = await once(sandbox, budget, m.id);
        executions++;
        m.testsCompleted = 1;
        if (r.ok) m.status = 'Survived';
        else if (r.signal !== null && r.duration >= budget) {
          m.status = 'Timeout';
          m.statusReason = `the command ran past ${String(Math.round(budget))} ms`;
        } else m.status = 'Killed';
      }
    };
    await Promise.all(sandboxes.map(worker));
    save();
    return { dryMs: dry.duration, executions };
  } finally {
    for (const sandbox of sandboxes) rmSync(sandbox, { recursive: true, force: true });
  }
}
