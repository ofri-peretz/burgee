/**
 * Lock — every published subpath has a weight on the page, and the page is generated.
 *
 * `/docs/weight` is the only place a reader can find out what `flagstaff/progress` or
 * `caique/decide` or `seniority/find-up` costs them. B4 covers fifteen *pairs*, each of ours
 * against the package it replaces, which is the right shape for a claim and covers fifteen of
 * the seventy-seven code subpaths this repository publishes. The other sixty-two had no number
 * anywhere, and the per-package weight locks measure the on-disk static graph, which is a
 * different quantity from what a bundler puts in an application.
 *
 * So: adding an entry point means the page grows with it. A subpath published and unmeasured is
 * a surface nobody has priced, and it is exactly how `flagstaff` came to publish thirteen.
 *
 * The `--check` half is `subpath-weight.ts`'s own, run by compat.yml's `grade` job, which the required `ratchet` reads,
 * after its build: it regenerates into memory and exits non-zero when any line but the
 * generation stamp differs, which is what makes *do not edit by hand* true rather than
 * aspirational. This file checks the cheaper, more important property — that
 * nothing is *missing* — because a stale number is visible and an absent row is not.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// eslint-disable-next-line import-next/no-relative-packages -- by path: the docs chassis is a private workspace under apps/, and `released` is the one place a package released ahead of its flip is decided
import { released } from '../apps/docs-chassis/src/packages';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGE = join(REPO_ROOT, 'apps/docs/content/docs/weight.mdx');

interface Manifest {
  name: string;
  private?: boolean;
  exports?: Record<string, unknown>;
}

function published(): string[] {
  const out: string[] = [];
  for (const dir of readdirSync(join(REPO_ROOT, 'packages'))) {
    let manifest: Manifest;
    try {
      manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'packages', dir, 'package.json'), 'utf8')) as Manifest;
    } catch {
      continue;
    }
    // Released, not merely published: a package whose pending docs app is built ahead of its flip
    // to `private: false` is priced already, so the flip changes nothing here.
    if (!released(manifest)) continue;
    for (const subpath of Object.keys(manifest.exports ?? {})) {
      if (subpath.endsWith('.json')) continue;
      out.push(subpath === '.' ? manifest.name : `${manifest.name}/${subpath.slice(2)}`);
    }
  }
  return out;
}

/**
 * `graded-override-targets` R3–R7 (U5): a drop-in façade weighs no more than the incumbent it
 * replaces, read from the page's own "Everything" column.
 *
 * The incumbent's side is a recorded measurement, not a live one: the graded release is not what
 * the workspace hoists for `onetime` (7 here, 8 graded), and installing six incumbents to measure
 * them would put six packages in a lockfile for a number. Each is the page's own method applied
 * to the incumbent at its graded version — `export * from X`, plus `export { default } from X`
 * when X has one, through `esbuild --bundle --minify --format=esm --platform=node` — taken
 * 2026-10-11 from a scratch install of exactly that version. A re-vendor moves the version in
 * `GRADED_VERSIONS`, and the row below must be re-measured with it.
 */
const DROP_IN_CEILINGS: Readonly<Record<string, { incumbent: string; bytes: number }>> = {
  'closeout/onetime': { incumbent: 'onetime@8.0.0', bytes: 1_527 },
  'closeout/cli-cursor': { incumbent: 'cli-cursor@5.0.0', bytes: 4_757 },
  // Re-measured at 6.2.1 on 2026-12-21 — slice-ansi 10.0.1, string-width 8.3.0, ansi-regex 6.6.0 —
  // the same method reproducing 6.2.0's 21,489 first, from an install dated 2026-11-02. 6.2.0
  // itself reads 17,972 on today's tree: the drop is slice-ansi 10.0.1's, not cli-truncate's.
  'linegauge/cli-truncate': { incumbent: 'cli-truncate@6.2.1', bytes: 18_061 },
  'linegauge/widest-line': { incumbent: 'widest-line@6.0.0', bytes: 6_079 },
  // `colour-facades` R4: colorette 2.0.20 by the same method (`export *` alone: it has no
  // default), measured 2026-10-20. Over this, `roundel/colorette` does not ship (the spec's kill criterion).
  'roundel/colorette': { incumbent: 'colorette@2.0.20', bytes: 2_602 },
  // `colour-facades` R4: kleur 4.1.5 by the same method — `export *` and its default for `kleur`,
  // `export *` alone for `kleur/colors`, which has none — measured 2026-10-25. Over these,
  // `roundel/kleur` and `roundel/kleur/colors` do not ship (the spec's kill criterion).
  'roundel/kleur': { incumbent: 'kleur@4.1.5', bytes: 1_839 },
  'roundel/kleur/colors': { incumbent: 'kleur@4.1.5', bytes: 997 },
  // R7's kill criterion: over this, `roundel/picocolors` does not publish.
  'roundel/picocolors': { incumbent: 'picocolors@1.1.1', bytes: 2_739 },
  // `supports-color-drop-in` R4: supports-color 11.0.0 by the same method, measured 2026-10-19.
  'roundel/supports-color': { incumbent: 'supports-color@11.0.0', bytes: 2_145 },
  // `colour-facades` R4: yoctocolors 2.2.0 by the same method, measured 2026-10-20. Over this,
  // `roundel/yoctocolors` does not ship (the spec's kill criterion).
  'roundel/yoctocolors': { incumbent: 'yoctocolors@2.2.0', bytes: 3_395 },
  // `inquirer-prompts-drop-in` R5: `@inquirer/prompts` 8.7.3 with the ten prompt releases it
  // shipped with and `@inquirer/core` 12.0.4 (the graded tree, D-20261019-inquirer-prompts-pins-its-prompts),
  // by the same method, measured 2026-10-20. iconv-lite's tables, through `@inquirer/editor`, are most of it.
  // Re-measured at 8.7.4 with its ten and core 12.0.5 on 2026-10-27, the same method reproducing
  // 8.7.3's 582,754 first (D-20261027-revendor-dotenv-execa-inquirer). Re-measured at 8.7.5 with
  // its ten and core 12.0.6 on 2026-10-28, the same method reproducing 8.7.4's 582,862 first
  // (D-20261028-revendor-inquirer-8-7-5).
  'caique/inquirer/prompts': { incumbent: '@inquirer/prompts@8.7.5', bytes: 582_855 },
  // `previous-majors` R3: 17's `yargs/yargs` — `yargs.mjs` over its CommonJS build — measured
  // 2026-10-19 from yargs 17.7.3 as `compat-oracle` installs it (D-20261019-yargs-17-budget).
  'burgee/yargs/v17/yargs': { incumbent: 'yargs@17.7.3 (yargs/yargs)', bytes: 114_656 },
};

/**
 * A drop-in that bundles **heavier** than what a user installs today, priced against it and named
 * rather than left off the comparison. The same method as {@link DROP_IN_CEILINGS}.
 *
 * `ours` is a ratchet, not a budget: the latest measurement, which the façade may not grow past and
 * which each change that shrinks it lowers. The row leaves this table for `DROP_IN_CEILINGS` the day
 * it weighs no more than the incumbent, and the last assertion below fails until it does. `gap` is
 * the ledger file that says why the row is over and what closing it takes.
 *
 * `burgee/commander` (commander-front-end-diet R4): 61,207 at `10edb48` and 61,272 once #1064 grew `schema.js`; 56,418 after R1, 55,661 after R2,
 * 55,653 on 2026-10-19 (D-20261019-lighter-than-commander-ratchet): the page read 55,648 after #1083 and #1091, and #1139 added
 * 5 B to all three commander entries without regenerating the page, so v14 moves with them, 55,997 -> 56,002. Every
 * byte over commander is named in that spec's residual table. 55,595 on 2026-10-20 (D-20261020-default-command-weight):
 * `--schema` passes `default` through, and `optionProperty` copies four keys in one loop, -58 B on every façade row.
 * v14 56,002 -> 55,944, `burgee/yargs/v17` 110,312 -> 110,254. 55,601 on 2026-10-25
 * (D-20261025-commander-env-v2-facade-weight): `env` joins the keys `optionProperty` copies, so an MCP
 * client sees an option's variable, +6 B on every façade row; v14 55,950, `burgee/yargs/v17` 110,260.
 * 55,695 on 2026-10-26 (D-20261026-typed-positionals-r4-weight): an argument's `inputSchema` property
 * carries its JSON type and its default as that type, +94 B on every façade row; v14 56,044,
 * `burgee/yargs/v17` 110,354. 110,415 on 2026-10-27 (D-20261027-yargs-parsesync-surface-bytes): `completion`
 * and `--mcp` answer a `parseSync()` program instead of throwing, +61 B on every yargs row.
 * 55,816 on 2026-11-12 (D-20261112-upstream-issues-2026-11-12): commander 15.1.0's five `lib/` changes are
 * ported (burgee#1494), +121 B on every commander row; v14 56,165. The incumbent's bytes are still the
 * 15.0.0 measurement, which the ratchet does not read.
 */
const OVER_INCUMBENT: Readonly<Record<string, { incumbent: string; bytes: number; ours: number; gap: string }>> = {
  'burgee/commander': { incumbent: 'commander@15.0.0', bytes: 39_329, ours: 55_816, gap: 'B-20261012-commander-front-end-bundles-heavier' },
  // `extra-typings-drop-in` R5: `export * from '../commander.js'`, so it bundles to `burgee/commander`
  // byte for byte and its ratchet moves with that row.
  'burgee/commander/extra-typings': { incumbent: '@commander-js/extra-typings@15.0.0 + commander@15.0.0', bytes: 39_329, ours: 55_816, gap: 'B-20261012-extra-typings-bundles-heavier' },
  // `previous-majors` R1: `burgee/commander` plus one subclass with commander 14's excess-arguments
  // message, so it bundles `burgee/commander`'s bytes plus 349, and its ratchet moves with that row.
  // commander 14.0.3 measured 2026-10-12 by the same method: 40,970 B (D-20261012-commander-14-budget).
  'burgee/commander/v14': { incumbent: 'commander@14.0.3', bytes: 40_970, ours: 56_165, gap: 'B-20261012-commander-front-end-bundles-heavier' },
  // `previous-majors` R3: `burgee/yargs` plus 17's string table and `commandDir()` walk. yargs
  // 17.7.3's `index.mjs` bundles to 84,475 B by the same method, measured 2026-10-19, and yargs
  // 18.2.0's to 111,698 B, which `burgee/yargs` is under (D-20261019-yargs-17-budget).
  // 110,662 on 2026-10-28 with `burgee/yargs`' +247 B for `--mcp` under parseSync()
  // (D-20261028-yargs-parsesync-mcp-serves-synchronously): 110,415 -> 110,662 on `/docs/weight`.
  // 110,848 on 2026-10-29 with `burgee/yargs`' +186 B for the callback form and `--json` on no
  // handler (D-20261029-yargs-parse-callback-not-intercepted): 110,662 -> 110,848 on `/docs/weight`.
  // 111,669 on 2026-10-29 with `burgee/yargs`' +821 B for embedded English
  // (D-20261029-yargs-english-embedded-bytes): 110,848 -> 111,669 on `/docs/weight`.
  // 111,738 on 2026-11-01 with `burgee/yargs`' +69 B for linear parse-command
  // (D-20261101-yargs-parse-command-linear-bytes): 111,669 -> 111,738 on `/docs/weight`.
  // 111,787 on 2026-11-01 with `linegauge/strip`'s +49 B for ansi-regex 6.5.0's pattern, which
  // strip-ansi 7.2.0 now resolves and cliui measures through (D-20261101-upstream-issues-2026-11-01):
  // 111,738 -> 111,787 on `/docs/weight`, every yargs row by the same 49.
  // 111,879 on 2026-11-12 with `linegauge/strip`'s ansi-regex 6.6.0 grammar (burgee#1501–#1509,
  // D-20261112-upstream-issues-2026-11-12): 111,787 -> 111,879 on `/docs/weight`.
  // 111,959 on 2026-11-13 with `burgee/yargs`' +80 B for `argsert` parsing each usage string once
  // (D-20261113-yargs-argsert-usage-cache-bytes): 111,879 -> 111,959 on `/docs/weight`.
  // 111,972 on 2026-11-26 with `burgee/yargs`' +13 B for dropping the version a `.version(false)`
  // turns off from the manifest (.changeset/burgee-yargs-version-off.md): 111,959 -> 111,972.
  // 111,999 on 2026-12-14 with `checkDefinition`'s +27 B: a kebab option key's error names the
  // camelCase key to declare (.changeset/run-subcommands-kebab-fix.md): 111,972 -> 111,999.
  // 112,072 on 2026-12-28 with `burgee`'s +73 B for the faults the shared contract cases found
  // (D-20261228-python-burgee-in-this-repository): 111,999 -> 112,072 on `/docs/weight`.
  'burgee/yargs/v17': { incumbent: 'yargs@17.7.3', bytes: 84_475, ours: 112_072, gap: 'B-20261019-yargs-17-entry-bundles-heavier' },
};

/** The "Everything" cell of a subpath's row on the page, or `undefined` when it has no row. */
const everything = (page: string, specifier: string): number | undefined => {
  const cell = new RegExp(String.raw`^\| \`${specifier.replaceAll('/', '\\/')}\` \|.*\| ([\d,]+) \|$`, 'm').exec(page)?.[1];
  return cell === undefined ? undefined : Number(cell.replaceAll(',', ''));
};

describe('a drop-in façade weighs no more than its incumbent (U5)', () => {
  const page = readFileSync(PAGE, 'utf8');

  it.each(Object.entries(DROP_IN_CEILINGS))('%s, against %o', (specifier, { bytes }) => {
    const ours = everything(page, specifier);
    expect(ours, `\`${specifier}\` has no row on /docs/weight`).toBeDefined();
    expect(ours, `\`${specifier}\` bundles ${String(ours)} B, over the incumbent's ${String(bytes)} B`).toBeLessThanOrEqual(bytes);
  });

  it.each(Object.entries(OVER_INCUMBENT))('%s, over its incumbent, does not grow past %o', (specifier, { bytes, ours, gap }) => {
    const measured = everything(page, specifier);
    expect(measured, `\`${specifier}\` has no row on /docs/weight`).toBeDefined();
    expect(measured, `\`${specifier}\` bundles ${String(measured)} B, over the ${String(ours)} B its ratchet holds`).toBeLessThanOrEqual(ours);
    expect(existsSync(join(REPO_ROOT, '.sdlc/gaps', `${gap}.md`)), `${gap} names no file in .sdlc/gaps`).toBe(true);
    expect(measured, `\`${specifier}\` is at or under the incumbent's ${String(bytes)} B now: move it to DROP_IN_CEILINGS and close ${gap}`).toBeGreaterThan(bytes);
  });

  it('reads the Everything column, the last cell of the row', () => {
    expect(everything('| `a/b` | 1 | `default` 724 | `default` 724 | 1,716 |\n', 'a/b')).toBe(1716);
    expect(everything('| `a/b` | 1 | x | y | 9 |\n', 'a/c')).toBeUndefined();
  });
});

describe('the per-subpath weight page', () => {
  const page = readFileSync(PAGE, 'utf8');
  const specifiers = published();

  it('finds subpaths to check, so a broken reader cannot make this gate vacuous', () => {
    expect(specifiers.length, 'no published subpaths were found — the reader is broken, not the repo').toBeGreaterThan(50);
  });

  it.each(specifiers)('prices %s', (specifier) => {
    expect(page, `\`${specifier}\` is published and has no row on /docs/weight. Run \`npm run weight:page\` and commit it.`).toContain(`| \`${specifier}\` |`);
  });

  it('says it is generated, so nobody edits it by hand', () => {
    expect(page).toContain('Do not edit by hand');
  });

  /**
   * No line that changes when nothing was measured differently. The page once carried
   * `Generated <date> at commit <sha>.`, which every regeneration rewrote, so any two pull
   * requests that regenerated it conflicted on that line even when no row overlapped (#1855 to
   * #1858, 2026-11-25). Freshness is `--check`'s job (the describe block at the end of this file).
   */
  it('carries no per-run stamp, so two branches that regenerate it merge cleanly', () => {
    expect(page, 'a date or commit on the page conflicts between every two branches that regenerate it').not.toMatch(/^Generated \d{4}-\d{2}-\d{2}/m);
  });

  /**
   * A row of `0` is the failure mode this page already had: `export *` does not re-export
   * `default`, so a module whose only export is a default measured its whole-surface column as
   * **0 bytes** — `burgee/meow`, the largest façade in the package, reading as free.
   */
  it('prices nothing at zero', () => {
    const zeros = [...page.matchAll(/^\| `([^`]+)` \|.*\| 0 \|$/gm)].map((m) => m[1]);
    expect(zeros, 'a subpath measured 0 bytes, which is a hole in the instrument rather than a very small module').toEqual([]);
  });
});

/**
 * The page matches the build, not just the list of subpaths. `npm run weight:page -- --check`
 * runs after the build in compat.yml's `grade` job, which the required `ratchet` reads; this holds what it compares.
 * #1139 added 5 B to every commander entry and the page kept the old numbers: `burgee/commander/v14`
 * sat at 56,002 B against a page and a ratchet of 55,997, and nothing failed.
 */
/** A one-row weight page, as generated now. */
const onePage = (cell: string): string => `title\n\n| \`burgee/commander/v14\` | 14 | x | y | ${cell} |\n`;
/** The same page as a branch cut before the stamp was dropped carries it. */
const stampedPage = (stamp: string, cell: string): string => `title\n\nGenerated ${stamp} at commit \`abc1234\`.\n\n| \`burgee/commander/v14\` | 14 | x | y | ${cell} |\n`;

describe('the weight page check compares every measured line, and ignores a legacy stamp', () => {

  it('passes a legacy stamped page against an unstamped build when every row agrees', async () => {
    const { staleRows } = await import('./subpath-weight.js');
    expect(staleRows(stampedPage('2026-10-12', '56,002'), onePage('56,002'))).toEqual([]);
  });

  it('still names a moved row on a legacy stamped page', async () => {
    const { staleRows } = await import('./subpath-weight.js');
    expect(staleRows(stampedPage('2026-10-12', '55,997'), onePage('56,002'))).toHaveLength(1);
  });

  it('names a row whose bytes moved, with both readings', async () => {
    const { staleRows } = await import('./subpath-weight.js');
    expect(staleRows(onePage('55,997'), onePage('56,002'))).toEqual([
      'page: | `burgee/commander/v14` | 14 | x | y | 55,997 |\n  this build: | `burgee/commander/v14` | 14 | x | y | 56,002 |',
    ]);
  });

  it('names a row the page lacks, and one the build no longer produces', async () => {
    const { staleRows } = await import('./subpath-weight.js');
    expect(staleRows('a\n', 'a\nb\n')).toEqual(['page: \n  this build: b', 'page: (nothing)\n  this build: ']);
    expect(staleRows('a\nb\n', 'a\n')).toEqual(['page: b\n  this build: ', 'page: \n  this build: (nothing)']);
  });

  it('is run by a job the required ratchet reads, after that job builds', () => {
    const workflow = readFileSync(join(REPO_ROOT, '.github/workflows/compat.yml'), 'utf8');
    const grade = workflow.slice(workflow.indexOf('\n  grade:'), workflow.indexOf('\n  ratchet:'));
    const build = grade.indexOf("npx turbo run build --filter='./packages/*'");
    const check = grade.search(/matrix\.part == 'burgee rest' .*\n\s+run: npm run weight:page -- --check/u);
    expect(build, 'the grade job builds the packages').toBeGreaterThan(-1);
    expect(check, 'one part of the grade job runs `npm run weight:page -- --check`').toBeGreaterThan(build);
  });
});
