# Intent — native where measured, fewer process starts everywhere else

**Status:** draft · **Opened:** 2026-11-29 · **Owner:** @ofri-peretz

---

## What is wanted

Infrastructure moves to a faster language only where a measurement shows a CPU-bound path in a
short-lived process (PRINCIPLES rule 9; `.sdlc/research/native-when-it-pays.md`). Everywhere the
measured cost is process start or repeated work, the fix is to start fewer processes and do the
work once, not to change the language.

Done means each hot path we own carries one measured number (ms per call or per push), the cause
of that number (CPU, process start, I/O, repeated work), and the fix that matches the cause.

## Why now

Anthropic moved parts of its stack to Rust. That is a long-running, high-volume, CPU-bound server,
the case where native pays. Our hot paths are short-lived processes. Measured by
`packages/hookset/scripts/startup-bench/bench.mjs` (mean of 10 runs, numbers in its
`results.json`, 2026-11-30, cloud container, load 0.1):

| Command                                | Time    |
| :------------------------------------- | :------ |
| `/usr/bin/true`                        | 3.3 ms  |
| `node -e 0`                            | 31.3 ms |
| `guard-bash.mjs` (PreToolUse Bash)     | 42.1 ms |
| `stop-after-3.mjs` (PostToolUse)       | 52.3 ms |
| `verify-before-stop.mjs` (PostToolUse) | 99.5 ms |

On an idle machine Node's start is about 28 ms of each hook and the hook's own work 11–68 ms, so a
native port would save at most the start. Under heavy load the start cost grows for every
process alike: a first reading on 2026-11-29 on a laptop at load ~111 put `/usr/bin/true` at the
same ~120 ms as the Node hooks, but that run left no file, so its numbers are _unmeasured_ here
until the bench runs at that load. Either way the count is what
multiplies: each tool call starts 2–4 hook processes, and endpoint security scans each start.

Pre-push `weight-page` already runs esbuild (Go). It timed out at its 2m budget on a
changelog-only push because a `.md` under `packages/` counted as an input. The fix was its
trigger (this PR), not its language.

## Affected users and systems

- hookset's Claude hooks (`packages/hookset/claude/`), vendored into every Interlace repo.
- lefthook pre-push in burgee and the repos that copy it.
- Any future proposal to port a tool to Rust/Go: it cites a row of the table above first.

## Constraints

- JS/TS stays the surface; a native port ships the oxc way (per-platform optional deps, WASM
  fallback) and keeps the same CLI and output.
- Zero new runtime dependencies for the hooks.
- A hook that merges others must keep each one's exit code and blocking semantics.

## Success criteria

- Hook processes started per Edit and per Bash tool call: counted today, then cut (target: 1 per
  event, one dispatcher running every hookset check in-process).
- Per-tool-call hook ms at the same load, before and after.
- Pre-push wall time on a docs-only push and on a code push, before and after.
- A port proposal names a path measured CPU-bound in a short-lived process, or it is not opened.

## Open questions

- Does one dispatcher per event beat the startup cost of loading every check, at our check count?
- Which CI paths (lint, type-check, the scorecard) are CPU-bound rather than start-bound? Not
  measured yet; oxlint/tsgo are the native candidates if they are.
- Can Node's compile cache (`module.enableCompileCache`) cut the ~28 ms of each Node start (startup-bench)?
