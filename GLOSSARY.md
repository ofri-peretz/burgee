Ecosystem-wide terms: [Interlace GLOSSARY](https://github.com/ofri-peretz/interlace/blob/main/GLOSSARY.md). This file defines only terms local to burgee.

# Burgee

A CLI framework and family of zero-dependency packages that are drop-in for the incumbents they replace and serve humans and agents from one declaration.

## Language

**Family**:
The independently released packages under `packages/` that depend only on each other, never on a package outside it.
_Avoid_: Suite, ecosystem, monorepo packages

**Declaration**:
The `defineCommand` object that states a command once.
_Avoid_: Command definition, spec

**Projection**:
An output generated from one **Declaration**: help, `--json`, `--schema`, an MCP server, completions, types.
_Avoid_: Surface, view, export

**Effects**:
The `effects` field of a **Declaration** (`read_only`, and so on), which tells an agent what a command changes.
_Avoid_: Side-effect flag, permissions

**Envelope**:
The single JSON object `--json` prints on stdout.
_Avoid_: Payload, result object

**Compat oracle**:
The private `compat-oracle` package that grades each drop-in path with the incumbent's own test suite.
_Avoid_: Compat test, parity check

**Tier**:
A package's place in the layering: Engine, Output stack or Foundation, as the README's table names them.
_Avoid_: Layer, level

**Lane**:
One sub-agent, one branch and one set of owned path globs, enforced by `lane-boundaries-lock.test.ts`.
_Avoid_: Track, workstream

**Ledger**:
The per-entry files under `.sdlc/decisions/` and `.sdlc/gaps/`, written through `npm run ledger`.
_Avoid_: Log, tracker

**Receipt**:
The record on a commit of the command that proved it, written by **provedone**.
_Avoid_: Proof, trailer

**Done check**:
The command an intent names that must pass before it counts as done.
_Avoid_: Acceptance test, exit criteria
