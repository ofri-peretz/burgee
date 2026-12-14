# Design — `contract-properties`

Intent: [`intent.md`](./intent.md). **Status:** R1 to R5 built (`apicontract props`).

---

## Requirements

- **R1** An arbitraries generator from the contract model: one fast-check arbitrary per schema,
  honouring type, enum, const, bounds, pattern, formats, required, `additionalProperties`,
  `oneOf`/`anyOf`/`allOf` and recursion with a depth bound.
- **R2** A mutated arbitrary per schema that breaks exactly one constraint and records which.
- **R3** `props` runs round-trip, validator agreement, diff soundness (given `--against <old>`) and
  normalisation idempotence; exit 1 on any counterexample, with seed and shrunk value.
- **R4** `props --emit <file>` writes the arbitraries as an importable module.
- **R5** `--json` and SARIF output, like `diff`.

## Design

- Generator walks the same normalised model as the TypeScript and validator generators, so a
  keyword they support and it does not is a lock-test failure, not a silent gap.
- Diff soundness samples from the old request schema and checks under the new, and the reverse for
  responses, per the direction rules in `compat.qnt`.
- A burgee command beside `diff` and `lint`.

## Verification

- `packages/contractdiff/src/props-*.test.ts`: each property on fixture contracts, plus one planted
  bug per property shown red then green.
- A keyword-coverage lock comparing the generator's keyword list to the validator's.
- oxmutate through `mutation:changed`.

## Rejected alternatives

- **Wrapping Schemathesis.** Needs a running server and Python; the point is a static check.
- **Hand-written properties per contract.** The agent would choose the inputs, which is the bias
  this removes.

## Out of scope

- Stateful API workflows (Arazzo). A later lane.
- Load or performance testing.

## What is built

| Requirement              | Where                                                                                                                            | How it is checked                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| R1 generator             | `props-generate.ts`: a seeded generator of its own, not fast-check, so apicontract has no new runtime dependency                 | `props-generate.test.ts`: every value from an exact draw passes the validator, per keyword and format    |
| R2 one broken constraint | `props-mutate.ts`: only on typed schemas with no union or reported keyword beside them                                           | `props-mutate.test.ts`: each break is refused at the path it was made                                    |
| R3 four properties       | `props-run.ts`; `command-props.ts` exits 1 with the seed and the shrunk value                                                    | `props-run.test.ts`: one planted bug per property, red, and the same run green on apicontract's own code |
| R4 `--emit`              | `props-emit.ts`: a fast-check module, `notGenerated` listing each keyword an arbitrary does not hold to, passed along references | `props-emit.test.ts`: the written module imported and sampled, each value checked by the validator       |
| R5 `--json`, SARIF       | `command-props.ts`: `--json` is burgee's envelope; `--sarif` prints `toSarif`, one `error` per counterexample at the contract file, rule `props/<property>` | `command-props.test.ts` "props --sarif" and "toSarif": seen red (no `toSarif`), then green; a planted classifier bug comes out as a `props/soundness` error and exit 1 |

Keyword coverage is `GENERATED` and `REPORTED` in `props-generate.ts`; `props-keywords.test.ts` reads the
validator's reader and fails on any keyword it reads that is in neither
(`npx vitest run packages/contractdiff/src/props-keywords.test.ts`).

## Corpus lane (success criterion 1)

`benchmarks/apicontract/props-corpus.ts` runs the built `contractdiff props --json` at 1,000 values per payload and
property: agreement, round-trip and normalise on each pinned OpenAPI document, and diff soundness `--against` the
old side of the planted pairs `diff-pairs.ts` builds for the contractdiff reading. `bench.yml`'s `props` job runs it
nightly on a seeded sample (200 documents, 50 pairs) and on the weekly cron on every pinned OpenAPI document and
500 pairs; a counterexample fails the run, and on the nightly cron `nightly-report.yml` opens or updates the
"Nightly benchmarks failed" issue naming it. A contract that is unread, crashes or times out is counted apart and the
summary calls it unmeasured, never passed (`props-corpus.test.ts`, seen red with no module, then green).

First reading, 2026-11-23, seed 1, on the cloud box (`--sample 50 --pairs 20`; [`benchmarks/apicontract/results/2026-11-23-303fe1d1cc-props/summary.md`](../../../benchmarks/apicontract/results/2026-11-23-303fe1d1cc-props/summary.md)): 50 of 50 documents and 20 of 20
sampled pairs (26 rows: `buildPairs` always adds the six timing pairs) ran with no counterexample (12,484,487 values per single-document property, 4,888,460 for soundness;
median 1,900 ms per contract). The six timing pairs on the GitHub and Stripe descriptions timed out at 300 s each,
so props on the two largest specs is _unmeasured_; the criterion is met on every pinned document only once the
weekly run reports no timeouts.

Second reading, 2026-11-24, seed 1, on the cloud box at the lane's default concurrency (4 at a time, 1,000 values,
`--source github,stripe --pairs 1`): both documents and all seven pairs ran inside the 300 s limit with no
counterexample. GitHub's document took 165 s and its pairs up to 272 s; Stripe's 155 s and up to 259 s. Two costs
were removed: each payload's validator re-read every definition its `$ref`s reach (36 s before the first value on
Stripe, now 1.5 s, through truefit's `jsonSchemaReader`, one reading per document), and each draw copied the run's
whole list of reported keywords. The pairs' margin under the limit is about 10%, so the weekly run's reading decides
whether the criterion is met.

First weekly reading on every pinned document, 2026-12-02, seed 1, 1,000 values (bench run
[46778011380](https://github.com/ofri-peretz/burgee/actions/runs/46778011380), job summary): 4,253 of 4,265
documents and 505 of 506 pairs ran, all with no counterexample. Criterion 1 is not met: 13 contracts are
_unmeasured_. Two were refused by `diff`/`props`'s strict YAML read (docusign v2.1, sendgrid), which `run` already
read leniently; both commands now share `run`'s reader (`yaml-lenient.ts`). Left: 7 time out at 300 s (Microsoft
Graph and Graph beta, both Kubernetes specs, EPA cwa and echo, EVE), 2 overflow a string (redshift 2012-12-01,
yodlee), 1 runs out of heap (twilio iam organizations), and the nexmo `path-parameter-renamed` pair, whose planted
rename leaves a `$ref` into the old path. The two overflows were the mutator's `maxLength` break building a string
one past `maxLength: 2147483647`; a length bound at or past `LONGEST_BREAK` (2^20) is now left unbroken
(`props-mutate.test.ts`), and at seed 1, 1,000 values, redshift (20 s) and yodlee (2 s) exit 0 with no
counterexample. The same cap
fixed twilio iam organizations' heap OOM (`maxItems: 2147483647`; it aborts without the cap, exits 0 in 2 s with
it). The timeouts were `mutate` copying the payload once for every break it could make, and building each length
break's long value, before picking one: 9 in 10 seconds on EPA echo, 6 in 10 on EVE. It now builds only the break it
picks (same draws, same results: EPA echo at 100 values gives the same tallies before and after). At seed 1, 1,000
values: EPA echo 18 s, EPA cwa 31 s, EVE 92 s (265 s with only the copy fix), all exit 0 with no counterexample. Microsoft Graph was slower for another reason: every draw merged
the same `allOf` parts again and compared their discriminators (mappings of thousands of names) afresh, six tenths
of the run. Each schema's comparison text is now kept: 100 values 465 s → 135 s, same results; 1,000 values still
take about 22 minutes, and Graph beta about 43 (257 s per 100 values). With no hotspot left in either profile, the lane
gives both documents a 90-minute budget (`WIDE_DOCUMENTS`, twice the slower) and starts them first, so they end
inside the job's 180 minutes; `props-corpus.test.ts` checks both are pinned.

The diff-soundness success criterion is met by `props-run.test.ts` ("a classifier that calls a breaking change
compatible"): with the classifier's findings removed, `old` against `new` in `__fixtures__/props/` gives three
counterexamples, shrunk to the boundary value (`quantity: 11` under a maximum of 10); with the real classifier, none.

On-demand full reading (`bench.yml` dispatched with `props-full=true`), 2026-12-06, seed 1, 1,000 values (bench run
[47671518692](https://github.com/ofri-peretz/burgee/actions/runs/47671518692)): 4,262 of 4,265 documents and 505 of
506 pairs ran with no counterexample; 4 timed out at 300 s (both Kubernetes specs, Stripe `spec3.json`, the GHES 3.8
`request-property-type-changed` pair). Run 4 at a time locally they all exit 0 with no counterexample, the slowest
in 626 s, so the lane gives them a 21-minute budget (`LONG_CONTRACTS`).

**Criterion 1 is met.** Full reading, 2026-12-07, seed 1, 1,000 values (bench run
[47715815705](https://github.com/ofri-peretz/burgee/actions/runs/47715815705), job "contractdiff props on the corpus",
summary): 4,265 of 4,265 documents and 506 of 506 pairs ran and held, 0 unread, 0 crashed, 0 unmeasured. Agreement,
round-trip and normalise each checked 1,440,030,896 values, soundness 170,128,538, with 0 counterexamples.

**End state, first half (soundness on every classifier PR), built 2026-12-07.** `.github/workflows/props-soundness.yml`
runs on each PR push that touches `packages/contractdiff/src/diff-*.ts`, the props engine (`props-*.ts`,
`command-props.ts`) or the lane: the built CLI over the planted pairs only (`props-corpus.ts --sample 0 --pairs 50`,
plus the six GitHub/Stripe timing pairs), 1,000 values at seed 1; a counterexample fails the check. Lock
`scripts/props-soundness-workflow-lock.test.ts` (4 red with no workflow, then 4 passed). Locally at 50 values the
pairs-only run read 11 pairs, 0 documents, 0 counterexamples in 51 s. Not a required check. Second half (published
packages import the arbitraries) is open.

**End state, second half, first package (flagstaff), built 2026-12-07.** `flagstaff/src/plugin-arbitraries.test.ts`
imports `__fixtures__/plugin-arbitraries.ts`, written by `contractdiff props packages/flagstaff/src/plugin.schema.json
--emit` (under `__fixtures__/`, so the build leaves it out of the tarball). The property: a plugin the schema allows
(values filtered by the family walker `check`, as `notGenerated` asks for `propertyNames`) is one `validate`
accepts, or refuses with `E_PLUGIN_CONTRACT` only when it declares a newer contract; generated spinners and borders
are accepted inside a plugin; a spinner without `static` is refused with `E_NO_STATIC_PROJECTION`. Seen red with
`validate`'s contract check loosened to `> CONTRACT + 1` (counterexample `{"name":" ","contract":2}`), green after.
`scripts/published-arbitraries-lock.test.ts` lists every published package that exports a `*schema.json` as adopted
or pending, and fails when an adopted package's module drifts from what `--emit` writes today or no test imports it
(freshness red with the module absent, then 5 passed).

**Second package (paratext), built 2026-12-08.** `paratext/src/capability-arbitraries.test.ts` imports
`__fixtures__/capability-arbitraries.ts`, written by `contractdiff props packages/paratext/src/capability.schema.json
--emit`. The properties: a capability the schema allows has no `capabilityProblems` and no `check` refusals inside a
family document (no filter: the one keyword not held to is `osc`'s `oneOf`, whose branches, an integer and `'BEL'`,
are disjoint, and the test reads that); dropping any required field is refused for that field, `fallback` as
`E_NO_STATIC_PROJECTION`; an undeclared key is refused as `E_PLUGIN_SCHEMA`. Seen red with the missing-`fallback`
code loosened to `E_PLUGIN_SCHEMA` (counterexample: `fallback` dropped), green after; the lock's freshness case red with
the module absent (1 failed, 7 passed), then 8 passed. The lock now accepts a double-quoted import too.

**Third package (bellpull), built 2026-12-08.** bellpull has no slice: `validate` reads `$defs/resolver` of the family
schema it publishes, so `bellpull/src/plugin-arbitraries.test.ts` imports `__fixtures__/plugin-arbitraries.ts`, written
by `contractdiff props packages/bellpull/src/schema.json --emit`. The one keyword the resolver arbitrary does not hold to
is `pattern` on `paths`; filtering would discard nearly every draw, so the first property checks the raw draws: a
resolver is accepted exactly when every path matches the schema's own pattern (read from the schema), else refused as
`E_PLUGIN_SCHEMA`. With paths anchored, an allowed resolver registers and is contributed as written; a dropped required
field, an undeclared `when` key, and `extensions` that are not an array of strings are each refused as
`E_PLUGIN_SCHEMA`. The last was red on main (counterexample `{"rank":0,"paths":["/ "]}` with `extensions: 0`: `validate`
accepted what the schema refuses), so `validate` now checks `extensions`, with two table cases for its message.

**Fourth package (burgee), built 2026-12-08.** burgee publishes three schemas; the one a check of its own holds input to is
`locale-pack-schema.json` (`checkLocales`, run by `burgee check`). `burgee/src/locale-pack-arbitraries.test.ts` imports
`__fixtures__/locale-pack-arbitraries.ts`, written by `contractdiff props packages/burgee/src/locale-pack-schema.json
--emit`. The language tag is held at `ja`, which selects `other` alone, because the schema cannot say which plural forms
a locale requires. `pattern` is not generated, so the raw draws are checked: messages are accepted exactly when every
text matches its id's pattern (read from the schema), else refused as `E_PLUGIN_SCHEMA`; with braces taken out, every
draw is accepted; an undeclared id and a text that is not a string are refused. The root arbitrary always draws
`locales: {}`, which the schema refuses (`minProperties: 1`): red on main (`checkLocales` accepted it), so
`checkLocales` now refuses a pack with no language, with a table case in `check.test.ts`. Lock red with the module
absent, green with it.

**Fifth package (caique), built 2026-12-08.** caique's `validate` reads the family schema's `widgets`, so
`caique/src/plugin-arbitraries.test.ts` imports `__fixtures__/plugin-arbitraries.ts`, written by `contractdiff props
packages/caique/src/schema.json --emit` (the generator holds to every keyword on `$defs/widget`). JSON Schema cannot say
"a function", so a raw draw is always refused as `E_NO_STATIC_PROJECTION`; with `static` (and a drawn `frame`) made
functions, every draw registers and is drawn for its kind; a dropped `static` is refused as `E_NO_STATIC_PROJECTION`
and a `sample` the schema refuses as `E_PLUGIN_SCHEMA`. No disagreement found. Lock red with caique adopted and no test
importing the module, green with it. Known gap: the schema's `widgets` names no `propertyNames`, so it allows the six
built-in kinds and an empty kind that `validate` refuses.

**Sixth package (closeout), built 2026-12-09.** closeout's `validate` reads the family schema's `handlers`
(`$defs/handler`), so `closeout/src/plugin-arbitraries.test.ts` imports `__fixtures__/plugin-arbitraries.ts`, written by
`contractdiff props packages/closeout/src/schema.json --emit`. The generator skips one keyword on the handler, `phase`'s
`pattern`, so the test reads that pattern from the schema and judges each draw with it. A raw draw (plain JSON `run`) is
refused as `E_PLUGIN_SCHEMA`; with `run` a function, closeout accepts a handler exactly when the schema does (the draw
also tries closeout's own phases and near misses); an allowed handler is registered and ordered in its phase; a dropped
`name` or `run` is refused. No disagreement found. Property red with `validate` admitting every closeout phase
(counterexample `{"name":" ","phase":"restore"}`), lock red with closeout adopted and no module.

**Seventh package (controlroom), built 2026-12-09.** controlroom's `validate` reads the family schema's `keymaps` and
`panes` (`$defs/keymap`, `$defs/pane`), so `controlroom/src/plugin-arbitraries.test.ts` imports
`__fixtures__/plugin-arbitraries.ts`, written by `contractdiff props packages/controlroom/src/schema.json --emit`. The
emitted arbitraries draw named properties only, never the entries an `additionalProperties` schema allows, so a drawn
keymap's `keys` and `labels` are always `{}` and `notGenerated` does not say so; the test draws those maps itself (key
specs caique reads, near misses, any string). The schema cannot spell caique's key grammar, so the model holds a keymap
to the schema and to "caique reads every key spec". Found: `validate` accepted a keymap or pane field it does not read
(counterexamples `{"keys":{},"":"extra"}` and `{"component":" ","":"extra"}`), which the schema's
`additionalProperties: false` refuses; now refused as `E_PLUGIN_SCHEMA` (patch changeset). Lock red with controlroom
adopted and no test importing the module, green with it. Next at the source: `--emit` should draw `additionalProperties`
entries, or list the keyword in `notGenerated`. Pending: linegauge, roundel, seniority.

**Eighth package (seniority), built 2026-12-13.** seniority's `validate` reads the family schema's `sources`
(`$defs/source`), so `seniority/src/plugin-arbitraries.test.ts` imports `__fixtures__/plugin-arbitraries.ts`, written by
`contractdiff props packages/seniority/src/schema.json --emit`. The generator holds to every keyword on the source
(`notGenerated` lists none), and the test checks that the schema's rank bounds are `RANK.flag + 1` and
`RANK.default - 1`. Two host rules sit outside the schema and the properties state them: `read` must be a function (the
schema only describes it), and a source gives exactly one of `values` or `read` (the schema's description says so, no
keyword holds it). A raw draw is accepted exactly when it has `values` and no `read`; with `read` a function, seniority
accepts a source exactly when the schema does and it gives one answer (the draw also tries ranks 0, 40, -1, 1.5 and
`'10'`, and `values`/`location` of the wrong kind); an accepted source is read at its rank, sorted, with its
`location`; a dropped `rank` is refused. No disagreement found. Property red with `validate` admitting rank 40
(counterexample `{"rank":40,"values":{}}`) and with the `location` check removed; lock red with seniority adopted and no
module.

**Ninth package (roundel), built 2026-12-13.** roundel's `validate` reads the family schema's `tokens` (and `name`,
`contract`), so `roundel/src/plugin-arbitraries.test.ts` imports `__fixtures__/plugin-arbitraries.ts`, written by
`contractdiff props packages/roundel/src/schema.json --emit`. `tokens` is made of the two keywords the generator skips
(`propertyNames.enum`, the ten names; `pattern`, `#rrggbb`), so the test reads both from the schema and judges each draw
with them, and also draws the ten names and real colours next to near misses (`Error`, `__proto__`, a trailing newline,
a leading space, five digits). The one host rule the schema does not state is version negotiation: a contract newer
than roundel's is refused as `E_PLUGIN_CONTRACT`. A raw draw and a near draw get the verdict the schema predicts; allowed
tokens are registered and the last plugin to name a token wins it; a missing `name` is refused. No disagreement found.
Property red under four sabotages of `validate` (an eleventh name, a case-sensitive colour, an unanchored start or end,
skipping maps over four entries), lock red with roundel adopted and no module.

**Tenth package (linegauge), built 2026-12-13.** linegauge's `validate` reads the family schema's `widths`
(`$defs/widthOverride`, ranges `$defs/widthRange`), so `linegauge/src/plugin-arbitraries.test.ts` imports
`__fixtures__/plugin-arbitraries.ts`, written by `contractdiff props packages/linegauge/src/schema.json --emit`. No
keyword is skipped on the override. The schema cannot say that a `[low, high]` range runs forwards, so the model holds an
override to the schema and to "every range runs forwards" (raw draws: both outcomes seen at seed 1). Found: `validate`
accepted an override field it does not read (counterexample `{"ranges":[[0,0]],"columns":0,"why":" ","":"extra"}`),
which the schema's `additionalProperties: false` refuses; now refused as `E_PLUGIN_SCHEMA` (patch changeset). With linegauge,
every package that publishes a contract imports its arbitraries; nothing is pending.
