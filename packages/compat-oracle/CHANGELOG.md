# compat-oracle

## 0.3.25

### Patch Changes

- [#2176](https://github.com/ofri-peretz/burgee/pull/2176) [`2ea1e5e`](https://github.com/ofri-peretz/burgee/commit/2ea1e5edaefcb86a7b5590d3fcf06dbd47abb3cc) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Two oracle processes can share one results file: it is renamed into place.

## 0.3.24

### Patch Changes

- [#2129](https://github.com/ofri-peretz/burgee/pull/2129) [`c986f84`](https://github.com/ofri-peretz/burgee/commit/c986f84a2a738d8cb33032a9a2e2712540faaec0) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - cli-truncate re-vendored at 6.2.1 (control 26 / 26, nine cases more than 6.2.0).
- Updated dependencies [[`c986f84`](https://github.com/ofri-peretz/burgee/commit/c986f84a2a738d8cb33032a9a2e2712540faaec0), [`c986f84`](https://github.com/ofri-peretz/burgee/commit/c986f84a2a738d8cb33032a9a2e2712540faaec0)]:
  - burgee@2.3.1
  - linegauge@2.3.0

## 0.3.23

### Patch Changes

- [#1861](https://github.com/ofri-peretz/burgee/pull/1861) [`5aa2329`](https://github.com/ofri-peretz/burgee/commit/5aa232997a1dc85c888c6783b3e531d8ac92b798) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `Host.links`: symlinks a suite reads are made per run beside the vendored suite (`writeLinks`), not committed. find-up's `fixture/directory-link -> .` loops, and a repository holding a loop cannot be downloaded as a GitHub action.
- Updated dependencies [[`54403b9`](https://github.com/ofri-peretz/burgee/commit/54403b91c6a023db0c354c206e6d1c6c5bb40796), [`02f3ce0`](https://github.com/ofri-peretz/burgee/commit/02f3ce03b0075db5e0e99b991ad767dd2b396ccb)]:
  - burgee@2.2.3

## 0.3.22

### Patch Changes

- [#1652](https://github.com/ofri-peretz/burgee/pull/1652) [`0da82d3`](https://github.com/ofri-peretz/burgee/commit/0da82d31cf340fe94f959649942ca913a69a521d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - openapi-typescript 7.13.0 is a host, `planned` and not claimed: its suite is vendored at the release tag, and a host may now say its published internals carry another extension (`dist/x.mjs` for the `src/x.js` a test imports).

## 0.3.21

### Patch Changes

- [#1564](https://github.com/ofri-peretz/burgee/pull/1564) [`593c0b4`](https://github.com/ofri-peretz/burgee/commit/593c0b4d1e26dd4f127df07e4bb1c12e60cd7d7a) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - string-width is re-vendored at 9.0.0, whose suite moved from ava to `node --test` and grew from 233 cases to 466. Its control is 9.0.0 itself, installed beside the suite (466 / 466), and the workspace root stays on string-width 8, which slice-ansi, wrap-ansi, cli-truncate, widest-line, boxen and ink still require.

  string-width 8.3.0's suite stays graded as `string-width-8`, against `linegauge/v8` (233 / 233, control 233 / 233).

- Updated dependencies [[`593c0b4`](https://github.com/ofri-peretz/burgee/commit/593c0b4d1e26dd4f127df07e4bb1c12e60cd7d7a), [`593c0b4`](https://github.com/ofri-peretz/burgee/commit/593c0b4d1e26dd4f127df07e4bb1c12e60cd7d7a)]:
  - flagstaff@2.0.2
  - burgee@2.1.1
  - linegauge@2.2.0

## 0.3.20

### Patch Changes

- [#1565](https://github.com/ofri-peretz/burgee/pull/1565) [`8ce7440`](https://github.com/ofri-peretz/burgee/commit/8ce74409fb843bda3147a5c38ab69909246ced55) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The competitor watch no longer opens an issue when a competitor's only change is the weight of its dependency tree and nothing we publish depends on that weight: a `surface` claim with no cited figure. The daily log still names the drift. A new version, tarball, file or export is still filed for every claim. See D-20261113-surface-weight-drift-is-not-news.

## 0.3.19

### Patch Changes

- [#1548](https://github.com/ofri-peretz/burgee/pull/1548) [`f190400`](https://github.com/ofri-peretz/burgee/commit/f190400f5e759373a662db67062bdd641ad3c8dd) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Re-vendored suites, each control level with its reference:

  - commander 15.1.0 (1418 / 1418) and extra-typings 15.1.0 (369 / 369);
  - slice-ansi 10.0.1 (129 / 129) and lilconfig 3.1.5 (81 / 81);
  - dotenv 18.0.10 (198 / 198);
  - clack 1.9.0 (23 / 23);
  - inquirer-prompts 8.8.0 (228 / 228) and inquirer-core 12.1.0 (47 / 47).

  dotenv's row gains a `dist/cli.cjs` entry, for the CLI bundle that 18.0.10's suite spawns. Without it every spawned `run` failed against dotenv itself.

- Updated dependencies [[`f190400`](https://github.com/ofri-peretz/burgee/commit/f190400f5e759373a662db67062bdd641ad3c8dd), [`f190400`](https://github.com/ofri-peretz/burgee/commit/f190400f5e759373a662db67062bdd641ad3c8dd), [`f190400`](https://github.com/ofri-peretz/burgee/commit/f190400f5e759373a662db67062bdd641ad3c8dd)]:
  - burgee@2.1.0
  - flagstaff@2.0.1
  - linegauge@2.1.0

## 0.3.18

### Patch Changes

- [#1411](https://github.com/ofri-peretz/burgee/pull/1411) [`e500294`](https://github.com/ofri-peretz/burgee/commit/e500294af9e3810f108039d637aef7162affb166) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - ora re-vendored at 10.0.0 (control 223 / 223), slice-ansi at 10.0.0 (control 106 / 106) and cli-truncate at 6.2.0 (control 17 / 17). slice-ansi and cli-truncate moved their suites from ava to `node --test`, and their rows follow. slice-ansi's pins move to what 10.0.0 resolves (`ansi-styles` 7.0.0, `string-width` 8.3.0) and add the `chalk` and `strip-ansi` its suite imports.
- Updated dependencies [[`e500294`](https://github.com/ofri-peretz/burgee/commit/e500294af9e3810f108039d637aef7162affb166), [`e500294`](https://github.com/ofri-peretz/burgee/commit/e500294af9e3810f108039d637aef7162affb166), [`e500294`](https://github.com/ofri-peretz/burgee/commit/e500294af9e3810f108039d637aef7162affb166)]:
  - burgee@1.10.0
  - flagstaff@1.8.0
  - linegauge@1.2.0

## 0.3.17

### Patch Changes

- [#1337](https://github.com/ofri-peretz/burgee/pull/1337) [`9bf2624`](https://github.com/ofri-peretz/burgee/commit/9bf2624f4ed6007fd8d745de4305cd6b3c6f6a95) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `@inquirer/core` re-vendored at 12.0.6 (control 46 / 46) and `@inquirer/prompts` at 8.7.5 with its ten prompts pinned at the releases it shipped with (control 222 / 222). Upstream renamed every suite file `*.test.ts` to `*.vitest.ts`, and the rows' `suiteFiles`, `testGlob` and editor exclusions follow the new names.
- Updated dependencies [[`9bf2624`](https://github.com/ofri-peretz/burgee/commit/9bf2624f4ed6007fd8d745de4305cd6b3c6f6a95)]:
  - burgee@1.9.2

## 0.3.16

### Patch Changes

- [#1322](https://github.com/ofri-peretz/burgee/pull/1322) [`b62cf2a`](https://github.com/ofri-peretz/burgee/commit/b62cf2a105ab901ded4fd6b38ef65598419f6962) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `--progress` names each host as its grade starts and ends, with its seconds, so a run that stalls says on which host. A host can declare `notGradedOn` platforms with a reason; it is not graded there and every run there prints it with that reason. ink is declared off `win32`.

## 0.3.15

### Patch Changes

- [#1303](https://github.com/ofri-peretz/burgee/pull/1303) [`ad27e9b`](https://github.com/ofri-peretz/burgee/commit/ad27e9b427ac60772f2c422704741380b3b3e2ff) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - twist's end-to-end suite stays skipped on Windows, now for twist's own reason: twist 0.0.5 loads each file with `import()` of a `D:\` path, which Windows refuses. The tsd and uvu suites run there.

## 0.3.14

### Patch Changes

- [#1298](https://github.com/ofri-peretz/burgee/pull/1298) [`9de86af`](https://github.com/ofri-peretz/burgee/commit/9de86af7a8b27d4aa717aa78b66e743f64925089) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Every spawn goes through `bellpull/cross-spawn` (`src/spawn.ts`), so `npm` starts as `npm.cmd` on Windows without a shell, and the `suiteDeps` runners (tsd, twist, uvu) run there. Grades are unchanged. Private, never published.

## 0.3.13

### Patch Changes

- [#1285](https://github.com/ofri-peretz/burgee/pull/1285) [`6570ff2`](https://github.com/ofri-peretz/burgee/commit/6570ff28a3aa8959548ee338dfb114cb9b7deab5) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - dotenv re-vendored at 18.0.9 (control 197 / 197), execa at 10.2.1 (control 1360 / 1360, `bellpull` 0 / 1360, still a ceiling), `@inquirer/core` at 12.0.5 (control 45 / 45) and `@inquirer/prompts` at 8.7.4 with its ten prompts pinned at the releases it shipped with (control 221 / 221). `editor`'s new case answers through the `editAsync` mock and is excluded by exact title with the other eleven.

## 0.3.12

### Patch Changes

- [#1255](https://github.com/ofri-peretz/burgee/pull/1255) [`676279a`](https://github.com/ofri-peretz/burgee/commit/676279ab67896b408a4acf5cd2c6418a7d88d01a) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A suite run by `uvu` is graded by the summary uvu prints, one file per run: a file uvu cannot load is one failure, and a run that ends with no summary is an error. A suite on `uvu -r esm`, which does not start on Node 24, runs with tsx where `esm` stood. The vendor step brings a sibling helper named with no extension (`./utils`) as `utils.js`. kleur is graded this way, 15 / 15 against a control of 15 / 15.
- Updated dependencies [[`e3b3a41`](https://github.com/ofri-peretz/burgee/commit/e3b3a41745ecdc853d741c457306c566541271b6), [`02e6f9f`](https://github.com/ofri-peretz/burgee/commit/02e6f9fcd779d892e7097659a6bd4c2f0e5b5a04), [`efc994e`](https://github.com/ofri-peretz/burgee/commit/efc994ea20dae1f31990a7afef9dfa3c34fee596), [`e3b3a41`](https://github.com/ofri-peretz/burgee/commit/e3b3a41745ecdc853d741c457306c566541271b6), [`e3b3a41`](https://github.com/ofri-peretz/burgee/commit/e3b3a41745ecdc853d741c457306c566541271b6), [`efc994e`](https://github.com/ofri-peretz/burgee/commit/efc994ea20dae1f31990a7afef9dfa3c34fee596), [`e739f18`](https://github.com/ofri-peretz/burgee/commit/e739f1822cfc196e280ee74c1a47c0d3543fc989)]:
  - flagstaff@1.7.4
  - linegauge@1.1.5
  - roundel@1.2.1
  - burgee@1.7.2

## 0.3.11

### Patch Changes

- [#1233](https://github.com/ofri-peretz/burgee/pull/1233) [`c92e417`](https://github.com/ofri-peretz/burgee/commit/c92e4173f40cb8547258544576c2d675173edd91) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A suite run by `twist` is graded by the counts twist prints, never by its exit code, which is 0 for a run of failures: colorette 2.0.20's suite exited 0 with 58 of its 67 cases failing against colorette itself. Each file runs on its own, a file twist cannot load is one failure, and a run that ends with no summary is an error. colorette is graded this way, 67 / 67 against a control of 67 / 67, in upstream CI's environment.

## 0.3.10

### Patch Changes

- [#1180](https://github.com/ofri-peretz/burgee/pull/1180) [`096d4ad`](https://github.com/ofri-peretz/burgee/commit/096d4ad3c62e556af14e4d171e9806a3d303dd0c) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A vendored suite's dependencies now install as of the release the suite was vendored at, not as of the day of the run. Each `.source.json` records `depsBefore`, the newest release the suite pins plus an hour, and the install passes it to npm as `--before`. On 2026-10-19 inquirer published new siblings under `@inquirer/prompts` 8.7.3's `^` ranges, and the control read 212 / 213 with nothing changed here. It reads 213 / 213 again. A tree installed before this is re-resolved once.
- Updated dependencies [[`af24328`](https://github.com/ofri-peretz/burgee/commit/af243288e27cbffbcffac18af7112172e46a003b), [`122635d`](https://github.com/ofri-peretz/burgee/commit/122635dce20998d1cba0eaa3c9df9c38bfd47c8b)]:
  - burgee@1.6.6
  - flagstaff@1.7.3
  - roundel@1.2.0

## 0.3.9

### Patch Changes

- [#1165](https://github.com/ofri-peretz/burgee/pull/1165) [`51fec1b`](https://github.com/ofri-peretz/burgee/commit/51fec1ba42ec7793b8a7e031d7936d50c4ce4177) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Yargs 17 is supported. Two new entry points serve programs written for yargs 17. yargs 17.7.3's own suite grades them 793 of 794, level with yargs 17 itself, whose one miss is the test harness's own manifest. `burgee/yargs/v17` is 17's `yargs`: `require()` returns 17's global instance, bound to `process.argv` and callable as the factory, and `import` returns the factory. `burgee/yargs/v17/yargs` is 17's `yargs/yargs`, the factory with `applyExtends`, `hideBin` and `Parser` on it. Both follow 17 where 18 differs: a locale stays as the program set it rather than being reset per instance, `commandDir()` walks depth first and hands `visit` the module itself, and from `require()` a command module without a `command` takes its file's name. `burgee migrate` now rewrites a project pinned to yargs 17 (`~17.7.2`, `^17`, or installed at 17.x) to these entries instead of leaving it alone as off-major. A program on 18 still imports `burgee/yargs` and bundles none of it: that entry grows by 20 B.

## 0.3.8

### Patch Changes

- [#1138](https://github.com/ofri-peretz/burgee/pull/1138) [`6b90ffe`](https://github.com/ofri-peretz/burgee/commit/6b90ffed8cd883b26f94fc3b690c1e2beb41ec83) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - execa re-vendored at 10.2.0: control 1360 / 1360, `bellpull` 0 / 1360, still a ceiling. dotenv re-vendored at 18.0.8: control 193 / 193. lilconfig re-vendored at 3.1.4, with `typescript` 5.9.3 as upstream now declares: control 77 / 77.
- Updated dependencies [[`28843a5`](https://github.com/ofri-peretz/burgee/commit/28843a536a3ec3bcd4b201a47436c4c672a16b65), [`6b90ffe`](https://github.com/ofri-peretz/burgee/commit/6b90ffed8cd883b26f94fc3b690c1e2beb41ec83)]:
  - burgee@1.6.3

## 0.3.7

### Patch Changes

- [#1086](https://github.com/ofri-peretz/burgee/pull/1086) [`0f685d4`](https://github.com/ofri-peretz/burgee/commit/0f685d4609892cf6d0bfaf4a13d53ad041a82ad1) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Commander 14 is supported. `burgee/commander/v14` is a new entry point for programs written for commander 14. Commander 14.0.3's own suite grades it 1331 of 1331, level with commander 14 itself. It is `burgee/commander` with the one behaviour the two majors differ on: the excess-arguments message stops at the count (`Expected 0 arguments but got 1.`), where 15 also names the surplus arguments. `burgee migrate` now rewrites a project pinned to commander 14 (`^14`, `~14`, or installed at 14.x) to `burgee/commander/v14` instead of leaving it alone as off-major. A program on 15 still imports `burgee/commander` and bundles none of it: this change leaves that entry's 55,648 B as it is, and the new one bundles to 55,997 B.
- Updated dependencies [[`db0ad9b`](https://github.com/ofri-peretz/burgee/commit/db0ad9b688790ec9979a52c2f76f45862800ef35)]:
  - burgee@1.6.1

## 0.3.6

### Patch Changes

- [#1037](https://github.com/ofri-peretz/burgee/pull/1037) [`50cc502`](https://github.com/ofri-peretz/burgee/commit/50cc5024df7a99ecd2dff33570eea21730b87b99) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `@inquirer/prompts`' graded drop-in is `caique/inquirer/prompts`, now 100 / 213. `burgee migrate` still reports it rather than rewriting it, because it is not level yet.
- Updated dependencies [[`50cc502`](https://github.com/ofri-peretz/burgee/commit/50cc5024df7a99ecd2dff33570eea21730b87b99), [`dc1d1d1`](https://github.com/ofri-peretz/burgee/commit/dc1d1d196bafa63df5580135a8c42b324480fc9e), [`dc1d1d1`](https://github.com/ofri-peretz/burgee/commit/dc1d1d196bafa63df5580135a8c42b324480fc9e)]:
  - burgee@1.6.0

## 0.3.5

### Patch Changes

- [#1039](https://github.com/ofri-peretz/burgee/pull/1039) [`3bd9a9e`](https://github.com/ofri-peretz/burgee/commit/3bd9a9eaba812776c87dbea1def87e850599219d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `burgee/commander/extra-typings` is a new entry point: a drop-in for `@commander-js/extra-typings`, graded 369 of 369 by its own tsd suite, level with the control. Its JavaScript re-exports `burgee/commander`, as extra-typings re-exports commander; its declarations are extra-typings 15.0.0's, ported with their MIT notice, so options and arguments are inferred from the strings that declare them and `.opts()` and an action's parameters are typed without a cast. `burgee migrate` now rewrites `@commander-js/extra-typings`.

  It bundles to 61,207 B, what `burgee/commander` bundles to, against 39,329 B for `@commander-js/extra-typings` plus `commander`: a re-exporting door takes `burgee/commander`'s position (D-20261012-extra-typings-inherits-front-end), and the overage is `commander-front-end-diet`'s to close.

- Updated dependencies [[`3bd9a9e`](https://github.com/ofri-peretz/burgee/commit/3bd9a9eaba812776c87dbea1def87e850599219d), [`c736740`](https://github.com/ofri-peretz/burgee/commit/c7367408fbed1b66e13172e71a39bf050afa2cdd), [`91a67e9`](https://github.com/ofri-peretz/burgee/commit/91a67e9f50bbad08d2335a66df0635fd31f6359f), [`264a413`](https://github.com/ofri-peretz/burgee/commit/264a413388d846178cea4176743cd65aa2b5d65a), [`582bc15`](https://github.com/ofri-peretz/burgee/commit/582bc15ec32466190f19db6f24c934e59cfb4012), [`4a62884`](https://github.com/ofri-peretz/burgee/commit/4a6288481a77dce34c496af5a5ffbaed900483c6), [`2fcd04e`](https://github.com/ofri-peretz/burgee/commit/2fcd04e7f5703f57b9698c2accc7e7c8ba80f097), [`e8e02fa`](https://github.com/ofri-peretz/burgee/commit/e8e02faec8df56dcd730407e570cb48a22454303)]:
  - burgee@1.5.0
  - flagstaff@1.6.0

## 0.3.4

### Patch Changes

- [#1021](https://github.com/ofri-peretz/burgee/pull/1021) [`dfc49be`](https://github.com/ofri-peretz/burgee/commit/dfc49be7c701959675f4808fd99cd0d5be9c38b1) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The oracle runs type-only suites. A host may declare `runner: 'tsd'`: its suite's own pinned `tsd` compiles the vendored files against the shim's declarations, and each assertion it recognises (`expectType`, `expectAssignable`, `expectError`, …) is one case, failing when an error falls inside it. An error outside every assertion — an `@ts-expect-error` that found nothing, an import the target lacks — is one more failure, never dropped. A file is never one case. The run is refused when the suite does not pin tsd in `suiteDeps` or has no `tsconfig.json` of its own, because tsd would otherwise resolve both by walking up the directory tree.

- [#1024](https://github.com/ofri-peretz/burgee/pull/1024) [`5d13c9f`](https://github.com/ofri-peretz/burgee/commit/5d13c9f428132689b9bc7846ca1b76d405b0854d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The tsd runner's end-to-end cases skip on Windows, where `installSuiteDeps` cannot start `npm` (`npm.cmd` needs a shell). No `suiteDeps` host is graded on Windows — the oracle's ratchet runs on ubuntu — and the grade's arithmetic (`tsdTap`) is still tested on every platform.

- [#1012](https://github.com/ofri-peretz/burgee/pull/1012) [`49d8e94`](https://github.com/ofri-peretz/burgee/commit/49d8e943ceaf8dcef14d43c0a70c2edec1a67816) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `@inquirer/prompts` is now graded: its ten prompts' own suites (8.7.3) are vendored and run against `caique/inquirer`, with a control of 213 of 213 against the real packages. `caique/inquirer` passes 0 of them today, because it exports `@inquirer/core`'s surface and none of the prompts yet, and `burgee migrate` reports `@inquirer/prompts` as a graded path that is not level, never rewriting it. The eleven `@inquirer/editor` cases are excluded by title: each answers the prompt through a mock of `@inquirer/external-editor`, which caique does not import.

  The oracle gains two host fields for it. `suiteFiles` lists a monorepo suite's files across several packages and vendors only those; `defaultExport` grades a suite that imports its prompt as a default against the named export a program migrates.

- Updated dependencies [[`bcc438a`](https://github.com/ofri-peretz/burgee/commit/bcc438ac3936ee1cd530931ea090c6a8bdd016b2), [`e0532b2`](https://github.com/ofri-peretz/burgee/commit/e0532b2cf298c183699621fc6e17e59373f83bad), [`a2e4f98`](https://github.com/ofri-peretz/burgee/commit/a2e4f98c5524f59c24c560130a8c9cfbcb961991), [`1357061`](https://github.com/ofri-peretz/burgee/commit/1357061168d836d87389dc0881b4a52df648cdc3), [`49d8e94`](https://github.com/ofri-peretz/burgee/commit/49d8e943ceaf8dcef14d43c0a70c2edec1a67816), [`bfe4ab8`](https://github.com/ofri-peretz/burgee/commit/bfe4ab8b13ff04293345a69007cad9e0cb81c678), [`d8569f5`](https://github.com/ofri-peretz/burgee/commit/d8569f53c31382a864d5a86b5a3b720b7918476f), [`45a70be`](https://github.com/ofri-peretz/burgee/commit/45a70bec5d1ace1345a883afe10a3a081b081711), [`206d2a8`](https://github.com/ofri-peretz/burgee/commit/206d2a8da4bbac20f5b6370989f103b3de86c2bf), [`35ded07`](https://github.com/ofri-peretz/burgee/commit/35ded075ffcc7175bc5dffb5b8d0210a584571f9), [`1968eb4`](https://github.com/ofri-peretz/burgee/commit/1968eb46feec57bb047a9c4a4288e0cf4442f4b2), [`65afee5`](https://github.com/ofri-peretz/burgee/commit/65afee5c96e4cae62dbb9b0ba28fab98fffdbf01), [`bcc438a`](https://github.com/ofri-peretz/burgee/commit/bcc438ac3936ee1cd530931ea090c6a8bdd016b2), [`ecb0a00`](https://github.com/ofri-peretz/burgee/commit/ecb0a00ca68e9a3b3584aefabb9dcf97e3ff967a)]:
  - burgee@1.2.0
  - flagstaff@1.3.0
  - roundel@1.1.0

## 0.3.3

### Patch Changes

- [#999](https://github.com/ofri-peretz/burgee/pull/999) [`a039b16`](https://github.com/ofri-peretz/burgee/commit/a039b16fd3c471816cf9a6aa1d106f8af0c4b98f) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The vendor step never copies a compiled executable. A file whose content is ELF, Mach-O or PE (magic bytes, never the name) is removed from the vendored suite and recorded under `omitted` in `.source.json` and in `PROVENANCE`; a lock fails if one appears under `vendor/`. execa 10.1.0's `test/fixtures/fast-exit-darwin` and `fast-exit-linux` leave the tree, and `write to fast-exit subprocess`, the one case that runs them, is excluded for ours and the control alike. An exclusion can now declare where the suite `registers` its case, so a machine that never registers it is not refused. execa reads control 1179 / 1179 and `bellpull` 0 / 1179 on every machine (was 1180 on ubuntu).
- Updated dependencies [[`079250e`](https://github.com/ofri-peretz/burgee/commit/079250ebc3e0cc511df1269060854711f686b5b4), [`733e5e0`](https://github.com/ofri-peretz/burgee/commit/733e5e0f1bbca8231275202df47fad2a9fe18944), [`bd1a544`](https://github.com/ofri-peretz/burgee/commit/bd1a5444bcc035aa6f2db24b435dee4d4d8fc5d7), [`a049bc2`](https://github.com/ofri-peretz/burgee/commit/a049bc2bee2a461b141d2eb2819cefbc01df7949), [`079250e`](https://github.com/ofri-peretz/burgee/commit/079250ebc3e0cc511df1269060854711f686b5b4)]:
  - burgee@1.1.0

## 0.3.2

### Patch Changes

- [#847](https://github.com/ofri-peretz/burgee/pull/847) [`6d3eda2`](https://github.com/ofri-peretz/burgee/commit/6d3eda268a7368acf9051ed31564813a2ac31c38) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - execa re-vendored at 10.1.0, whose suite moved from ava to `node:test`: the row runs under `node:test` one file at a time, and a host's `timeoutMs` now reaches node's `--test-timeout`. `conditionalCases` takes an `arch` list for a case the suite registers on one CPU only. Control 1180 / 1180; `bellpull` 0 / 1180, still a ceiling. dotenv re-vendored at 18.0.6: control 181 / 181.
- Updated dependencies [[`d80b2d0`](https://github.com/ofri-peretz/burgee/commit/d80b2d0f4a535400c6825b42ac2d8e1be2827f4e), [`6d3eda2`](https://github.com/ofri-peretz/burgee/commit/6d3eda268a7368acf9051ed31564813a2ac31c38), [`6ae533e`](https://github.com/ofri-peretz/burgee/commit/6ae533e4610c32bad557f5d74a24d0c9a0f07f7e), [`86d746f`](https://github.com/ofri-peretz/burgee/commit/86d746f398911b655a6f82a77615fb79c6c326c4), [`85dfea9`](https://github.com/ofri-peretz/burgee/commit/85dfea950dd4d743f5b074380a38d56fc5cd2d5b), [`6ae533e`](https://github.com/ofri-peretz/burgee/commit/6ae533e4610c32bad557f5d74a24d0c9a0f07f7e), [`d80b2d0`](https://github.com/ofri-peretz/burgee/commit/d80b2d0f4a535400c6825b42ac2d8e1be2827f4e), [`fd8e659`](https://github.com/ofri-peretz/burgee/commit/fd8e659076420852b954c8dc57828f575c1df8b8)]:
  - burgee@0.21.1
  - flagstaff@1.2.2
  - roundel@1.0.1

## 0.3.1

### Patch Changes

- [#845](https://github.com/ofri-peretz/burgee/pull/845) [`0b8c2fd`](https://github.com/ofri-peretz/burgee/commit/0b8c2fd8ae2da26b591cd4ec3f9a27f09c957acb) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A re-vendor keeps the files a host commits by hand. `Host.keep` lists paths under `vendor/<host>/` that no upstream release provides, and `vendor()` carries them from the directory it replaces across the staging swap. exit-hook keeps its unpacked incumbent under `node_modules/exit-hook/` and wrap-ansi keeps its `.gitignore` and `node_modules/`, which the re-vendor in [#794](https://github.com/ofri-peretz/burgee/issues/794) deleted.

## 0.3.0

### Minor Changes

- [#839](https://github.com/ofri-peretz/burgee/pull/839) [`7694faa`](https://github.com/ofri-peretz/burgee/commit/7694faa1328fb5db10eeea8ffc7b074ca667f82e) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Grade ink 8.0.0's `node:test` suite: the `node:test` runner takes `tsLoader` and a new `testConcurrency`, a host may set `suiteTimeoutMs`, and `rewrittenDirs` vendors a directory outside the tests with its imports rewritten. ink 6.8.0 stays graded as `ink-6`, and the compatibility page publishes the previous majors' exclusions.

### Patch Changes

- Updated dependencies [[`7694faa`](https://github.com/ofri-peretz/burgee/commit/7694faa1328fb5db10eeea8ffc7b074ca667f82e)]:
  - burgee@0.21.0

## 0.2.0

### Minor Changes

- [#827](https://github.com/ofri-peretz/burgee/pull/827) [`cd34546`](https://github.com/ofri-peretz/burgee/commit/cd345466edf47327be61a469eba5add35e1da2a2) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Grade boxen 9.0.0, dotenv 18.0.5 and clack 1.8.1 with passing controls: scoped release tags are cloned at the tag instead of falling back to the default branch, a side-effect `import './x.js'` is vendored as a sibling, a suite that tests the incumbent's build reaches it through `entries` and `selfExports`, and `migrated` sends a suite's other incumbent import to its burgee drop-in on a target run.

### Patch Changes

- Updated dependencies [[`cd34546`](https://github.com/ofri-peretz/burgee/commit/cd345466edf47327be61a469eba5add35e1da2a2), [`cd34546`](https://github.com/ofri-peretz/burgee/commit/cd345466edf47327be61a469eba5add35e1da2a2), [`4be8d59`](https://github.com/ofri-peretz/burgee/commit/4be8d5999875f7decb1963a91a0ad6cce3289176)]:
  - burgee@0.19.0
  - flagstaff@1.2.0

## 0.1.7

### Patch Changes

- [#816](https://github.com/ofri-peretz/burgee/pull/816) [`5230016`](https://github.com/ofri-peretz/burgee/commit/52300169a98ece41b3544e5316833464e63a7c83) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `controlroom/ink` negotiates the kitty keyboard protocol as ink does: pushed at once with `kittyKeyboard: { mode: 'enabled' }`, and in `auto` mode only once a known terminal answers the query, with every other byte handed back to stdin and the pop written at unmount. ink's own suite now passes 584 / 584. paratext's `csi` spells the protocol's three sequences (`kittyKeyboardPush`, `kittyKeyboardPop`, `kittyKeyboardQuery`).
- Updated dependencies [[`5230016`](https://github.com/ofri-peretz/burgee/commit/52300169a98ece41b3544e5316833464e63a7c83), [`5230016`](https://github.com/ofri-peretz/burgee/commit/52300169a98ece41b3544e5316833464e63a7c83)]:
  - burgee@0.18.0
  - flagstaff@1.1.1
  - roundel@0.6.3

## 0.1.6

### Patch Changes

- [#804](https://github.com/ofri-peretz/burgee/pull/804) [`385f2d9`](https://github.com/ofri-peretz/burgee/commit/385f2d910489c12be205238cc0153e18cab12ebe) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - compat-oracle grades two new incumbents: Ink's own suite at 6.8.0 (593 cases, plus 148 on the internals line) and `@inkjs/ui`'s at 2.0.0 (103 cases), each with a control run against the real package. Both target the `controlroom` root and read 0 until `controlroom/ink` exists. `@inkjs/ui` is graded the way `controlroom` will ask users to run it: unmodified, with `'ink'` resolved to the target.

  `burgee migrate` now reports `ink` as a graded drop-in path that is not level yet (`controlroom`, 0 / 593), and never rewrites it.

- [#809](https://github.com/ofri-peretz/burgee/pull/809) [`4f45dbf`](https://github.com/ofri-peretz/burgee/commit/4f45dbf339ee02e4c7721b0099b8b3f486bb86f3) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `controlroom/ink`: a drop-in for `ink` 6.8 — `render`, `renderToString`, `Box`, `Text`, `Static`, `Transform`, `Newline`, `Spacer`, every ink hook and `measureElement` — rendered by the program's own React through React's own reconciler (React 18 and 19), and laid out by a TypeScript port of yoga's flexbox for the props ink exposes, with no yoga. `react` and `react-reconciler` are optional peers: installed alone, the subpath refuses on first import with `E_PEER_MISSING` and `npm install react react-reconciler` as its `fix`, and the package root never loads either. Graded by ink's own suite at 576 of 584 cases and by `@inkjs/ui`'s at 103 / 103, with `'ink'` resolved to the drop-in.

  compat-oracle resolves a target's optional peers from the suite's own tree (`Host.peers`) and can serve a gated file's internal import from the target's own module (`Host.targetInternals`); both ink rows now grade `controlroom/ink`.

  `burgee migrate` reports `ink` → `controlroom/ink` as a graded drop-in path that is not level yet, and does not rewrite it.

- Updated dependencies [[`385f2d9`](https://github.com/ofri-peretz/burgee/commit/385f2d910489c12be205238cc0153e18cab12ebe), [`4f45dbf`](https://github.com/ofri-peretz/burgee/commit/4f45dbf339ee02e4c7721b0099b8b3f486bb86f3), [`f30e011`](https://github.com/ofri-peretz/burgee/commit/f30e011b129abe89c4c79706e4e6a7432c2fab7f), [`f30e011`](https://github.com/ofri-peretz/burgee/commit/f30e011b129abe89c4c79706e4e6a7432c2fab7f), [`91ba281`](https://github.com/ofri-peretz/burgee/commit/91ba281bb5a82b322d779ead5e6d1f7a1dc1ec3a)]:
  - burgee@0.17.2
  - flagstaff@1.1.0

## 0.1.5

### Patch Changes

- [#779](https://github.com/ofri-peretz/burgee/pull/779) [`ec04103`](https://github.com/ofri-peretz/burgee/commit/ec04103616b66bc1bab43f400a94c23f40358b9c) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `burgee/yargs` follows yargs 18.2.0 and passes all 816 of its tests (real yargs: 814). With `SHELL` naming fish, `--get-yargs-completions` answers `value<TAB>description` and offers choices verbatim, and `completion` prints the fish script (`> ~/.config/fish/completions/<app>.fish`). The zsh script's `zsh_eval_context` test no longer carries a stray quote, so an autoloaded function is called rather than re-registered — the fix 18.2.0 made. The façade's bundle is 3 bytes smaller than before, fish included.

  compat-oracle's yargs suite is re-vendored at `v18.2.0` (816 tests, twelve added), and `burgee migrate` names 18.2.0 as the yargs release `burgee/yargs` was graded at.

- Updated dependencies [[`ec04103`](https://github.com/ofri-peretz/burgee/commit/ec04103616b66bc1bab43f400a94c23f40358b9c)]:
  - burgee@0.17.1

## 0.1.4

### Patch Changes

- [#774](https://github.com/ofri-peretz/burgee/pull/774) [`b44f426`](https://github.com/ofri-peretz/burgee/commit/b44f426621ed799700cceda8c979de8f759f56b7) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `paratext/term-img` now takes a file path, as `term-img` does. `terminalImage('unicorn.jpg')` reads the file with `node:fs` and draws it, and a file `URL` works too. The read happens after the terminal check, so a path handed to a terminal that cannot draw it reaches your `fallback` (or `UnsupportedTerminalError`) without the file being opened. A missing file on a supported terminal throws `node:fs`'s `ENOENT`, as `term-img` does. The `Options` type is exported under term-img's name and is generic over what `fallback` returns, so a `fallback` that returns nothing type-checks.

  `paratext/term-img` now grades 18 / 18 against term-img 7.1.0's own suite, level with term-img itself. It was 12 / 18: the six cases that pass a path were refused under D-030. This supersedes D-030 for this subpath only (D-20260930-paratext-term-img-path). It is the only paratext entry that imports `node:fs`. The root `image()` still takes bytes, and a lock fails if `node:fs` reaches the root or any other entry.

  Because the row is level, `burgee migrate` now rewrites `term-img` to `paratext/term-img`.

- Updated dependencies [[`d901bcb`](https://github.com/ofri-peretz/burgee/commit/d901bcb082af3ce748aba39dd18944b3efa769ea), [`b44f426`](https://github.com/ofri-peretz/burgee/commit/b44f426621ed799700cceda8c979de8f759f56b7), [`b69d513`](https://github.com/ofri-peretz/burgee/commit/b69d5136ac6a49e6bf39178f73fbd89f3f4c2653), [`6195b99`](https://github.com/ofri-peretz/burgee/commit/6195b99344a21b4a05ab100fc38358deab229ce8), [`24300f4`](https://github.com/ofri-peretz/burgee/commit/24300f42455836e73ba36daaf400c4ab2f8d1893)]:
  - burgee@0.15.0
  - roundel@0.6.1
  - flagstaff@1.0.3

## 0.1.3

### Patch Changes

- [#764](https://github.com/ofri-peretz/burgee/pull/764) [`1817b62`](https://github.com/ofri-peretz/burgee/commit/1817b6286fae3943e79686a42dc635cca0f0cdda) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `caique/clack` now grades 16 / 16 against `@clack/prompts` 1.8.1's own suite, level with clack itself at 16 / 16. It was 16 / 17. The pass count did not change. The denominator did: one case, `guide.test.ts`'s `no prompt renders a guide when withGuide is globally false`, is now excluded by its exact title. It imports `updateSettings` from `@clack/core` and asserts that the prompts read that package's module state, so it grades `@clack/core` and not `@clack/prompts` (D-20260930-caique-clack-core-exclusion). The exclusion and its reason are on the compatibility page.

  Because the row is level, `burgee migrate` now rewrites `@clack/prompts` to `caique/clack`. It refuses a file that imports `box`, `progress` or `taskLog`, which `caique/clack` does not build, and leaves that file on clack. It does not rewrite `@clack/core`. So a migrated program that imports `updateSettings` from `@clack/core` is still changing clack's settings, and caique's prompts never read them. Import `updateSettings` from `caique/clack` instead.

- Updated dependencies [[`1817b62`](https://github.com/ofri-peretz/burgee/commit/1817b6286fae3943e79686a42dc635cca0f0cdda), [`ee2b2ce`](https://github.com/ofri-peretz/burgee/commit/ee2b2ce452a3c5469ebadcb637dcc23015e81d3f), [`6c2e9c5`](https://github.com/ofri-peretz/burgee/commit/6c2e9c5cee5d9962c0d75d84a766c76b76760f7f)]:
  - burgee@0.14.3
  - flagstaff@1.0.2

## 0.1.2

### Patch Changes

- [#760](https://github.com/ofri-peretz/burgee/pull/760) [`a115799`](https://github.com/ofri-peretz/burgee/commit/a1157991a5defddadfbea49ba8ea3bf161d4a832) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - chalk's graded release is 6.0.1: compat-oracle's vendored suite is re-vendored at `v6.0.1` (59 tests, one added), and `burgee migrate` names 6.0.1 as the chalk release `roundel/chalk` was graded at.

  B2 cold start also spawns `picocolors`, `roundel/tokens` and `roundel/chalk`, and gates roundel's R8 time bar — each colour entry within picocolors + 10 ms — as `cold-start-delta-ms`, the median of per-round differences.

- Updated dependencies [[`a115799`](https://github.com/ofri-peretz/burgee/commit/a1157991a5defddadfbea49ba8ea3bf161d4a832), [`a115799`](https://github.com/ofri-peretz/burgee/commit/a1157991a5defddadfbea49ba8ea3bf161d4a832)]:
  - burgee@0.14.2
  - roundel@0.6.0
  - flagstaff@1.0.1

## 0.1.1

### Patch Changes

- [#638](https://github.com/ofri-peretz/burgee/pull/638) [`e4c1f69`](https://github.com/ofri-peretz/burgee/commit/e4c1f6951dcbc73d581ce1edce4cf3f9ae183058) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `caique/clack` now carries `@clack/prompts`' prompts, not only `limitOptions`: `text`, `password`, `confirm`, `multiline`, `date`, `path`, `select`, `selectKey`, `multiselect`, `groupMultiselect`, `autocomplete` and `autocompleteMultiselect`, with `intro`, `outro`, `cancel`, `note`, `log`, `stream`, `spinner`, `tasks`, `group`, the `S_*` glyphs, `settings`/`updateSettings` and `isCancel`, under clack's names and options. They run on caique's own keypress loop and reach nothing outside this repository. Graded by clack's own suite at 16 / 17 (was 14 / 17; the control is 17 / 17): the one case left imports `updateSettings` from `@clack/core`, which caique does not depend on (D-152). The spinner animates only on a terminal outside CI and prints each message once anywhere else. `box`, `progress` and `taskLog` are not built. `burgee migrate` reports the new grade and, since it is not level with the control, still does not rewrite `@clack/prompts`.

- [#650](https://github.com/ofri-peretz/burgee/pull/650) [`9a72329`](https://github.com/ofri-peretz/burgee/commit/9a723299803d10d784bf20fa63425e741f750368) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Grade execa 10.0.1's own suite against `bellpull` as a ceiling: 0 / 1048, control 1048 / 1048
  (GAPS A10, D-160). A host may now declare `ceiling` — graded to publish a distance, never a
  drop-in `burgee migrate` rewrites to or reports — and an import may declare `namedOnly`, so a
  bare specifier is rewritten only where a module is named and not where the same word is a value.

- [#686](https://github.com/ofri-peretz/burgee/pull/686) [`fa0ff53`](https://github.com/ofri-peretz/burgee/commit/fa0ff53bb461e8c58a9085d8697ebc12d8709ab1) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `LAYERS` names thirteen more incumbents — the packages chalk, ora, terminal-link, inquirer, yargs, meow and string-width are built on (supports-color, ansi-styles, is-unicode-supported, is-interactive, cli-spinners, get-east-asian-width, supports-hyperlinks, `@inquirer/ansi`, find-up, escalade, read-package-up, cli-cursor, stdin-discarder) — so `layer-boundaries-lock` refuses a family package that depends on one.
- Updated dependencies [[`3e837cb`](https://github.com/ofri-peretz/burgee/commit/3e837cbd557735dd8823a54bd9f5cd03c8852221), [`1f9ad70`](https://github.com/ofri-peretz/burgee/commit/1f9ad70189396c701b17034a98fcd8f59fb700de), [`063025e`](https://github.com/ofri-peretz/burgee/commit/063025e5f9ca5ae30d4987989b23ee3248ce523e), [`8b6b1e0`](https://github.com/ofri-peretz/burgee/commit/8b6b1e04109c8dfb1bf7d623750dd3d415c996d3), [`e4c1f69`](https://github.com/ofri-peretz/burgee/commit/e4c1f6951dcbc73d581ce1edce4cf3f9ae183058), [`7f59bc2`](https://github.com/ofri-peretz/burgee/commit/7f59bc2a612aa71925d5eca1db96d44d9f488c9a), [`6ef8227`](https://github.com/ofri-peretz/burgee/commit/6ef822762f5ad19564215945d7e76aa329614585), [`d26728b`](https://github.com/ofri-peretz/burgee/commit/d26728b26b44cbcc5edafca6bf1a91acbd1e1d35), [`6ef8227`](https://github.com/ofri-peretz/burgee/commit/6ef822762f5ad19564215945d7e76aa329614585), [`8bc14e6`](https://github.com/ofri-peretz/burgee/commit/8bc14e644f02a28ce54333d683742f2fca027917), [`12fea8e`](https://github.com/ofri-peretz/burgee/commit/12fea8eae4d556b11dc693581cca73e16c2b633c), [`5b3dafa`](https://github.com/ofri-peretz/burgee/commit/5b3dafa8c94096d59a286d13ebc06ac30d75bfa5), [`e9f45d8`](https://github.com/ofri-peretz/burgee/commit/e9f45d85d9db5b2e3dcaa1e43f292a1281a6952a), [`6c7b55a`](https://github.com/ofri-peretz/burgee/commit/6c7b55a01ea2e3aa1993419f78fbf6858ade5f8b), [`620fc74`](https://github.com/ofri-peretz/burgee/commit/620fc74af013834ca6b15faa2772aeb94c5013b1), [`088cecc`](https://github.com/ofri-peretz/burgee/commit/088ceccb7dda1cbe878950c631f49f48980dd2e2), [`5052d67`](https://github.com/ofri-peretz/burgee/commit/5052d67489c4c58f610cf161f5cc50a0c8ef2263), [`4319563`](https://github.com/ofri-peretz/burgee/commit/4319563b902c9d968786196f495cf47e7d4d9d39), [`b74a24d`](https://github.com/ofri-peretz/burgee/commit/b74a24de9fa747b25aa1b405cff8958f7c42d0db), [`deffcc6`](https://github.com/ofri-peretz/burgee/commit/deffcc679cf3e97e0d2f538bc09c6810e478b80e)]:
  - burgee@0.14.1
  - flagstaff@1.0.0
  - roundel@0.5.5

## 0.1.0

### Minor Changes

- [#101](https://github.com/ofri-peretz/burgee/pull/101) [`0054016`](https://github.com/ofri-peretz/burgee/commit/00540168f7cdbdd50c7d903ce9a4c28585a989f8) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The upstream watch covers every declared competitor, not only the hosts with a vendored
  suite, and its issue says what our change should be.

  A package declares its competitors per subpath in `competitors.json`, holding the claim
  (`compat`, `weight` or `surface`) and the last-seen fingerprint — so an upstream release
  arrives as a git diff on a committed file. Competitors without a vendored suite are
  fingerprinted from the published tarball rather than a clone: downloaded, checked against
  the registry's own `dist.shasum`, and unpacked in memory by a tar reader written for the
  purpose, so no `npm install` runs and no upstream lifecycle script executes in a job that
  holds a token.

  Every number is tied to the bytes it came from. The tarball's `package.json` must name the
  package and version we asked for, and a disagreement throws rather than reporting a
  plausible figure — which is what a watch resolving the declared name `clack` would have
  done, since npm's `clack` is an unrelated placeholder at 0.1.0 and the prompts library is
  `@clack/prompts`.

  The daily issue gains a second half: which of our subpaths claims parity or a weight
  ceiling against that package, which published numbers are now stale and the file and line
  they are written on, and the `.changeset/*.md` body we should ship — with the bump derived
  from the kind of change. An added export on a graded façade is `minor`; a removed export,
  or a dropped entry point, proposes no bump at all, because following a removal is a
  decision rather than a follow.

### Patch Changes

- [#149](https://github.com/ofri-peretz/burgee/pull/149) [`0d2520b`](https://github.com/ofri-peretz/burgee/commit/0d2520b04d297880f7117e54757361d0e04018c4) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Count `optionalDependencies` when weighing a competitor's resolved tree. npm installs them, so a user gets them — optional means a failed build does not fail the install, not that the package is absent. cli-table3 0.6.5 declares `@colors/colors` optional, and walking `dependencies` alone reported 78,148 B across six packages where a `node_modules` holds 105,983 across seven. One of the nineteen competitors watched is affected.

- [#316](https://github.com/ofri-peretz/burgee/pull/316) [`c8acb28`](https://github.com/ofri-peretz/burgee/commit/c8acb2848714a1cbe3e26a2f9895d7498fb4f096) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A case the incumbent's own suite marks `test.failing()` — it cannot do the thing and says
  so — which the target then passes is counted as a pass, not a failure.

  ava reports a passing `test.failing` as `not ok`: from the incumbent's side an unexpected
  pass means a stale annotation to clean up. Read as a verdict on the target it is exactly
  backwards, and it held `slice-ansi` at 14 / 15 for a day on the strength of the one case
  `linegauge` does **better** — it round-trips an `OSC 8` hyperlink, which `slice-ansi`
  cannot.

  The denominator does not move: this is not an exclusion, which would shrink the suite and
  improve the rate without saying why. The case stays in, counted as the pass it is, keyed
  strictly on ava's own diagnostic so nothing else can trip it, and surfaced as `exceeded` on
  the report line — `(1 the host marks failing and we pass)` — because a reclassification
  nobody sees is a grader marking its own homework. A control run cannot reach it: there the
  incumbent really does fail the case and ava prints a plain `ok`.

- [#152](https://github.com/ofri-peretz/burgee/pull/152) [`8fb79f9`](https://github.com/ofri-peretz/burgee/commit/8fb79f934547b81e922dffae47c3e7defe0e6784) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - Measure `roundel/tokens` against picocolors in the weight axis. The roadmap's second bet — roundel ships under picocolors' weight — was the only headline comparison with no measured pair, resting instead on a budget of 3,300 described as "the ceiling is picocolors: 3.3 KB". Measured, it is 415 B against picocolors' 2,557 in a user's bundle, and 899 against 2,554 with every token imported.

- [#405](https://github.com/ofri-peretz/burgee/pull/405) [`72ee923`](https://github.com/ofri-peretz/burgee/commit/72ee9230964c28d5279fbf0f9ca430877487ceaa) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A host that pins its suite dependencies gets its runner from that tree, not from the
  workspace.

  `suiteDeps` exists so a suite runs against the versions it was written for, and
  `writeInternalShims` already resolved the incumbent that way; `command()` did not. This repo
  hoists **ava 8.0.1** and meow's suite is written for the **6.4.1** its `suiteDeps` installs,
  under which ava 8 prints `1..0 / # tests 0 / # fail 32` — a suite of zero reported as
  thirty-two failures. ava's CLI entry is also not one filename across its majors: 8 ships
  `entrypoints/cli.js`, 6 ships `entrypoints/cli.mjs`, and its exports map admits neither by
  name, so hardcoding the first killed a 6.x host before a test ran.

  With both fixed, meow's 36 files grade 148 cases at 144 passing against real meow.

- [#115](https://github.com/ofri-peretz/burgee/pull/115) [`4ea1baf`](https://github.com/ofri-peretz/burgee/commit/4ea1bafc3d816347bc427c85740d476c36da3dd7) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The compatibility grade no longer subtracts a skipped case from a total that never held it. mocha leaves a pending test out of both `# tests` and `# pass`, so the extra subtraction produced `804 passing out of 803 run` — impossible, and wrong in the direction that flatters. Runners that print a skip summary (node:test, ava) still have it subtracted from the denominator, because theirs do count it.

- [#395](https://github.com/ofri-peretz/burgee/pull/395) [`56ebabf`](https://github.com/ofri-peretz/burgee/commit/56ebabf45ef556f72c66edce746a94c6dbda6e33) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - A vendor run that cannot finish no longer damages what is already there.

  It built in place, deleting the host directory first, so a run that produced nothing left the
  host with no suite, no `.source.json` and no `package.json` — which is how `dotenv` lost 141
  graded cases in one run. It now builds into a staging directory and swaps, and refuses
  outright when a run yields no graded file.

  `pinnedVersion` makes a pin readable. `slice-ansi`'s lived only in prose — "vendored at
  7.1.2, not at the 9.0.0 on npm, and that is a deliberate pin" — and a re-vendor moved it to
  9.0.1 anyway, because nothing in the code could read a paragraph.

- [#394](https://github.com/ofri-peretz/burgee/pull/394) [`7ab5ccc`](https://github.com/ofri-peretz/burgee/commit/7ab5ccc908b48208a627d9b339423a5bb0b1f9b2) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `has-ansi` is a declared `suiteDeps` entry rather than a committed
  `vendor/wrap-ansi/node_modules/` directory, so a re-vendor run cannot delete it and take the
  row from 80 / 80 to 0 / 80 — which is what happened on 2026-09-21, against a `.gitignore`
  that had named the hazard in as many words.

- [#406](https://github.com/ofri-peretz/burgee/pull/406) [`d1a193d`](https://github.com/ofri-peretz/burgee/commit/d1a193ddeec01c976a39c8a12fe0430754855189) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `vendor()` writes `PROVENANCE` beside `.source.json`.

  `scripts/vendor-suite.ts` was the only writer of it, and `vendor()` — which `compat --vendor`
  calls — replaces the host directory wholesale. So re-vendoring a host through the oracle
  deleted a file `provenance.test.ts` requires, and the lock then went red on a host nobody had
  edited by hand, naming a file the oracle had removed itself. Both files come from the same
  record; writing one without the other was only ever a division of labour between two callers.
