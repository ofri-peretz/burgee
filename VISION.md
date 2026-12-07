# burgee: vision and purpose

Status: **accepted** (2026-12-06), written from Ofri's own answers. The
ecosystem vision and its key results are in interlace's
[`VISION.md`](https://github.com/ofri-peretz/interlace/blob/main/VISION.md). This file says what
burgee's share of it is. The roadmap is [`.sdlc/intents/README.md`](.sdlc/intents/README.md): one
intent per piece of work, each with its status and evidence.

## The vision

> **End-to-end tools for building and shipping JavaScript, free of dependencies, for the whole
> ecosystem.** They are proven first in Ofri Peretz's own commercial projects. Then they are
> offered to open-source projects as pull requests that adopt them.

Three things follow from that sentence:

- **End-to-end.** burgee covers the whole path of a tool: how it parses its input, prints,
  prompts and exits, and then how it is tested, reviewed, committed and released. A project
  should be able to replace a stack of small packages with one family that agrees on output
  modes, `--json` and exit codes.
- **Dependency-free.** Each package depends on nothing outside the burgee family, and most
  depend on nothing at all. Each one is a drop-in for the packages it replaces, graded by those
  packages' own test suites (`compat-oracle`).
- **Dogfooded, then adopted.** A package earns its README claims by running in production in our
  own commercial work first. Adoption comes from pull requests to open-source projects that
  switch them to it. No package exists only for us.

## What each package is for

| Package         | Its purpose                                                                                                                                                           | Replaces                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `burgee`        | Declare a command once. The person gets help, a script gets `--json`, and an agent gets an MCP server, all from the same declaration                                  | commander, yargs, meow                                           |
| `roundel`       | The colours a CLI carries: one decision about whether to colour, and named meanings (`error`, `hint`) rather than raw colours. Silent on a pipe or under `--json`     | chalk, picocolors, colorette, kleur, supports-color, yoctocolors |
| `flagstaff`     | Spinners, progress and live output on a terminal. On a pipe or under `--json` they become one line or one event per state change, so an agent's log keeps every state | ora, log-update, boxen, cli-table3                               |
| `caique`        | Prompts that are flags first: an agent passes the answer as a flag before it is asked, and with no terminal it gets an error naming the flag, so it never hangs       | @inquirer/core, @clack/prompts                                   |
| `controlroom`   | Full-screen terminal interfaces                                                                                                                                       | ink                                                              |
| `linegauge`     | Measures, wraps and truncates styled terminal text, grapheme-correct                                                                                                  | string-width, wrap-ansi, strip-ansi, slice-ansi, cli-truncate    |
| `paratext`      | Links, images, titles, clipboard and notifications in the terminal, each with a plain fallback                                                                        | ansi-escapes, terminal-link, term-img                            |
| `seniority`     | Config from flags, environment, files and defaults in one fixed order, and every value can say where it came from                                                     | cosmiconfig, lilconfig, dotenv, rc                               |
| `bellpull`      | Runs a child process and returns one structured result                                                                                                                | cross-spawn, which                                               |
| `closeout`      | Runs every exit handler exactly once, restores the terminal, holds shutdown to a deadline                                                                             | signal-exit, exit-hook, restore-cursor, cli-cursor, onetime      |
| `truefit`       | Validation whose schemas are data: checked without `eval`, or compiled ahead of time                                                                                  | zod                                                              |
| `contractdiff`  | Breaking-change diff, lint and code generation for API contracts                                                                                                      | openapi-typescript                                               |
| `oxmutate`      | Mutation testing on the oxc engine, run inside the project's own Vitest                                                                                               | Stryker                                                          |
| `truepass`      | Catches tests that stopped testing: focused, skipped, sleeping or retried tests, and weakened assertions                                                              | @vitest/eslint-plugin                                            |
| `triggerlist`   | A review checklist that the diff selects, so the reviewer sees only the items the change triggers                                                                     | danger                                                           |
| `replz`         | A benchmark for AI code reviewers, replayed from pull requests that later needed a fix                                                                                | promptfoo                                                        |
| `provedone`     | Each commit carries a receipt of the command that proved it, and a gate reads them                                                                                    | @commitlint/cli                                                  |
| `hookset`       | Git hook presets for AI coding agents, including a Claude Code pack that stops agents from skipping hooks                                                             | husky                                                            |
| `compat-oracle` | Internal, never published: runs the incumbents' own test suites against our drop-ins                                                                                  | none                                                             |

The first group (`burgee` to `truefit`) builds a tool. The second (`contractdiff` to `hookset`)
checks and ships one. Together they are the end-to-end path.

## Who it is for, and how we know we lead

**Market:** anyone building a CLI, and anyone who uses tools like `oxmutate` or `contractdiff`.
CLI authors come first, through `burgee` and its output packages.

**The headline number:** `burgee`'s pass rate on commander's own test suite. Second to it: the
count of outside CLIs built on burgee packages.

## Key results (to 2027-03-31)

| Key result                                                                   | Measured by                                                                       |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Headline:** `burgee` passes commander's own suite, and the rate only rises | `compat-oracle`, `benchmarks/results/cli-benchmarks/`                             |
| Outside CLIs (not ours, not forks) built on burgee packages                  | No instrument yet: outside dependents read from public lockfiles                  |
| Each other drop-in publishes its pass rate on the incumbent's suite          | `compat-oracle`, `benchmarks/results/`                                            |
| Each package runs in at least one of Ofri's commercial projects (dogfooding) | No instrument yet: packages per project, read from their lockfiles. Counted apart |
| Open-source projects adopt burgee packages through our pull requests         | No instrument yet: merged adoption PRs                                            |
| Companies using burgee packages: count and names                             | No instrument yet: a company-org public lockfile, or the company saying so        |
| Presubmit p90 of 5 minutes or less (29 min today)                            | interlace `npm run ai-sdlc:ci-duration`                                           |

Downloads, stars and followers are tracked as signals of credibility. They are never the
headline. Numeric targets for the rows without an instrument are set once it exists.
