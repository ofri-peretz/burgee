---
title: Changelog
description: "Every release of contractdiff, newest first, from its CHANGELOG.md — what changed and the pull request it came from."
---

## 1.1.8

### Patch Changes

- [#2125](https://github.com/ofri-peretz/burgee/pull/2125) [`c9cfb40`](https://github.com/ofri-peretz/burgee/commit/c9cfb40974b495f542fcc9a692b0a4a5d41b068d) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props --emit` writes `import * as fc from 'fast-check'`, so the emitted arbitraries work with fast-check 5, which has no default export, as well as 4.

## 1.1.7

### Patch Changes

- [#2064](https://github.com/ofri-peretz/burgee/pull/2064) [`46fe8af`](https://github.com/ofri-peretz/burgee/commit/46fe8af0fb2a835a40ae25ba5386a20112cc5d04) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props --emit` now draws the entries of a map-type object: where `additionalProperties` is a schema, the generated arbitrary adds up to four entries under names the object does not declare, each drawn from that schema. Before, every such object was drawn as `{}` (or with its declared properties only), and `notGenerated` did not say so.

## 1.1.6

### Patch Changes

- [#1995](https://github.com/ofri-peretz/burgee/pull/1995) [`b28bee2`](https://github.com/ofri-peretz/burgee/commit/b28bee2ec9475d9aa0f2b843c8b8ae867e214711) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props` compares a keyword two `allOf` parts both set once per schema, not once per draw. Microsoft Graph's discriminators hold mappings of thousands of names, and comparing them afresh on every merge was six tenths of its run: 100 values took 465 s, now 135 s. Same results.

## 1.1.5

### Patch Changes

- [#1993](https://github.com/ofri-peretz/burgee/pull/1993) [`17a8830`](https://github.com/ofri-peretz/burgee/commit/17a88307d7e02ad41d5d4fd8e092fbbec2dd8671) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props` breaks a value by picking the break first and building only that one. It used to copy the payload once for every break it could make, and build every `maxLength`/`maxItems` break's long value, before picking one; on wide payloads that was most of the run (EPA echo at 1,000 values: over 300 s on the corpus lane, now 18 s; EVE: 92 s). Same seed, same draws, same results.

## 1.1.4

### Patch Changes

- [#1991](https://github.com/ofri-peretz/burgee/pull/1991) [`1c0d87e`](https://github.com/ofri-peretz/burgee/commit/1c0d87e38a91bf5f204a25ff0351b6fbbf59bfe0) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props` reads a contract whose `maxLength` or `maxItems` is too large to build a value past (redshift 2012-12-01 and yodlee say `2147483647`). Before, the agreement property's bound break threw `Invalid string length` and the whole contract went unread; now a bound at or past 2^20 is left unbroken and every other break still runs.

## 1.1.3

### Patch Changes

- [#1973](https://github.com/ofri-peretz/burgee/pull/1973) [`9492160`](https://github.com/ofri-peretz/burgee/commit/949216031aca5c9f0a5cd93afd4f919225442b1b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `diff` and `props` read a YAML side whose text was mis-encoded the way `run` and `explain` already did: each non-printable character as U+FFFD, the structure untouched. Before, docusign v2.1 and sendgrid were refused with "the stream contains non-printable characters".

## 1.1.2

### Patch Changes

- [#1905](https://github.com/ofri-peretz/burgee/pull/1905) [`d0b349a`](https://github.com/ofri-peretz/burgee/commit/d0b349a1fb36be0e39c495f1ade379bf0c731dbf) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props` reports `additionalProperties` inside an `allOf` when it sits behind a `$ref`, so values it makes there are kept only where the validator accepts them, instead of failing agreement.

- [#1903](https://github.com/ofri-peretz/burgee/pull/1903) [`9e4dada`](https://github.com/ofri-peretz/burgee/commit/9e4dadafaa62bf04cddf526265447c24ba4a8a47) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props` makes `null` under an OpenAPI 3.0 `allOf` only where every part lets it through: `nullable` belongs to its own part's `type`, so `nullable: true` beside a typed `$ref` no longer draws values the validator refuses.

## 1.1.1

### Patch Changes

- [#1898](https://github.com/ofri-peretz/burgee/pull/1898) [`dc65282`](https://github.com/ofri-peretz/burgee/commit/dc652822b99cc50840a31fe741207eb07a592b20) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `contractdiff props` breaks a `minimum` or `maximum` at 2^53 and above with a number that is
  really past the bound. One past such a bound rounds back onto it, so the agreement property
  reported the validator wrong for accepting a value that was in range (seen on the weekly corpus
  run: jirafe, spectrocoin and three more documents).

## 1.1.0

### Minor Changes

- [#1813](https://github.com/ofri-peretz/burgee/pull/1813) [`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `extract --from standard-schema` reads truefit's schemas. A plain truefit schema, or one wrapped by `truefit/standard`, has no `~standard.jsonSchema`, so the extractor dropped it without a word and wrote an empty `$defs`; it now writes it through `truefit/json-schema`, as `standardJson(…)` would. A module that exports no schema the extractor reads is a `no-schemas` finding instead of an empty document alone. `extract --help` names only the extractors that run (`standard-schema`, `openapi-from-schemas`, `ts-rest`): the NestJS, Hono and tRPC extractors it named are not built yet.

### Patch Changes

- [#1813](https://github.com/ofri-peretz/burgee/pull/1813) [`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - The CLI's output reads as it should. A refusal that names its fix prints `error:` and `fix:` once, with no usage block after it, and under `--json` puts the fix in `error.fix` (a missing contract file is now such a refusal, not Node's `ENOENT`). A decision finding's fix line no longer says `fix:` twice. `diff --changeset` names its file `.changeset/contractdiff-<hash>.md` instead of `apicontract-diff-<hash>.md`. `gen`, `extract`, `migrate` and `plugin new` print what they wrote, edited and found as text unless `--json` is passed, instead of their data's fields.

- [#1814](https://github.com/ofri-peretz/burgee/pull/1814) [`06089bd`](https://github.com/ofri-peretz/burgee/commit/06089bd8a1cdee49927e49a508e36ae7fa57ae78) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - contractdiff's docs have a site of their own at https://contractdiff.interlace.tools: getting started, guides, a page for each of oasdiff, Optic and openapi-typescript, recipes and the API reference. The package's `homepage` and README point there.

- [#1813](https://github.com/ofri-peretz/burgee/pull/1813) [`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `diff` and `props` read a `git:<ref>:<path>` side through git, as the README and `--help` say they do. The bin used to refuse every such side with "this build of contractdiff does not run git"; it now runs `git show <ref>:./<path>` (through bellpull) in the folder it was run in, reads the base ref's `contractdiff.config.json` for `--decisions` from the same ref, and refuses a side git cannot show with git's own words and a `fix:` line.

- [#1813](https://github.com/ofri-peretz/burgee/pull/1813) [`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `migrate` writes `out` as the folder `gen` writes into. `migrate openapi-typescript` copied `-o src/api/types.ts` into `out`, which `gen` reads as a folder, so the next `gen` wrote `src/api/types.ts/types.ts`; it now writes `out: "src/api"`, and an output file named other than `types.ts` is an `output-renamed` finding naming the import to change. `migrate openapi-fetch` puts the `fetch` target in the same folder, and `migrate orval` uses the folder of orval's `target`. The `read` field lists what the settings were read from (the incumbent's config file and `package.json`) instead of `null` when there was no config file.

- [#1813](https://github.com/ofri-peretz/burgee/pull/1813) [`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `gen validator` writes a payload that says nothing is sent (a response or a request body with no content) as a guard of `undefined`: `export type X = undefined` and `(value): value is X => value === undefined`. It used to write `!(true)`, which rejected every value, `undefined` included, beside a type of `unknown`.
- Updated dependencies [[`4821145`](https://github.com/ofri-peretz/burgee/commit/482114557947f01bc8df543daf317dada2664c21)]:
  - burgee@2.2.2

## 1.0.0

### Major Changes

- [#1798](https://github.com/ofri-peretz/burgee/pull/1798) [`78d014b`](https://github.com/ofri-peretz/burgee/commit/78d014badecbaa3cbf1bfa6aa94be01745359659) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - contractdiff is 1.0. Its entries `.`, `./core`, `./openapi`, `./openapi-typescript` and `./testing`, the `contractdiff` bin and its commands, the `contractdiff.config.json` and `contractdiff.map.json` formats, the `ac-*` finding codes `diff` reports and its exit codes are now a semver contract: a change `diff` calls breaking today stays breaking on every 1.x. Nothing changed in the code; the evidence is D-20261124-verification-family-1-0, which also states what the `./openapi-typescript` entry does not do, measured on openapi-typescript's own suite.

### Patch Changes

- Updated dependencies [[`78d014b`](https://github.com/ofri-peretz/burgee/commit/78d014badecbaa3cbf1bfa6aa94be01745359659)]:
  - truefit@1.0.0

## 0.4.2

### Patch Changes

- [#1768](https://github.com/ofri-peretz/burgee/pull/1768) [`4120b28`](https://github.com/ofri-peretz/burgee/commit/4120b286a73ea8f60210d20639d3727e81c49983) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `bin` paths are written the way `npm pkg fix` writes them (`dist/bin.js`, not `./dist/bin.js`), so `npm publish` no longer warns that it auto-corrected the manifest. `burgee init` scaffolds `"bin": { "<name>": "cli.mjs" }` for the same reason. Every family package's manifest follows, and a lock keeps the leading `./` out.

- [#1770](https://github.com/ofri-peretz/burgee/pull/1770) [`1a431f5`](https://github.com/ofri-peretz/burgee/commit/1a431f56860941998adf0de19683e74bf312f1b1) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props` reads a payload on its own when one of its `$ref`s points inside it (such as
  `#/properties/b`), as it did before definitions were shared; only references to the contract's
  definitions go through the shared reader.
- Updated dependencies [[`4120b28`](https://github.com/ofri-peretz/burgee/commit/4120b286a73ea8f60210d20639d3727e81c49983)]:
  - burgee@2.2.1

## 0.4.1

### Patch Changes

- [#1767](https://github.com/ofri-peretz/burgee/pull/1767) [`dc457f8`](https://github.com/ofri-peretz/burgee/commit/dc457f890987c9db31dcd952f60c4e0d762ce97b) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `props` reads a contract's definitions once for every payload, not once for each, and no longer
  copies the run's reported keywords on every draw: on the Stripe description, the start-up before the
  first value fell from 36 s to 1.5 s, with the same report.
- Updated dependencies [[`dc457f8`](https://github.com/ofri-peretz/burgee/commit/dc457f890987c9db31dcd952f60c4e0d762ce97b)]:
  - loadline@0.2.0

## 0.4.0

### Minor Changes

- [#1765](https://github.com/ofri-peretz/burgee/pull/1765) [`d718668`](https://github.com/ofri-peretz/burgee/commit/d71866827d9ebb5b7f9e6fd811fabdde0ae657f6) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `diff` reads an HTTP operation's security requirement: asking for credentials it did not, or
  other ones, is `ac-security-narrowed` (breaking for a caller), and asking for less is
  `ac-security-widened`. A renamed path parameter is now reported as `ac-path-parameter-renamed`,
  dangerous: the URL is the same, but a client generated from the old contract passes it by name.

## 0.3.0

### Minor Changes

- [#1751](https://github.com/ofri-peretz/burgee/pull/1751) [`d218e73`](https://github.com/ofri-peretz/burgee/commit/d218e734a61c1c3f95f245f1fb784360db3861de) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - First publish. apicontract is now contractdiff (the package, the `contractdiff` command, the
  `contractdiff/testing` import, and the `contractdiff.config.json` and `contractdiff.map.json`
  files), and the validator is now loadline (`import { check } from 'loadline'`). Both are public,
  with a README, a mark and their place in the family.

### Patch Changes

- Updated dependencies [[`d218e73`](https://github.com/ofri-peretz/burgee/commit/d218e734a61c1c3f95f245f1fb784360db3861de)]:
  - loadline@0.1.0

## 0.2.0

### Minor Changes

- [#1732](https://github.com/ofri-peretz/burgee/pull/1732) [`094be08`](https://github.com/ofri-peretz/burgee/commit/094be08f2acf0c8b2d603fbe55105e246eb2eaab) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `apicontract props <contract>`: property tests drawn from the contract, with no server. Values are made from each payload's JSON Schema by a generator written apart from the validator, and four properties are checked: the validator accepts every value made and refuses each with one constraint broken, at the place broken; values survive JSON and back; `normalise` is idempotent and accepts what the schema accepts; and, with `--against <old>`, every payload the classifier calls compatible passes the receiver for any value the sender may send. Runs replay from the printed `--seed`, counterexamples are shrunk, keywords the generator does not hold to are reported, and `--emit <file>` writes fast-check arbitraries for a consumer's own tests.

### Patch Changes

- Updated dependencies [[`2c0b40e`](https://github.com/ofri-peretz/burgee/commit/2c0b40eb01d0243609a6d23a5740161be5f20fbf), [`2c0b40e`](https://github.com/ofri-peretz/burgee/commit/2c0b40eb01d0243609a6d23a5740161be5f20fbf), [`6a69ea5`](https://github.com/ofri-peretz/burgee/commit/6a69ea56bd6900cb4610b56e703c90092fed4aaf)]:
  - bellpull@2.0.3
  - burgee@2.2.0

## 0.1.0

### Minor Changes

- [#1707](https://github.com/ofri-peretz/burgee/pull/1707) [`2144c80`](https://github.com/ofri-peretz/burgee/commit/2144c802249d429165106629013b108d82b80e64) Thanks [@ofri-peretz](https://github.com/ofri-peretz)! - `apicontract diff` holds a change to the decision written in the contract. A breaking change needs an `x-change` on the member (or an ancestor, or the operation) naming the decision; an `x-change` that matches no change is stale; a member still present after its `x-sunset` is overdue; a decided breaking change must move the major version (a new `/v4/` path segment, `info.version`, or `--changeset`); and `x-replaced-by` must name a member of the new contract. Misspelled (`x-chnage`), misplaced and invalid markers are reported too. The markers are read, never diffed, so no existing verdict changes.

  New flags: `--decisions warn|error|off` and `--today YYYY-MM-DD`. The setting is also read from `diff.decisions` in `apicontract.config.json`, and when the old side is `git:<ref>:<path>` the config at that ref wins over the working tree's, so a change cannot turn off the check it is judged by. `--decisions` wins over both.

  `--decisions` defaults to `warn` in this release: findings print and appear in SARIF at `warning`, and the exit code does not change. From the next minor the default is `error`; set `--decisions off` (or `"diff": { "decisions": "off" }`) to opt out.

## 0.0.2

### Patch Changes

- Updated dependencies [[`7167140`](https://github.com/ofri-peretz/burgee/commit/7167140431f7824106a782cc4be578f8ae5be3d0)]:
  - validator@0.0.1

## 0.0.1

### Patch Changes

- Updated dependencies [[`5054fb7`](https://github.com/ofri-peretz/burgee/commit/5054fb72746ccb28bc08d63d9895a5aa2c50fa77)]:
  - burgee@2.0.0
