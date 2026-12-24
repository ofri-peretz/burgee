# oxmutate

## 2.19.8

### Patch Changes

- [#2170](https://github.com/ofri-peretz/burgee/pull/2170) [`babfb1a`](https://github.com/ofri-peretz/burgee/commit/babfb1a29fb7a1a2d1763d99117a12080733b177) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The frozen oracle's `git diff --name-only` listing was split on `\n` only. A native Windows
  build of git leaves a trailing `\r` on each line, so the path never matched a changed test file
  built with `path.join`, and a test file edited on Windows was silently treated as unchanged.

- [#2175](https://github.com/ofri-peretz/burgee/pull/2175) [`340fd44`](https://github.com/ofri-peretz/burgee/commit/340fd4429fff4b9bd00c89b168255bd894e2458e) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The frozen oracle finds changed test files when git spells the repository's path differently from the project: a Windows
  short name, or a linked directory such as macOS's temporary folder. It found none before, and scored the change as if no
  test had changed. `changedTests` now lists paths with forward slashes on every platform.

## 2.19.7

### Patch Changes

- [#2155](https://github.com/ofri-peretz/burgee/pull/2155) [`d14223d`](https://github.com/ofri-peretz/burgee/commit/d14223d118a2d143d4257f69e6bbf9aa8e4b5c40) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `--since` selects the changed lines when the project is a subdirectory of the repository; it selected no mutant and passed. The git settings `diff.relative`, `diff.noprefix` and `diff.mnemonicPrefix` no longer change what `--since` selects, and `diff.relative` no longer hides changed tests from `--frozen-oracle`. A `--since` run that selects no mutant although the project has changed lines now says so on stderr.

## 2.19.6

### Patch Changes

- [#2059](https://github.com/ofri-peretz/burgee/pull/2059) [`a47978f`](https://github.com/ofri-peretz/burgee/commit/a47978ff75069fe26f4e0e624cb6e203e1493b21) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `incremental` now works with `testRunner: "command"`. Before, the command runner returned before the cache was
  written, so every run re-ran every mutant (lanai's pre-push: 202 mutants, 9 minutes, against a 5-minute hook
  timeout). A verdict is keyed on oxmutate, node, the lockfile, the options, the command and a hash of every file
  the sandbox copies, and is reused only while none of them changed. When every verdict is reused, the dry run is
  skipped too.

## 2.19.5

### Patch Changes

- [#2044](https://github.com/ofri-peretz/burgee/pull/2044) [`1dd0817`](https://github.com/ofri-peretz/burgee/commit/1dd08179916d4c5b687b496ab5b7bb569b74754b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The mutation sandbox no longer copies nested repositories or nested `node_modules`, and each run sweeps the sandboxes left by runs that were killed.

## 2.19.4

### Patch Changes

- [#2031](https://github.com/ofri-peretz/burgee/pull/2031) [`34077c0`](https://github.com/ofri-peretz/burgee/commit/34077c0fb0a024cf7ec97a4810f357cf7741fef8) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A run's volume is labelled with its repository path, and each run removes this machine's unused volumes whose repository is gone. A deleted worktree no longer leaves its install volume behind (33 of them had piled up to 31 GB on one machine).

## 2.19.3

### Patch Changes

- [#1961](https://github.com/ofri-peretz/burgee/pull/1961) [`88e21c2`](https://github.com/ofri-peretz/burgee/commit/88e21c2e24d72ae072cfd0aee2a9ff119eb86efa) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant switch that opens an expression statement no longer joins the line before it in code written without semicolons. The switch opened its line with `(`, so `const u = m ?? {}` followed by `tokens += u.a` became `const u = (…)(…)`, and the dry run failed with "Cannot access 'u' before initialization". Such a switch now leads with `void 0` and a comma: `void` cannot continue the previous line, and the comma leaves the statement's value as it was.

## 2.19.2

### Patch Changes

- [#1957](https://github.com/ofri-peretz/burgee/pull/1957) [`95571e8`](https://github.com/ofri-peretz/burgee/commit/95571e8bf5bb45990a1a8f3b936a0b3cdc180de4) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The command runner arms each mutant in the instrumented files as well as through the env, with one sandbox per worker, so a test host that runs code with no `process` (Claude Code's `claude plugin test`) sees the mutant. Before, every mutant survived there: subagent-gateway's `hooks/rules.ts` read 0% (688 survived) and now reads 71.95% (495 killed).

## 2.19.1

### Patch Changes

- [#1924](https://github.com/ofri-peretz/burgee/pull/1924) [`0fca0e4`](https://github.com/ofri-peretz/burgee/commit/0fca0e49e8197b5d4393581b9c1e14933e72c0ed) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Run from outside the project (`npx oxmutate` from npx's cache) under a DOM test environment such as jsdom, every mutant was a `RuntimeError` with no reason: inlining every dependency also sent oxmutate's own runner through Vite. Its own files are now left to Node, so those runs get real verdicts. A run in which every mutant ended in an error now exits 1 and says nothing was measured, and its score reads `n/a` instead of 100%.

## 2.19.0

### Minor Changes

- [#1857](https://github.com/ofri-peretz/burgee/pull/1857) [`092326b`](https://github.com/ofri-peretz/burgee/commit/092326be1c5939293f1a3cb545e414c520765439) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Memory cleanup you can configure, in container mode and on the host.

  - `resources.workerMemoryLimit` (`--worker-memory-limit`): a warm Vitest server holding more than its ceiling once a unit is done (its own memory and every process its tests started) is recycled, and the warm spare takes its slot, so a long run gives memory back instead of ending in an out-of-memory kill. No verdict changes. `'auto'` (the default) is 80% of the run's memory limit across the servers wherever the run has one (a cgroup limit, or the container oxmutate starts), and off elsewhere; it also takes a share (`'25%'`), a size (`'1.5g'`, `800` MiB) or `'off'`. The summary names how many servers were recycled and the most one held.
  - `container.cleanup` decides what a run leaves behind: `volume` (`keep`, `remove`, or `keep-on-failure` to look inside after a failed run; `--container-volume`), `failed: 'keep'` to keep a failed run's container for `docker logs` (`--keep-failed-container`), and `interrupt` (`--keep-on-interrupt`).
  - Every container of a run carries the run's own label, and SIGINT, SIGTERM or SIGHUP (Ctrl-C, a CI timeout, an agent stopping its job) removes exactly that run's containers before oxmutate exits 130, 143 or 129. Before, a SIGTERM to the host left the test run going in the engine, holding its memory.
  - A run whose container ends 137 is read back for the kernel's out-of-memory kill and says which limit it hit (`container.memory`, or the engine's VM) and what to change; a kill from outside says so instead.
  - `container.tmpSize` caps the `/tmp` tmpfs `readOnly` gives, whose pages count against `container.memory`.

### Patch Changes

- Updated dependencies [[`54403b9`](https://github.com/ofri-peretz/burgee/commit/54403b91c6a023db0c354c206e6d1c6c5bb40796), [`02f3ce0`](https://github.com/ofri-peretz/burgee/commit/02f3ce03b0075db5e0e99b991ad767dd2b396ccb)]:
  - burgee@2.2.3

## 2.18.6

### Patch Changes

- [#1825](https://github.com/ofri-peretz/burgee/pull/1825) [`c4002dd`](https://github.com/ofri-peretz/burgee/commit/c4002ddb498b27e035ebd94a8221e5c9b6fe73df) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A static mutant whose module a test imports under a stand-in `process` (one that emulates another
  platform with its own `env`) is now run armed and in that test. The runtime header read both the
  armed mutant and whether reads are tracked from `process.env` the first time instrumented code
  ran, so the stub hid them: the test was never counted as a reader and the mutant ran unarmed,
  which reported survivors that no test could kill. The test worker now sets both from the
  environment it started with.

## 2.18.5

### Patch Changes

- [#1807](https://github.com/ofri-peretz/burgee/pull/1807) [`93dd4dd`](https://github.com/ofri-peretz/burgee/commit/93dd4ddb64a540ceeaa2841fb1fe27709104f606) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A file with a regex literal that opens with `<!--` (`/<!--\s*x\s*-->/u`) now runs its mutants. Each Regex mutant was switched in as `(/<!--…/u)`, which the oxc in Vite 8's transform rejects as an HTML comment in a module, so the file failed to load during the dry run. Such a mutant is now emitted as `(0, /<!--…/u)`, with the same value.

## 2.18.4

### Patch Changes

- [#1772](https://github.com/ofri-peretz/burgee/pull/1772) [`9f6793d`](https://github.com/ofri-peretz/burgee/commit/9f6793d55e031284d37f66601dbf45ab78063092) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A fresh run held to its test's limit ([#1759](https://github.com/ofri-peretz/burgee/pull/1759)) is given 3x that limit in place, once,
  when its worker is busy but under half a core (blocked in a call, or starved by a loaded machine), as a warm run
  is: its stop at the small limit killed the server and re-ran at that same 3x. On a loaded machine that turned a
  test that passes into a Timeout where the whole-mutant budget had held it (one `pathe` mutant, `_glob.ts:461`,
  under 56 busy loops: a Timeout at 5 s where the old budget held to 65 s). A loop that burns its core is still
  stopped at the limit.

## 2.18.3

### Patch Changes

- [#1779](https://github.com/ofri-peretz/burgee/pull/1779) [`15d9269`](https://github.com/ofri-peretz/burgee/commit/15d9269472c695da2fb41b651b3f639e63b0103c) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A `.ts` file holding `-->` in a template literal (an HTML comment marker) now instruments. The safety-net reparse of the instrumented code used the path's Unambiguous source type, which lexes `-->` as an HTML comment and then rejects it in a module; it now reparses as the kind the source resolved to.

## 2.18.2

### Patch Changes

- [#1757](https://github.com/ofri-peretz/burgee/pull/1757) [`272adb7`](https://github.com/ofri-peretz/burgee/commit/272adb7262a292830f4e3a7e5dfc700052aeedf2) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Container mode: a full disk now gives one line naming the fix. A sync or install that fails with the volume nearly out of room exits with its own code and says so; `docker create`, `cp`, `volume create`, the host's `tar` and the copy back each name `oxmutate prune`, `docker|podman system prune` or the Podman machine's disk size. Podman's short-name refusal tells you to use a full image name, and "unable to connect to Podman socket" is reported as a daemon that is not running.

## 2.18.1

### Patch Changes

- [#1759](https://github.com/ofri-peretz/burgee/pull/1759) [`31a90ac`](https://github.com/ofri-peretz/burgee/commit/31a90acafe739c108dbf5b92f836956cf19a83ff) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A hang on a fresh worker is stopped at the limit of the test it hangs, as in a warm run ([#1704](https://github.com/ofri-peretz/burgee/pull/1704)), not at the budget
  of the whole mutant. The isolated run now marks each covering test with its dry-run time, and the watchdog holds
  the run to `timeoutMS` plus 3x that time; a mutant that went to a fresh worker first ([#1727](https://github.com/ofri-peretz/burgee/pull/1727)) had lost the
  per-test limit and paid the budget of the slowest test that covers it, 10 s for a hang in a 1 ms test. The re-run
  at 3x is 3x the same limit. Static mutants, which run every test of their files, keep the whole budget.

## 2.18.0

### Minor Changes

- [#1752](https://github.com/ofri-peretz/burgee/pull/1752) [`b9540f3`](https://github.com/ofri-peretz/burgee/commit/b9540f38739543f1099b3a791dc5b3666ee57b1b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - In container mode the default worker count is every core of the container but one, with no cap of eight
  (13 on a 14-core Docker VM, where the host default stays 8). The container's cores are its own, and a
  worker the kernel kills for memory is run again alone, so a neighbour's crash is no longer a verdict.
  `--concurrency` and the config's `concurrency` still win.

## 2.17.0

### Minor Changes

- [#1734](https://github.com/ofri-peretz/burgee/pull/1734) [`c70714b`](https://github.com/ofri-peretz/burgee/commit/c70714b91a0396ceef0fe3ff4120c98a46c5f921) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant whose worker went down is run once more, alone in a fresh worker with no sibling, before it
  is a RuntimeError. The crash may be a neighbour's: a mutant that allocates until the kernel kills a
  worker takes down whichever one is biggest, and the mutant it was running got the blame (pathe at 10
  and 13 workers: `_glob.ts:49:11` RuntimeError where a fresh worker says Killed). The lone run's verdict
  stands, a crash included, so a mutant that really takes its worker down stays a RuntimeError. A warm
  crash goes straight to its own isolated unit; a crash in an isolated unit or a confirmation is run
  again in the same pool. New cause `crashed` in `isolatedByCause` and in the summary line. Also: the
  re-runs of the 3x stages now count in `isolatedRuns`, so every isolated run has a cause again.

## 2.16.0

### Minor Changes

- [#1727](https://github.com/ofri-peretz/burgee/pull/1727) [`eba13b9`](https://github.com/ofri-peretz/burgee/commit/eba13b96fa248d812900d64cca3c2bffc8aea940) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant whose covering tests cost more to arm warm than a fresh worker costs to start goes to a fresh
  worker at once, with no warm run first, and so does a static mutant whose loader files' tests cost more
  than its live run. The estimate is read from the dry run (`src/fresh-first.ts`): a mutant's covering tests'
  own time, from 49 ms of it, and for a static mutant the time of every test of the files that load it, from
  278 ms. A fresh worker's verdict is the reference one, so nothing about such a mutant is confirmed later.
  On `pathe` that is the `glob.spec.ts` mutants and the static ones that load it: the warm phase drops from
  27 s to 6 s, the static phase from 51 s to 0.8 s, and the run from 199 to 230 s on 2.9.0 (219 s on the
  release before this) to 91 s, with the same verdicts a fresh worker gives; `ufo`, `defu` and `gen` run as before. `OXMUTATE_FRESH_FIRST=1` sends
  every covered mutant fresh, `=0` none. The report gains `stats.freshChosen`, `staticFresh`, `warmByFile`,
  `freshByFile`, `freshFirst` and `dryFiles`, the figures the estimate rests on.

  A failed step in the middle of a container install (`corepack enable && pnpm install && …`) now stops the
  sync. It did not: the shell ignores a failing command in the middle of an `&&` chain under `set -e`, so the
  install's stamp was written and the volume was never installed again, keeping whatever oxmutate it had.

### Patch Changes

- Updated dependencies [[`2c0b40e`](https://github.com/ofri-peretz/burgee/commit/2c0b40eb01d0243609a6d23a5740161be5f20fbf), [`2c0b40e`](https://github.com/ofri-peretz/burgee/commit/2c0b40eb01d0243609a6d23a5740161be5f20fbf), [`6a69ea5`](https://github.com/ofri-peretz/burgee/commit/6a69ea56bd6900cb4610b56e703c90092fed4aaf)]:
  - bellpull@2.0.3
  - burgee@2.2.0

## 2.15.1

### Patch Changes

- [#1711](https://github.com/ofri-peretz/burgee/pull/1711) [`205b23b`](https://github.com/ofri-peretz/burgee/commit/205b23bff7bf88736e8bf7c011ff9f68615990e1) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant that takes its worker down is a RuntimeError whose reason now says how the process ended:
  `the worker crashed while this mutant ran (signal SIGKILL)` for a kill from outside or the kernel's
  out-of-memory kill, `(exit code 134)` for a process that exited itself. A crash the mutant did not
  cause (a neighbour's memory pressure on a busy machine) can now be told from one it did. A crash in the
  isolated phase carries its reason too; before, only a warm crash did.

## 2.15.0

### Minor Changes

- [#1704](https://github.com/ofri-peretz/burgee/pull/1704) [`463e070`](https://github.com/ofri-peretz/burgee/commit/463e0704fa32edafee1bf5e9cee76b2dd2b75ce5) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A warm run is held to the limit of the test it is running, not to the budget of the slowest test that
  covers the mutant. The worker's progress mark now carries the running test's dry-run time, and the
  watchdog budgets on it with the formula it always used (`timeoutMS` plus the larger of `timeoutFactor`
  and 3 times the test's time, plus 250 ms, at most 5 s), and gives the in-place grace per test too. A
  mutant that blocks a 1 ms test for ever is stopped at that test's limit (about 2.3 s with the grace in
  the fixture) instead of that of a 1.5 s test that covers the same line (10 s). A stop is still re-run
  isolated at 3x before it is a Timeout, so a limit that is too short for a loaded machine costs a
  re-run, not a verdict. A limit a mutant earned in one test no longer shortens its limit in the next.
  New stat: `warmStopsMs`, how long each warm stop had run.

## 2.14.0

### Minor Changes

- [#1695](https://github.com/ofri-peretz/burgee/pull/1695) [`fbdb450`](https://github.com/ofri-peretz/burgee/commit/fbdb450e0d8e378b90872835108549fbffcb0a94) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The 3x re-runs run in the pool, not after it. A mutant the isolated phase stops at 1x (a watchdog stop
  or a slow kill) used to wait for the whole stage to drain, and then its 3x run, and every stopped
  confirmation its `recheck`, ran as a serial tail of two to five mutants on a pool of eight (pathe: 36
  to 38 s each). The stopped mutant's 3x run is now queued as its own unit the moment its unit ends, so
  it overlaps the stage. The verdict is still the 3x run's. `isolatedStages` reports a `rerun` or
  `recheck` stage inside its drain, with `at`, when its first run was queued. `bench/container.mjs`
  takes `--concurrency N`.

  pathe in container mode, two rounds each, alternating with the build before, on the same machine:
  259 s to 215 s (1.21x), every verdict equal.

## 2.13.0

### Minor Changes

- [#1693](https://github.com/ofri-peretz/burgee/pull/1693) [`a978842`](https://github.com/ofri-peretz/burgee/commit/a9788420a4fd254f0d45660a24bb940999d8cb14) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A polluted context is recovered inside the worker. When the unmutated test fails after mutants ran
  (a cache, a registry or a counter left behind), the worker used to be replaced and the rest of the
  unit split in two, each half a new Vitest worker. It now resets the module registry, collects the
  file again and runs the mutants no clean canary had vouched for once more from clean state, as a new
  worker would. The guards are two: `globalThis`, `process.env` and the built-in prototypes must still
  equal what they were when the file was collected, and the unmutated test must pass on the new
  collection; otherwise the worker is replaced as before. Files with a `beforeAll` or whose tests run
  once per collection keep the restart. `OXMUTATE_ISOLATE_POLLUTION=1` always restarts. New stat:
  `pollutionRecovered`.

  Every warm survivor is now confirmed from cold modules, not only those with two covering tests: a memo
  an earlier run filled (a glob cache) hid a mutant in the code that computed the value, so its verdict
  depended on its place in its unit. New stat `staleSurvivors`; `OXMUTATE_TRUST_WARM_SURVIVORS=1` keeps
  the old rule. `OXMUTATE_ISOLATE_ALL=1` runs every covered mutant armed from process start in a fresh
  worker, the reference a verdict is checked against.
  A confirmation whose mutant takes the worker down now makes its warm survivor a RuntimeError, as a fresh
  worker reports it. New stat `pollutionRefused`: why each remaining restart happened.

## 2.12.2

### Patch Changes

- [#1690](https://github.com/ofri-peretz/burgee/pull/1690) [`74c8d3f`](https://github.com/ofri-peretz/burgee/commit/74c8d3fa6ac7c681c774b0c00c4d153588191058) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Container mode, found by running it on real repositories. The forwarded `~/.npmrc` is staged
  world-readable (it is mode 0600, and the container has no capability to read another uid's file),
  so an install behind a token no longer dies with `EACCES`. A symbolic link to a directory is sent
  with the files. A run that failed no longer copies an earlier run's report back from the volume.
  A project whose Vitest config asks for `pool: 'forks'` keeps it (tests that call `process.chdir`
  need it). A dry run that ran nothing names what Vitest said, a Vitest older than 4.1 included; a
  failing dry run quotes its first error and, in a container, names `container.network` for a test
  that reached the network and `container.install` for tests that import build output the checkout
  does not have; a failed install names the lockfile and the registry login.

## 2.12.1

### Patch Changes

- [#1689](https://github.com/ofri-peretz/burgee/pull/1689) [`91e455b`](https://github.com/ofri-peretz/burgee/commit/91e455b7354221ddd2fe728450093d9d28c2451f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Survivor confirmation runs in fresh workers again by default; the live path of 2.10.0 is `OXMUTATE_LIVE_CONFIRM=1`. Measured on one build, live and fresh alternating (2026-11-20): on pathe the live path took 57.7 s for 122 confirmations against 21.7 s for 119 in fresh workers (the run took 360.7 s against 280.5 s), on ufo 1.2 s for 100 against 3.9 s. The live path also spreads a file's confirmations over the pool, and a static worker's own run of the file, which decided nothing, no longer runs the file's test bodies. The report gains `isolatedStages` (each stage of the isolated phase: mutants, wall time, peak concurrency), `liveConfirmByFile` and `staticFallbacks` (why static mutants went to fresh workers).

- [#1689](https://github.com/ofri-peretz/burgee/pull/1689) [`91e455b`](https://github.com/ofri-peretz/burgee/commit/91e455b7354221ddd2fe728450093d9d28c2451f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The run report's `x-oxmutate.stats` now says what the isolated phase was made of. `staticFallbacks` counts the static mutants a live worker handed back to a fresh one, by the reason it gave and the globals it named (pathe: 75 mutants, every one of them from two inline snapshots whose re-collected test has no running test to read). `isolatedStages` lists each stage of the phase (first, rerun, confirm, recheck, flaky) with its mutants, its wall time and the most units that ran at once, so a stretch on one core shows up as a stage with a peak of 1.

## 2.12.0

### Minor Changes

- [#1675](https://github.com/ofri-peretz/burgee/pull/1675) [`5b0d8b3`](https://github.com/ofri-peretz/burgee/commit/5b0d8b395367b81e56b452dbe1edb3d919ff795e) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `container` mode installs what a real project needs. The install gets the host's `~/.npmrc` (or
  `$npm_config_userconfig`) and `~/.yarnrc.yml`, and each variable they name, while the tests see none
  of it (`registryAuth`, off by default with a remote `host`), and `installEnv` is `env` for the install
  alone. oxmutate need not be a dependency of the project: unless `command` is set, the container
  installs the host's own version. `include` sends files git ignores that the tests need, such as
  `.env.test`. Yarn 2 and later installs with `--immutable`, and a bun lockfile asks for
  `container.image` and `container.install` instead of falling back to npm.

## 2.11.0

### Minor Changes

- [#1672](https://github.com/ofri-peretz/burgee/pull/1672) [`847bec0`](https://github.com/ofri-peretz/burgee/commit/847bec04cd2f7e540f0e9fac9a3c3122e6d14123) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `container` mode, further: `OXMUTATE_CONTAINER` or `~/.config/oxmutate/config.json` turns it on for
  every project on the machine (a project's own setting wins); after the first run only changed files
  are synced, and an unchanged repository syncs nothing; the install's npm, pnpm and yarn caches live
  in one shared volume (`cache`); `--since` and `--frozen-oracle` work inside; the containers run on
  gVisor when Docker has it; and `oxmutate prune` removes everything container mode made.

## 2.10.1

### Patch Changes

- [#1670](https://github.com/ofri-peretz/burgee/pull/1670) [`1d706e3`](https://github.com/ofri-peretz/burgee/commit/1d706e347f657555915cf13ec15ba236a8f5592f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A `beforeAll` or `afterAll` hook that times out or throws in the dry run now fails it with one line naming the hook's file and the fix, as a failing test does. Vitest skips every test under a failed hook, so before this every mutant of the code those tests covered was reported NoCoverage and the run passed. A mutant the warm run stopped as a runaway, with its worker busy, is now run isolated once at 3x its budget instead of at 1x and again at 3x: the verdict is the one the 3x run gave before, for one stop less (ufo's `punycode.ts`, a loop with no switch in it, spent 2.3 s of 9.2 s on the 1x stop).

## 2.10.0

### Minor Changes

- [#1668](https://github.com/ofri-peretz/burgee/pull/1668) [`5e2a797`](https://github.com/ofri-peretz/burgee/commit/5e2a797b281b7c2b6238c68eba7f573fb04360b8) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Survivor confirmation runs in a live worker. Each survivor with two or more covering tests is still
  re-run armed across its covering tests in each file, as Stryker runs it, but on the static path's
  machinery: the mutant armed from the file's collection, the modules re-evaluated under it, only its
  covering tests' bodies run (every test's hooks still run), with the same guards. Whatever the guards
  cannot vouch for, every timeout and every kill only by a test's own timeout goes to a fresh worker as
  before; `OXMUTATE_ISOLATE_CONFIRM=1` sends every confirmation there. The live runner now also hands a
  file to a fresh worker when it uses what it does not run the way Vitest does (retry, repeats,
  `test.fails`, concurrent tests, `aroundEach`/`aroundAll`, `onTestFinished`/`onTestFailed`,
  `context.skip()`), for static mutants too. New stat: `confirmLive`.

## 2.9.1

### Patch Changes

- [#1667](https://github.com/ofri-peretz/burgee/pull/1667) [`4a11c48`](https://github.com/ofri-peretz/burgee/commit/4a11c4813673a0b62b72f695df1f402044b9905e) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Faster runs on suites with a slow test, with the same verdicts. Flaky re-runs are now only for mutants a flaky test could have decided: a mutant killed by a steady test, in a file with no flaky test, is no longer re-run. On unjs/pathe 416 of 786 isolated runs were flaky re-runs. The dry run also gives each test 3x its `testTimeout` and `hookTimeout`, because counting coverage slows it: a test that passes in the project's own run no longer fails the dry run with "test(s) fail with no mutant active", or reads as flaky, from that slowdown alone. Mutant runs keep the project's own timeouts.

## 2.9.0

### Minor Changes

- [#1658](https://github.com/ofri-peretz/burgee/pull/1658) [`e37823b`](https://github.com/ofri-peretz/burgee/commit/e37823b57164c57d6b402f28bf19314cd2a31db0) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `container` runs with the host a black box: nothing of the host is mounted (the source goes in and
  the reports come out through `<engine> cp`), so the engine may be remote (`host`, `context`) or
  Podman. `source: 'git'` has the container fetch `HEAD`'s commit, so the host reads no project file.
  New keys: `context`, `host`, `source`, `remote`, `ephemeral`, `runtime`, `readOnly`, `user`,
  `platform`, `pull`, `pidsLimit` and `runArgs`. The oxmutate inside no longer receives the container
  flags, so it may be an older version.

- [#1658](https://github.com/ofri-peretz/burgee/pull/1658) [`e37823b`](https://github.com/ofri-peretz/burgee/commit/e37823b57164c57d6b402f28bf19314cd2a31db0) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `container`: run the mutation testing of any repository inside containers oxmutate starts,
  isolated from the host. `container: true` takes every default, a string names the image, and the
  full form sets the engine (docker, podman), image, network, install, setup, volume, cpus, memory,
  env, extra `run` arguments and the command. The repository's git files are synced into a named
  volume that keeps its own `node_modules` between runs; the run has no network by default; every
  container drops all capabilities and is labelled `dev.oxmutate`. The reports and the incremental
  file come back to the host. `--container`, `--container-image` and `--no-container` set it per run.

## 2.8.0

### Minor Changes

- [#1659](https://github.com/ofri-peretz/burgee/pull/1659) [`fe9807b`](https://github.com/ofri-peretz/burgee/commit/fe9807b2a3a5ca2026eb5cfd95b3385361dff8b3) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `incremental` keeps each test file's dry run too (roadmap 3.3): a run dry-runs only the test files
  whose module graph, mutants or Vitest config changed, and merges the rest from the incremental file.
  One kept file in twenty is run anyway and must agree, or the whole dry run runs again. The summary
  says how many test files were kept.

## 2.7.0

### Minor Changes

- [#1608](https://github.com/ofri-peretz/burgee/pull/1608) [`6dcc3ca`](https://github.com/ofri-peretz/burgee/commit/6dcc3ca96b20be9c9c300b121abd5916460dee89) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The governor's load hold: while the load average, less oxmutate's own busy servers, is past `resources.maxLoad` (default 1.5 × cores; `--max-load`), no new unit starts, until it falls under 80% of that. One server always runs, and a unit already running is never stopped. Where the OS reports no load average (Windows), busy cores are read from CPU time. Servers now start at a lowered OS priority; `resources.priority: 'normal'` (`--priority normal`) keeps the normal one. The summary reports how long starts were held.

- [#1608](https://github.com/ofri-peretz/burgee/pull/1608) [`6dcc3ca`](https://github.com/ofri-peretz/burgee/commit/6dcc3ca96b20be9c9c300b121abd5916460dee89) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `static.readers` is now on by default: a static mutant runs only in the test files that read its value, with one survivor in twenty audited in every loading file and the run failing on a disagreement. Set `static.readers: 'off'` or pass `--no-static-readers` to run every loading file, as before. The read-tracking dry run is skipped when no tracked module is loaded by more than one test file.

### Patch Changes

- [#1608](https://github.com/ofri-peretz/burgee/pull/1608) [`6dcc3ca`](https://github.com/ofri-peretz/burgee/commit/6dcc3ca96b20be9c9c300b121abd5916460dee89) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A server killed by the watchdog, or one whose coordinator died, now takes the processes its tests started with it. Each server leads its own process group (not on Windows), and a kill or a lost coordinator ends the group. Before, those processes were re-parented and lived on: 8 uvu runners from one 12-minute compat-oracle warm phase.

- [#1608](https://github.com/ofri-peretz/burgee/pull/1608) [`6dcc3ca`](https://github.com/ofri-peretz/burgee/commit/6dcc3ca96b20be9c9c300b121abd5916460dee89) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Each Vitest server's tests now write their temporary files (`TMPDIR`, `TMP`, `TEMP`) inside the run's work directory, which is removed when the run ends. A test interrupted by a kill never runs its own cleanup, and runs had left tens of thousands of entries in the system's temporary directory.

- [#1608](https://github.com/ofri-peretz/burgee/pull/1608) [`6dcc3ca`](https://github.com/ofri-peretz/burgee/commit/6dcc3ca96b20be9c9c300b121abd5916460dee89) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A warm run that passes its budget while its worker is blocked, not looping (under half a core: a synchronous child process, or module loading on a loaded machine), now gets the 3x its re-run would have had in place, instead of a server kill, a restart and that re-run. Loops are still stopped at the budget, waits inside a test are still a Timeout, and no test is waited on past 5 s. The summary counts these as `watchdog: N blocked run(s) given 3x their budget in place`.

## 2.6.2

### Patch Changes

- [#1611](https://github.com/ofri-peretz/burgee/pull/1611) [`82238a6`](https://github.com/ofri-peretz/burgee/commit/82238a6ae78ff694f60bb38ea5945622f6a06cf0) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The Stryker JSON report keeps a source file named `__proto__` as a file entry. It was assigned into a plain object, which set the report object's prototype instead of adding the file.

## 2.6.1

### Patch Changes

- [#1593](https://github.com/ofri-peretz/burgee/pull/1593) [`effc01d`](https://github.com/ofri-peretz/burgee/commit/effc01dd3df903a7ab308e3de52a02571957daac) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The npm description opens with the words people search for (for example "Terminal colors", "Exit hook", "Config loader"), and the migration clause now reads "Drop-in alternative to …".
- Updated dependencies [[`effc01d`](https://github.com/ofri-peretz/burgee/commit/effc01dd3df903a7ab308e3de52a02571957daac)]:
  - bellpull@2.0.1
  - burgee@2.1.3

## 2.6.0

### Minor Changes

- [#1591](https://github.com/ofri-peretz/burgee/pull/1591) [`6c3ab9c`](https://github.com/ofri-peretz/burgee/commit/6c3ab9c291f08c67c59e954bcc9d9e38eb6cee6e) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Workers no longer sit idle holding memory until a run ends. `resources.workerIdleTimeout` (ms, default 30,000; `--worker-idle-timeout`) closes a Vitest server that has had no unit for that long, the spare included, and starts a new one if work comes later; `0` keeps every server for the whole run, as before. `resources.warmWorkers: false` (`--cold-workers`) starts a server for each unit and closes it after: slower, and the least memory held. The summary names the servers closed for sitting idle. No server ever outlives its run.

## 2.5.1

### Patch Changes

- [#1588](https://github.com/ofri-peretz/burgee/pull/1588) [`8d16bf1`](https://github.com/ofri-peretz/burgee/commit/8d16bf1235fffb18bac1458bc86a475fb39464c3) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A deadlock is no longer called up to one sample (100 ms) before its confirm window has passed. The window opened at the start of the first quiet sample's span, which could begin before the wait was armed; it now opens no earlier than the wait itself.

## 2.5.0

### Minor Changes

- [#1585](https://github.com/ofri-peretz/burgee/pull/1585) [`a53af14`](https://github.com/ofri-peretz/burgee/commit/a53af1423955163800358a656dea37331c94fe41) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `static.readers: 'on'` (`oxmutate run --static-readers`): each static mutant runs only in the test files that read its value, as the tracking dry run of `static.readers: 'report'` found them. A value it cannot follow keeps every file that loads its module. It is a heuristic, off by default: one survivor in twenty runs again in every loading file, and one that fails there is reported Killed and the run exits 1. On a slice of a data-heavy file it took a run from 4,185 s to 1,169 s with every stable verdict unchanged.

## 2.4.0

### Minor Changes

- [#1582](https://github.com/ofri-peretz/burgee/pull/1582) [`a41d628`](https://github.com/ofri-peretz/burgee/commit/a41d628475a21f46f976aafbd653f72529d95927) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `static.readers: 'report'` (`oxmutate run --report-static-readers`): one more dry run, in which every module-level object or array literal that holds mutants reports which tests read each of its properties, and a summary line of how many tests the static phase would run if each static mutant ran only in the test files that read its value, against every file that loads its module. It is a report: no verdict changes, and runs without it are unchanged. On a slice of a data-heavy file (79 static mutants) it reported 21,291 tests against 63,674, 3.0x fewer.

## 2.3.0

### Minor Changes

- [#1579](https://github.com/ofri-peretz/burgee/pull/1579) [`a7c33ac`](https://github.com/ofri-peretz/burgee/commit/a7c33ac8b3bc16bf213be0655bb9be1f27506e15) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `static.budgetMs` (`oxmutate run --static-budget <ms>`): the most the static phase may take. Once it is spent no static unit starts; a static mutant still undecided is reported `Ignored`, with the reason `static mutant (static budget spent)`, and left out of the score. A kill found before that stands, and nothing is called Survived on part of its test files. The summary line says how many were left undecided. Unset, there is no limit.

## 2.2.0

### Minor Changes

- [#1566](https://github.com/ofri-peretz/burgee/pull/1566) [`926bff9`](https://github.com/ofri-peretz/burgee/commit/926bff919fb8df524b2daf3bef6b4582cd1fb2bc) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `oxmutate run --ignore-static` skips static mutants (module-level code), as the `ignoreStatic` config key already did: the run is faster and the score leaves them out. The summary now says what the static phase cost, or how many mutants `ignoreStatic` left out, and names the flag once that phase is half the run.

- [#1566](https://github.com/ofri-peretz/burgee/pull/1566) [`926bff9`](https://github.com/ofri-peretz/burgee/commit/926bff919fb8df524b2daf3bef6b4582cd1fb2bc) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `static.group` (`oxmutate run --static-group <n>`): arm up to `n` static mutants together in a test file that is not their first. A static survivor runs in every test file that loads its module, and most of those runs pass; a group's run that passes decides all of its members for that file at once, and one that fails is halved until each failing mutant is found alone. On a file of import-time data the static phase was 3.0x shorter with every verdict unchanged.

  It is off by default (`1`), because it is a heuristic: two mutants armed together can hide each other. Only mutants that change one value are grouped (strings, numbers, regexes), no two that touch the same source text, and one group survivor in twenty is run again alone on every run. One that fails alone is reported Killed and the run exits 1, naming the cause.

### Patch Changes

- [#1566](https://github.com/ofri-peretz/burgee/pull/1566) [`926bff9`](https://github.com/ofri-peretz/burgee/commit/926bff919fb8df524b2daf3bef6b4582cd1fb2bc) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A run no longer loses its result when its work directory cannot be removed. The directory was removed straight after the servers were told to close, while a worker could still write into it; a removal that met a write threw `ENOTEMPTY` and replaced the finished run with that error, and no report was written (seen at the end of a 60-minute run). The removal now retries, and a directory that still cannot be removed is named in a warning.

## 2.1.0

### Minor Changes

- [#1561](https://github.com/ofri-peretz/burgee/pull/1561) [`16b5e09`](https://github.com/ofri-peretz/burgee/commit/16b5e0925c7d45104736ecd430814f44fbaf4d0a) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `oxmutate run --ignore-static` skips static mutants (module-level code), as the `ignoreStatic` config key already did: the run is faster and the score leaves them out. The summary now says what the static phase cost, or how many mutants `ignoreStatic` left out, and names the flag once that phase is half the run.

## 2.0.2

### Patch Changes

- [#1547](https://github.com/ofri-peretz/burgee/pull/1547) [`95ffaeb`](https://github.com/ofri-peretz/burgee/commit/95ffaebf3e6675f551d7f1d2a6072b137d345756) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant whose only failing tests failed by their own timeout is run once more before it is reported. On a loaded machine a slow test times out with no help from the mutant, and that was scored Killed: 8 of 15 static mutants on one file, by tests that clone repositories, all of which survive a quiet run. A second run that passes is Survived; one that is slow again is a Timeout with its reason; a failed assertion in either run is Killed, as before.

## 2.0.1

### Patch Changes

- [#1532](https://github.com/ofri-peretz/burgee/pull/1532) [`4af62e4`](https://github.com/ofri-peretz/burgee/commit/4af62e42013c448e12fa7c7454c84e9b699588b3) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The warm runner writes its progress mark and its result records through descriptors it keeps open, instead of opening and closing both files for every mutant run. On a machine whose endpoint scanner inspects every file close, that open-and-close was most of the warm phase: on burgee's `paratext` (1,415 mutants, about 5,000 test executions) the warm phase fell from 25 s to under 10 s and the whole run from 38 s to about 20 s, with identical verdicts. The mark is padded over the last one, never truncated, and the watchdog reads it in place on every poll. A machine without such a scanner gains less.

- [#1532](https://github.com/ofri-peretz/burgee/pull/1532) [`4af62e4`](https://github.com/ofri-peretz/burgee/commit/4af62e42013c448e12fa7c7454c84e9b699588b3) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The run's stats say what the warm and isolated phases were made of. `warmUnitMs` is the warm servers' time and `warmArmedMs` the part of it inside test runs; the rest is starting workers, collecting files, canaries and hooks. `isolatedByCause` counts what sent each mutant to an isolated run: a static fallback, a watchdog stop, unfinished work, a re-run at 3x, a survivor's confirmation, or a flaky test. The summary prints both, for a phase that ran.

## 2.0.0

### Major Changes

- [#1491](https://github.com/ofri-peretz/burgee/pull/1491) [`5054fb7`](https://github.com/ofri-peretz/burgee/commit/5054fb72746ccb28bc08d63d9895a5aa2c50fa77) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Requires Node 22.13 or later; Node 18 and 20 are end-of-life. `engines.node` is now `>=22.13.0` (was `^20.19.0 || >=22.13.0`), and Node 22.13, 24 and 26 are the versions tested. `burgee migrate` now warns when a project's `engines.node` admits a Node below 22.13.0, and its suggested fix is `npm pkg set "engines.node=>=22.13.0"`.

### Patch Changes

- Updated dependencies [[`5054fb7`](https://github.com/ofri-peretz/burgee/commit/5054fb72746ccb28bc08d63d9895a5aa2c50fa77)]:
  - bellpull@2.0.0
  - burgee@2.0.0

## 1.6.2

### Patch Changes

- [#1483](https://github.com/ofri-peretz/burgee/pull/1483) [`3e69fb2`](https://github.com/ofri-peretz/burgee/commit/3e69fb2d8d068210347ac71d2886d6a4309859d1) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The package manifest names its author and publishes with `publishConfig` `{ "access": "public", "provenance": true }`. burgee's `homepage` is its landing page, https://burgee.interlace.tools. oxmutate gains `keywords`, so npm search finds it, and a `sideEffects` list (its CLI, its worker and its Vitest runner run on load), so a bundler can drop the rest. No code changes.
- Updated dependencies [[`3e69fb2`](https://github.com/ofri-peretz/burgee/commit/3e69fb2d8d068210347ac71d2886d6a4309859d1)]:
  - bellpull@1.0.11
  - burgee@1.10.2

## 1.6.1

### Patch Changes

- [#1481](https://github.com/ofri-peretz/burgee/pull/1481) [`a2902a0`](https://github.com/ofri-peretz/burgee/commit/a2902a0f1cbbbbb8d2e1c0d30ee58bf7329cf494) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The dry run no longer writes new entries into the project's snapshot files. To find run-once test files, the dry run runs a suite's first passing test a second time. That second run's `toMatchSnapshot()` counted as the test's second snapshot, and outside CI Vitest wrote it to disk: one dry run of burgee added 90 lines to two committed `.snap` files. The probe now resets the per-try state first, as the mutant loop does before each run.

## 1.6.0

### Minor Changes

- [#1477](https://github.com/ofri-peretz/burgee/pull/1477) [`79f6d4c`](https://github.com/ofri-peretz/burgee/commit/79f6d4cb099dc21444b37f4625aafa4b143a8639) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant whose only effect is an unhandled rejection or an uncaught error is now Killed, as a failing `vitest run` scores it; it was Survived. A suite that raises one with no mutant active is refused at the dry run, as a failing test is.

## 1.5.0

### Minor Changes

- [#1467](https://github.com/ofri-peretz/burgee/pull/1467) [`16938cb`](https://github.com/ofri-peretz/burgee/commit/16938cb03cbc4794efb90d90609d3964822d08c9) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The incremental cache can no longer reuse a stale verdict, and it checks itself on every run.

  - **The fingerprint now covers everything the verdict rested on:**
    - every project file the covering tests evaluated (their module graph, recorded in the dry run);
    - the test files that load a static mutant's module (before, a static mutant's fingerprint was its source alone);
    - oxmutate's version, Node's version, the lockfile, and the options that decide a verdict.

    Before, a change to a helper module a test imports left the cached verdict in place.

  - **Each run decides 5% of the reusable verdicts afresh.** If any disagrees with the cache on detected or not, the cache is rebuilt from that run (`stats.auditSampled`, `stats.auditDisagreed`).

## 1.4.0

### Minor Changes

- [#1465](https://github.com/ofri-peretz/burgee/pull/1465) [`5b4c3d1`](https://github.com/ofri-peretz/burgee/commit/5b4c3d151dae21912c0d7a4aec24179fada49e87) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant that writes into the project is caught after its unit, its write is put back, and the verdicts that could have run on the changed project run again.

  oxmutate snapshots the project's tracked files and the directories that hold them before the run. After each unit:

  - a changed or deleted tracked file is written back from the snapshot;
  - a new entry git does not ignore is removed;
  - the unit's verdicts, and those of the units running beside it, are dropped and re-run in halves, until the mutant that writes is alone in its unit.

  That mutant carries `wrote`, and `stats.diskWrites` counts the units. Scratch a suite keeps where git ignores it is left alone. Set `OXMUTATE_NO_DISKGUARD=1` to turn the guard off.

  The case this guards against is [#1453](https://github.com/ofri-peretz/burgee/pull/1453): a compat-oracle mutant overwrote its package's `package.json`, and every later mutant ran against a broken package for four hours.

## 1.3.0

### Minor Changes

- [#1463](https://github.com/ofri-peretz/burgee/pull/1463) [`a67cb8b`](https://github.com/ofri-peretz/burgee/commit/a67cb8b606163723cafc1dbc6f09bfdc9160f7cf) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A test that can never resume is a Timeout in about half a second, decided by its own worker instead of the watchdog's clock.

  Before, a promise nothing would settle, or input nobody would send, held its worker for the whole watchdog budget (10–12 s with `timeoutMS: 10000`), then cost a server respawn and often a 3× re-run. The worker now samples its own thread: its CPU, the other threads' CPU, Vitest calls in flight, pending timers (ref'd or not) and its native resources. When all of them stay quiet for the confirm window, the worker fails the test itself. A real timer, a child process, a socket or a busy loop is never called a deadlock.

  On caique's three most hang-heavy files (964 mutants, back to back at comparable load):

  - wall time: 1,308 s → 308 s
  - watchdog stops: 398 → 15
  - servers spawned: 405 → 22
  - no mutant changed between detected and undetected

  The status reason reads `its test deadlocked`, and `stats.deadlocks` counts them.

  A deadlock is also torn down. The unit ends where it was called; the verdicts no canary has vouched for go back, with the rest of the unit, to a fresh context; and the worker that holds the pending run is dropped, its timers and handles with it. A static batch goes back to the fresh-worker path.

  No single test execution is waited on for more than 5 seconds (`MAX_TEST_MS`). Every watchdog budget, including the 3× re-run of a busy stop, is capped at 5 seconds per test the run executes.

## 1.2.5

### Patch Changes

- [#1459](https://github.com/ofri-peretz/burgee/pull/1459) [`c3038d5`](https://github.com/ofri-peretz/burgee/commit/c3038d5ca4157132b7bc1abdef6d37db56fab793) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A test file that opens with plain tests and holds a RuleTester block further down is now found run-once. The dry run probed only each file's first passing test, which passes when run again, so the block's tests still restarted the context for every mutant. It now probes the first passing test of each suite.

## 1.2.4

### Patch Changes

- [#1455](https://github.com/ofri-peretz/burgee/pull/1455) [`d94e9b6`](https://github.com/ofri-peretz/burgee/commit/d94e9b6b3ddb1904a22a61edbb224249fcf3f40b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A test file whose tests can run only once per collection now gets a fresh copy of the test for each run after the first, instead of a context restart for every mutant. ESLint's RuleTester is the common case: it records each case as its test runs and fails one it has already seen ("detected duplicate test case"). oxmutate re-runs a test once per mutant and again unmutated as the canary, so each canary failed, read as pollution and restarted the context. On one eslint-plugin helper with 279 mutants that cost 13,868 restarts and 69 minutes. The dry run now runs each file's first passing test a second time. If that second run fails, each later run takes its copy of the test from a fresh collection of the file, made before the test starts. Only the test file is evaluated again, so a mutant's leftovers in the code under test still fail the canary. A file with `beforeAll` hooks keeps the restart, because a fresh collection's `beforeAll` never ran. Each fresh collection's `afterAll` hooks run once its file is done. Verdicts do not change.

## 1.2.3

### Patch Changes

- [#1449](https://github.com/ofri-peretz/burgee/pull/1449) [`ee9f7b1`](https://github.com/ofri-peretz/burgee/commit/ee9f7b10639d0c295b617dd491220b2062e5bd42) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - **The command runner's sandbox keeps a tsconfig `extends` that climbs out of the project resolvable.**
  The sandbox is a copy of the project under `<root>/.oxmutate-tmp/sandbox-*/`, two directories deeper
  than the project itself. A tsconfig's relative `extends` is resolved from the file that holds it, so a
  monorepo package's `"extends": "../../tsconfig.base.json"` pointed at nothing once copied, Vite failed
  to load the config, and the dry run stopped with "make the command pass on the unmutated project
  first" on a project whose command passes. Each copied `tsconfig*.json` now has its relative `extends`
  rewritten to reach the same file from its new place.

  Found running oxmutate over the eslint monorepo (`ofri-peretz/eslint`): every package there extends
  the root `tsconfig.base.json`, so `testRunner: "command"` could not start in any of them. With the
  fix, `eslint-plugin-vercel-ai-security`'s `require-max-steps` ran end to end: 165 mutants, 81.8%.

## 1.2.2

### Patch Changes

- [#1444](https://github.com/ofri-peretz/burgee/pull/1444) [`a96446c`](https://github.com/ofri-peretz/burgee/commit/a96446c7a0a9439a70d450c85d06d701af1d8d0d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A Vitest server whose run is killed while it is still loading Vitest now exits at once. Before, it listened for its coordinator going away only after Vitest had loaded, and on a busy machine that takes seconds. A server whose coordinator was already gone before it started also exits now.

## 1.2.1

### Patch Changes

- [#1436](https://github.com/ofri-peretz/burgee/pull/1436) [`a6b9f9a`](https://github.com/ofri-peretz/burgee/commit/a6b9f9aeec8962ee81bf96fb4cdd04c5dcf99077) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The watchdog now times each mutant by the real clock. Before, a test that froze the clock with `vi.useFakeTimers()` and never restored it made every later mutant in that file look as if it had been running since the freeze. The watchdog then stopped it however briefly it had run, and each stop cost a killed server and an isolated run. On a full caique run, such stops read 100 to 1,055 s "elapsed". Verdicts do not change, because a stopped mutant is decided again in an isolated run.

- [#1436](https://github.com/ofri-peretz/burgee/pull/1436) [`a6b9f9a`](https://github.com/ofri-peretz/burgee/commit/a6b9f9aeec8962ee81bf96fb4cdd04c5dcf99077) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The tarball no longer ships comments in its JavaScript. The build now runs the same comment stripper every other package in the family runs. Excluding the native core, the pack shrinks from 63,247 to 49,937 bytes gzipped. Declarations keep their summaries.

## 1.2.0

### Minor Changes

- [#1427](https://github.com/ofri-peretz/burgee/pull/1427) [`cbe1c2f`](https://github.com/ofri-peretz/burgee/commit/cbe1c2f1d57b65f42c041ed858633086dec5b219) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A mutant that leaves its test waiting on an idle worker is now a Timeout at its budget, as Stryker scores it. This changes verdicts. Such a test waits on something the mutant never lets happen, such as a prompt awaiting a keypress: the worker is inside the test body, its event loop still turns, and its server burns almost no CPU. Before, the watchdog re-ran it with 3x the budget, and it came out Killed only when the test's own timeout (Vitest's, 30 s in burgee) fell inside that window. On caique that was about 375 mutants. Those verdicts move from Killed to Timeout, and the mutation score does not change, because a Timeout counts as detected. A stop whose worker was busy, a loop or a slow test on a loaded machine, keeps its re-run at 3x. The watchdog tells the two apart from a heartbeat the test worker writes and from the server's CPU time over the last second: idle is a live heartbeat from inside a test body and under 25% of a core. A worker still loading its test file is never idle (`.sdlc/decisions/D-20261101-idle-stall-is-timeout.md`, `.sdlc/intents/oxmutate/stall.qnt`).

  The run's stats gain `staticMs`, the time spent deciding static mutants in live workers, and the summary line prints it. That time was missing before, so the phases now add up to the run. The stats also gain `idleStalls`. `OXMUTATE_DEBUG_WATCHDOG=1` prints each stop with its heartbeat age and CPU share.

## 1.1.0

### Minor Changes

- [#1374](https://github.com/ofri-peretz/burgee/pull/1374) [`6e1673b`](https://github.com/ofri-peretz/burgee/commit/6e1673b5c75229a341117c6b60d2b65225a8503f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Three fixes to the warm runner, each reproduced by a fixture, and one less waste. The first showed up as a
  pollution restart on nearly every mutant of a real suite; modelling the loop in Quint
  (`.sdlc/intents/oxmutate/canary.qnt`) then found the second.

  **File-level `beforeEach`/`afterEach` hooks now re-run between mutants.** Vitest 5 does not link a
  top-level `describe` back to its file, so the hook walk stopped at the `describe` and skipped the hooks
  at the top of the test file, where most suites reset their state. Every canary then ran on the previous
  mutant's leftovers, failed, and was reported as pollution: the unit's remaining verdicts were thrown
  away and re-run in a fresh context, one restart per mutant. On a Mongo-backed service suite each mutant
  cost seconds instead of the test's ~140 ms, and the spec-oracle verdicts from those runs were discarded.

  **No kill is decided on an earlier mutant's leftovers any more.** Once the canary interval had doubled,
  a mutant could run on state the mutant before it left behind (a cleanup function mutated to do nothing).
  When that run failed and the test's own `finally` cleaned up, the batch canary passed and the wrong kill
  was reported. A kill that follows unchecked runs is now checked at once: the canary runs, and the mutant
  is decided again from clean state. Survivors were already confirmed in isolation.

  **A mutant is armed through the test's own `beforeEach`, as Stryker arms it.** The dry run credits code a
  hook runs to the test, so a mutant in a fixture builder or a seed was planned for it, but the hooks ran
  before the mutant was armed: it always survived the warm run and was killed later by an isolated run in a
  fresh process. On a Mongo-backed suite that was 58 of 400 mutants; now the warm run kills them.

  **A unit no longer runs a mutant another unit has already killed.** Units are filtered against the kills
  known when a server takes them, not when they were built; most units wait in the queue while others run.
  On burgee/paratext warm executions fell from 6,548 to 5,209 and the warm phase from 85 s to 77 s, with
  every verdict unchanged (modelled in `.sdlc/intents/oxmutate/dispatch.qnt`).

  **Static mutants are decided in a live worker.** Each one used to get a fresh worker per test file that
  loads its module, about 80 ms of start-up around tests that take milliseconds. Now a live worker arms
  the mutant, resets the module registry (dependencies inlined) and collects the file again, so its tests
  run against modules evaluated under the mutant. A file whose own collection changes globals,
  `process.env` or a built-in prototype, a mutant that leaves such a trace, or an unarmed re-collection
  that fails sends the batch back to the fresh-worker path; `OXMUTATE_ISOLATE_STATIC=1` keeps that path
  for everything. burgee/paratext: 35 s to 17.5 s, 6.2x faster than Stryker 10, every verdict unchanged
  (modelled in `.sdlc/intents/oxmutate/staticwarm.qnt`, locked by the `static-const` and `static-leak`
  fixtures).

  **A mutator Stryker does not have: `NumericLiteral`.** Numbers are mutated the way PIT's "inline
  constant" does it: 0 becomes 1, 1 becomes 0, anything else n + 1, the off-by-one a test of a limit or
  an index should notice. Object and destructuring keys, types and enum members are left alone. On
  burgee/paratext that is 78 more mutants (1,446 against Stryker's 1,356), 19 of them survivors no
  Stryker run reports; on controlroom 70 more, 17 survivors. `--stryker-compat` leaves numbers alone, so
  it still produces Stryker's mutant set exactly.

## 1.0.3

### Patch Changes

- [#1364](https://github.com/ofri-peretz/burgee/pull/1364) [`8299218`](https://github.com/ofri-peretz/burgee/commit/8299218e54736c7343afab369160e7b19d2001a6) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A Vitest config with `projects` is mutation-tested. Each project resolves `runner` from its own inline config rather than from the options oxmutate passes, so such a suite ran with Vitest's runner, recorded no test, and the run stopped at "the dry run ran no tests". oxmutate now sets its runner on every project; each keeps its own pool.

## 1.0.2

### Patch Changes

- [#1354](https://github.com/ofri-peretz/burgee/pull/1354) [`9b9aac7`](https://github.com/ofri-peretz/burgee/commit/9b9aac7f9662d1488c4fa18f0a3e19e45e602ad5) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Graded against Stryker 10.0.0's own mutator specs (`npm run compat:mutation`): 236 of 236 pass, 4 that test Stryker's internals are listed as not applicable. Two fixes it found: `"use strict"` and other directive prologues are no longer mutated, as Stryker never mutates them; and a `switch` case mutant is reported as Stryker reports it (`case 1:`, its body emptied) rather than as the whole clause removed. What runs under each mutant is unchanged.

## 1.0.1

### Patch Changes

- [#1350](https://github.com/ofri-peretz/burgee/pull/1350) [`53512ae`](https://github.com/ofri-peretz/burgee/commit/53512aea54f0b4cb3ac62a4c877a07ac30951117) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Depend on `burgee` and `bellpull` by caret range (`^1.9.2`, `^1.0.10`), as every other family package does. 1.0.0 published `"*"`, which would install a future major of either under it.

## 1.0.0

### Major Changes

- [#1302](https://github.com/ofri-peretz/burgee/pull/1302) The first release: mutation testing
  for JavaScript and TypeScript on the oxc engine, run warm inside your own Vitest.

  - **Your Stryker setup, unchanged.** Reads `stryker.config.*` and writes Stryker's JSON report
    (schema 2), so `mutation-testing-elements`, dashboards and ratchets read it as they read
    Stryker's. Every Stryker 10.0.0 mutator family (all 17, Regex included), with Stryker's exact
    mutant set, and verdicts that agree with Stryker's on 99.9% of mutants across the suites
    measured. Also HTML, SARIF, clear-text and progress reporters; `// Stryker disable` with a
    reason; `buildCommand`, `dryRunOnly`, `dryRunTimeoutMinutes`, `allowEmpty`,
    `testRunnerNodeArgs`, `warnings`, the command runner (`testRunner: 'command'`) and the
    TypeScript checker (`checkers: ['typescript']`, on surviving mutants, with tsgo or tsc).
  - **One config file, the Vite+ way.** A `mutate` block in `vite.config.ts` beside `test`, typed
    by `/// <reference types="oxmutate/vite" />`. `defineMutate` types a block kept in its own file. `oxmutate.config.*` and `stryker.config.*` work too.
  - **Fast where Stryker spends its time.** The instrumenter is Rust and runs every file in
    parallel (35 ms for 720 mutants). Each covering test re-runs per mutant inside a live Vitest
    worker instead of a fresh run per mutant, on a work-stealing pool of warm servers.
  - **Correct where speed would cut corners.** A canary after mutants restarts a context a mutant
    polluted; survivors are confirmed with the mutant armed across the whole file; a watchdog stop
    is re-run at 3x before it is called a timeout; static mutants are re-run with the mutant armed
    from import; every instrumented file is re-parsed before it runs; and no server outlives its
    run.
  - **Built for CI and for agents.** `--since <ref>` (changed lines), `--shard i/n`,
    `--incremental`, `--frozen-oracle <ref>` (exits 1 when a change weakened its own tests),
    `oxmutate survivors --json`, `--json`, `--schema` and an MCP server (`--mcp`), and exit codes
    that mean one thing each.
  - **Formal methods as a second verdict.** Spec oracles replay a model's traces (Quint, or any
    tool that writes ITF) against each mutant, through a test that imports `oxmutate/spec`, and
    report the mutants only the model catches, each with the trace that caught it.
  - **Ignore rules as data**: `ignore: [{ call: 'console.*', reason }]` in place of ignorer plugins.
  - The native core ships inside the package for macOS (arm64, x64), Linux (glibc x64 and arm64,
    musl x64) and Windows (x64). Node `^20.19.0 || >=22.13.0`, Vitest 4.1 or later.
