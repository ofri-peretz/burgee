#!/usr/bin/env node
// Startup cost of each Claude hook against a do-nothing process, for the native-where-measured
// intent (.sdlc/intents/native-where-measured/). Each command runs RUNS times with a benign
// PreToolUse/PostToolUse payload on stdin; results.json keeps the mean, the load and the date.
// `node bench.mjs > results.json` from this folder refreshes it.
import { spawnSync } from "node:child_process";
import { loadavg } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RUNS = 10;
const NS_PER_MS = 1e6;
const TENTHS = 10;
/** One decimal place. */
const tenths = (n) => Math.round(n * TENTHS) / TENTHS;
const claude = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "claude");
const input = JSON.stringify({
  session_id: "startup-bench",
  hook_event_name: "PostToolUse",
  tool_name: "Bash",
  tool_input: { command: "ls" },
  tool_response: { exit_code: 0 },
});
const commands = [
  ["/usr/bin/true", "/usr/bin/true", []],
  ["node -e 0", process.execPath, ["-e", "0"]],
  ["guard-bash.mjs (PreToolUse Bash)", process.execPath, [join(claude, "guard-bash.mjs")]],
  ["stop-after-3.mjs (PostToolUse)", process.execPath, [join(claude, "stop-after-3.mjs")]],
  ["verify-before-stop.mjs (PostToolUse)", process.execPath, [join(claude, "verify-before-stop.mjs")]],
];

const rows = commands.map(([name, file, args]) => {
  const ms = [];
  for (let i = 0; i < RUNS; i++) {
    const start = process.hrtime.bigint();
    spawnSync(file, args, { input, stdio: ["pipe", "ignore", "ignore"] });
    ms.push(Number(process.hrtime.bigint() - start) / NS_PER_MS);
  }
  return { command: name, meanMs: tenths(ms.reduce((a, b) => a + b, 0) / RUNS) };
});

process.stdout.write(
  `${JSON.stringify(
    { measured: new Date().toISOString().slice(0, "YYYY-MM-DD".length), node: process.version, load1: tenths(loadavg()[0]), runs: RUNS, rows },
    null,
    2,
  )}\n`,
);
