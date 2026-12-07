# burgee: vision and purpose

Status: **accepted** (2026-12-06), written from Ofri's own answers. The
ecosystem vision and its key results are in interlace's
[`VISION.md`](https://github.com/ofri-peretz/interlace/blob/main/VISION.md). This file says what
burgee's share of it is. The roadmap is [`.sdlc/intents/README.md`](.sdlc/intents/README.md): one
intent per piece of work, each with its status and evidence.

## The vision

> **The home for JavaScript and TypeScript tooling: end-to-end, free of dependencies, for the
> whole ecosystem.** They are proven first in Ofri Peretz's own commercial projects. Then they are
> offered to open-source projects as pull requests that adopt them.

burgee is not only for CLIs. Any JS/TS tool we find worth building joins burgee: a CLI library,
a test tool like `oxmutate`, an API-contract tool like `contractdiff`, or whatever comes next.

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

| Package         | Its purpose                                                                                                                                                           | Replaces                                                         | Parity on the incumbent's own suite (floor)                  | Headline number                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `burgee`        | Declare a command once. The person gets help, a script gets `--json`, and an agent gets an MCP server, all from the same declaration                                  | commander, yargs, meow                                           | commander 1418/1418, yargs 816/816, meow 146/148             | Outside CLIs built on `burgee`                                                |
| `roundel`       | The colours a CLI carries: one decision about whether to colour, and named meanings (`error`, `hint`) rather than raw colours. Silent on a pipe or under `--json`     | chalk, picocolors, colorette, kleur, supports-color, yoctocolors | chalk 59/59, colorette 67/67, kleur 15/15, yoctocolors 78/78 | Outside projects that switched from chalk or picocolors                       |
| `flagstaff`     | Spinners, progress and live output on a terminal. On a pipe or under `--json` they become one line or one event per state change, so an agent's log keeps every state | ora, log-update, boxen, cli-table3                               | ora 223/223, log-update 99/99, boxen 213/213                 | Outside projects that switched from ora                                       |
| `caique`        | Prompts that are flags first: an agent passes the answer as a flag before it is asked, and with no terminal it gets an error naming the flag, so it never hangs       | @inquirer/core, @clack/prompts                                   | @inquirer/prompts 290/290, @clack 23/23                      | Outside projects that switched from inquirer or clack                         |
| `controlroom`   | Full-screen terminal interfaces                                                                                                                                       | ink                                                              | ink 1304/1304                                                | Outside projects that switched from ink                                       |
| `linegauge`     | Measures, wraps and truncates styled terminal text, grapheme-correct                                                                                                  | string-width, wrap-ansi, strip-ansi, slice-ansi, cli-truncate    | string-width 466/466, wrap-ansi 85/85                        | Outside projects that switched from string-width                              |
| `paratext`      | Links, images, titles, clipboard and notifications in the terminal, each with a plain fallback                                                                        | ansi-escapes, terminal-link, term-img                            | ansi-escapes 4/4, terminal-link 8/8                          | Outside projects that switched from ansi-escapes                              |
| `seniority`     | Config from flags, environment, files and defaults in one fixed order, and every value can say where it came from                                                     | cosmiconfig, lilconfig, dotenv, rc                               | cosmiconfig 242/243, dotenv 198/198                          | Outside projects that switched from cosmiconfig or dotenv                     |
| `bellpull`      | Runs a child process and returns one structured result                                                                                                                | cross-spawn, which, execa                                        | cross-spawn 68/68, which 5/5, **execa 0/1360**               | execa suite pass rate (0 of 1360 today)                                       |
| `closeout`      | Runs every exit handler exactly once, restores the terminal, holds shutdown to a deadline                                                                             | signal-exit, exit-hook, restore-cursor, cli-cursor, onetime      | signal-exit 134/135, exit-hook 21/21                         | Outside projects that switched from signal-exit                               |
| `truefit`       | Validation whose schemas are data: checked without `eval`, or compiled ahead of time                                                                                  | zod                                                              | not graded yet                                               | zod suite pass rate (not graded yet)                                          |
| `contractdiff`  | Breaking-change diff, lint and code generation for API contracts                                                                                                      | openapi-typescript                                               | fixture parity G1, in its own metrics                        | Projects moved off openapi-typescript (15.4M weekly installs, in maintenance) |
| `oxmutate`      | Mutation testing on the oxc engine, run inside the project's own Vitest                                                                                               | Stryker                                                          | not graded yet                                               | Projects that switched from Stryker                                           |
| `truepass`      | Catches tests that stopped testing: focused, skipped, sleeping or retried tests, and weakened assertions                                                              | @vitest/eslint-plugin                                            | not graded yet                                               | Outside repos running `truepass` in CI                                        |
| `triggerlist`   | A review checklist that the diff selects, so the reviewer sees only the items the change triggers                                                                     | danger                                                           | not graded yet                                               | Outside repos running `triggerlist` in CI                                     |
| `replz`         | A benchmark for AI code reviewers, replayed from pull requests that later needed a fix                                                                                | promptfoo                                                        | not graded yet                                               | AI reviewers scored on the published benchmark                                |
| `provedone`     | Each commit carries a receipt of the command that proved it, and a gate reads them                                                                                    | @commitlint/cli                                                  | not graded yet                                               | Outside repos whose commits carry receipts                                    |
| `hookset`       | Git hook presets for AI coding agents, including a Claude Code pack that stops agents from skipping hooks                                                             | husky                                                            | not graded yet                                               | Outside repos that switched from husky                                        |
| `compat-oracle` | Internal, never published: runs the incumbents' own test suites against our drop-ins                                                                                  | none                                                             | grades the rows above                                        | none                                                                          |

Parity is the floor, measured by `compat-oracle` (`packages/compat-oracle/baseline/`, read
2026-12-06): it must never fall. The headline number is what each package is trying to move, the
way `contractdiff` sets a baseline and a target for each metric in
[`metrics.md`](.sdlc/intents/contractdiff/metrics.md). Where the headline counts outside
projects, it is read from public lockfiles and excludes our own projects.

The first group (`burgee` to `truefit`) builds a tool. The second (`contractdiff` to `hookset`)
checks and ships one. Together they are the end-to-end path.

## Who it is for, and how we know we lead

**Market:** anyone building or using JS/TS tooling: CLI authors, and teams that test, check and
ship with tools like `oxmutate` and `contractdiff`. CLI authors come first, through `burgee` and its
output packages.

**The headline number:** `burgee`'s pass rate on commander's own test suite, **1418 of 1418
today**. At 100% it is held as a floor, so the number that moves is the second one: the count of
outside CLIs built on burgee packages.

## Key results (to 2027-03-31)

| Key result                                                                   | Baseline                | Target                                                             | Measured by                                                                       |
| ---------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Headline:** `burgee` passes commander's own suite, and the rate only rises | 1418/1418               | stays 100%, on commander 15 and the next major                     | `compat-oracle`, `benchmarks/results/cli-benchmarks/`                             |
| Outside CLIs (not ours, not forks) built on burgee packages                  | not measured            | 25                                                                 | No instrument yet: outside dependents read from public lockfiles                  |
| Each other drop-in publishes its pass rate on the incumbent's suite          | 37 of 41 suites at 100% | every graded suite at 100%; execa, zod and the second group graded | `compat-oracle`, `benchmarks/results/`                                            |
| Each package runs in at least one of Ofri's commercial projects (dogfooding) | not measured            | all 18 published packages                                          | No instrument yet: packages per project, read from their lockfiles. Counted apart |
| Open-source projects adopt burgee packages through our pull requests         | not counted             | 20 merged                                                          | No instrument yet: merged adoption PRs                                            |
| Companies using burgee packages: count and names                             | not measured            | 5 named                                                            | No instrument yet: a company-org public lockfile, or the company saying so        |
| Presubmit p90 of 5 minutes or less (29 min today)                            | 29 min                  | 5 min or less                                                      | interlace `npm run ai-sdlc:ci-duration`                                           |

Downloads, stars and followers are tracked as signals of credibility. They are never the
headline. Targets marked here are proposed defaults; Ofri sets the final ones.
