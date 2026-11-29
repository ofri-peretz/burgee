/**
 * The rules of `scripts/intent-artifacts-lock.test.ts` (spec R2), as data any repository can run:
 * each finding names the intent, the rule and the `fix:`. Pure: the caller reads the files.
 */
import { codeSpans, items, section, tableRows } from './markdown.js';

export const STATUSES = ['draft', 'review', 'approved', 'shipped', 'dropped'] as const;
export const INTENT_SECTIONS = ['## What is wanted', '## Why now', '## Constraints'] as const;
export const SUCCESS_HEADINGS = ['Success criteria', 'How we will know it worked'] as const;
export const REJECTION = /^## (Rejected\b|Explicit non-goals|Non-goals|Out of scope|Risks and rejected)/mu;
/** Where a shipped intent records how it was checked: a heading, or an evidence table. */
export const EVIDENCE = /^## (Shipped|Restated)\b|^\| *Criterion *\|/mu;

export interface Finding {
  readonly intent: string;
  readonly rule: string;
  readonly message: string;
  readonly fix: string;
}

/**
 * The format a repository writes its intents in (D-20261129-provedone-intent-profiles): where each
 * one lives, how it names its title and status, and which sections it must hold. The files stay as
 * the repository wrote them; the profile is how provedone reads them.
 */
export interface IntentProfile {
  /** `undefined`: a folder per intent holding `intent.md`. Else flat `<slug>.intent.md` files, the design file being `<slug>` plus this suffix. */
  readonly flat: string | undefined;
  readonly title: RegExp;
  readonly titleLine: string;
  readonly titleFix: string;
  readonly statusOf: (intent: string) => string | undefined;
  readonly statusFix: string;
  readonly statuses: readonly string[];
  readonly sections: readonly string[];
  /** The statuses that need a design file, and the status a fix sets one back to. */
  readonly needsSpec: readonly string[];
  readonly back: string;
  readonly shipped: string;
  /** What the design file must record as rejected; `undefined` when a required intent section already holds the non-goals. */
  readonly rejection: RegExp | undefined;
  readonly evidence: RegExp;
}

/** burgee's and eslint's format: `<slug>/intent.md`, `# Intent — <title>`, `**Status:**` under it. */
export const SDLC: IntentProfile = {
  flat: undefined,
  title: /^# Intent — \S/mu,
  titleLine: '# Intent — <title>',
  titleFix: 'make the first line `# Intent — <short title>`',
  statusOf: (intent) => /^\*\*Status:\*\*\s*([a-z]+)/mu.exec(intent)?.[1],
  statusFix: `write \`**Status:** <${STATUSES.join('|')}>\` under the title`,
  statuses: STATUSES,
  sections: INTENT_SECTIONS,
  needsSpec: ['approved', 'shipped'],
  back: 'review',
  shipped: 'shipped',
  rejection: REJECTION,
  evidence: EVIDENCE,
};

const FRONTMATTER_STATUSES = ['open', 'shipped', 'closed', 'withdrawn'] as const;

/** blog's format: flat `<slug>.intent.md` beside `<slug>.plan.md`, the status in YAML frontmatter, `## Not doing` for non-goals. */
export const FRONTMATTER: IntentProfile = {
  flat: '.plan.md',
  title: /^# Intent: \S/mu,
  titleLine: '# Intent: <title>',
  titleFix: 'make the first heading `# Intent: <short title>`',
  statusOf: (intent) => {
    const front = /^---\n[\s\S]*?\n---(?:\n|$)/u.exec(intent);
    return front === null ? undefined : /^status:[ \t]*([a-z]+)/mu.exec(front[0])?.[1];
  },
  statusFix: `write \`status: <${FRONTMATTER_STATUSES.join('|')}>\` in the frontmatter`,
  statuses: FRONTMATTER_STATUSES,
  sections: ['## What', '## Why now', '## Constraints', '## Not doing'],
  needsSpec: ['shipped'],
  back: 'open',
  shipped: 'shipped',
  rejection: undefined,
  evidence: /^## (Outcome|Shipped)\b|^\| *Criterion *\|/mu,
};

/** The profiles `intent check --profile` takes, by name; the first is the default. */
export const PROFILES = { sdlc: SDLC, frontmatter: FRONTMATTER } as const satisfies Record<string, IntentProfile>;

/** The status an intent's header declares, or undefined. */
export const statusOf = (intent: string, profile: IntentProfile = SDLC): string | undefined => profile.statusOf(intent);

/** Where a repository keeps its intents, and what it calls the design file beside each `intent.md`. */
export interface IntentLayout {
  /** The intents directory as the fix lines show it (default `.sdlc/intents`). */
  readonly dir?: string;
  /** The design file's name: burgee's `spec.md` (the default), eslint's `design.md`. A flat profile names its own. */
  readonly spec?: string;
  /** The format the intents are written in (default {@link SDLC}). */
  readonly profile?: IntentProfile;
}

/** The design file's name as a fix shows it, and its path from the root. */
const designFile = (slug: string, dir: string, named: string, profile: IntentProfile): { name: string; path: string } =>
  profile.flat === undefined ? { name: named, path: `${dir}/${slug}/${named}` } : { name: `${slug}${profile.flat}`, path: `${dir}/${slug}${profile.flat}` };

/** Every finding for one intent: its intent text and, when it has one, its design file's text. */
export const checkIntent = (slug: string, intent: string, spec: string | undefined, { dir = '.sdlc/intents', spec: named = 'spec.md', profile = SDLC }: IntentLayout = {}): Finding[] => {
  const found: Finding[] = [];
  const add = (rule: string, message: string, fix: string): void => {
    found.push({ intent: slug, rule, message, fix });
  };
  const { name, path } = designFile(slug, dir, named, profile);
  if (!profile.title.test(intent)) add('title', `no \`${profile.titleLine}\` line`, profile.titleFix);
  const status = profile.statusOf(intent);
  if (!(profile.statuses as readonly (string | undefined)[]).includes(status)) add('status', `unknown or missing status "${String(status)}"`, profile.statusFix);
  for (const heading of profile.sections) if (!intent.includes(heading)) add('section', `lacks ${heading}`, `add a \`${heading}\` section`);
  if (section(intent, SUCCESS_HEADINGS) === undefined) add('success', 'no `## Success criteria`', 'add `## Success criteria`: each line checkable by a person or a command');
  if ((profile.needsSpec as readonly (string | undefined)[]).includes(status) && spec === undefined) {
    add('spec', `is "${String(status)}" but has no ${name}`, `write ${path}, or set the status back to ${profile.back}`);
  }
  if (spec !== undefined && profile.rejection !== undefined && !profile.rejection.test(spec)) add('rejected', `${name} records nothing rejected`, `add \`## Rejected alternatives\` or \`## Out of scope\` to ${name}`);
  if (status === profile.shipped) {
    for (const row of countless(intent)) {
      add(
        'filter-count',
        `evidence row "${row.criterion}" filters tests by name (\`${row.command}\`) but records no passed count`,
        'add the count the run printed to its Output cell, e.g. `1 passed`: a name filter that matches nothing exits 0 with every test skipped',
      );
    }
  }
  return found;
};

/** A test runner's filter by test name: vitest and jest `-t`/`--testNamePattern`, node `--test-name-pattern`, mocha and Playwright `--grep`. */
const NAME_FILTER = /\s(?:-t|--testNamePattern|--test-name-pattern|--grep)[\s=]/u;
/** A recorded count of passing tests: a code span of the Output cell that is the count and nothing else. */
const PASSED_COUNT = /^\d+ passed$/u;

/**
 * Evidence rows whose command filters tests by name and whose Output cell records no `N passed`.
 * A name filter that matches nothing exits 0 with every test skipped, so a renamed or deleted test
 * leaves such a row green on re-run; the recorded count is what turns it red (seen in burgee on
 * 2026-11-25: `-t "band for bnad"` exited 0).
 */
const countless = (intent: string): EvidenceRow[] =>
  evidenceRows(intent).filter(
    // Stryker disable next-line ConditionalExpression: the guard is for the type; NAME_FILTER reads undefined as "undefined", which never matches
    (row) => row.command !== undefined && NAME_FILTER.test(row.command) && !codeSpans(row.output).some((span) => PASSED_COUNT.test(span)),
  );

/** True when a shipped intent records no evidence: none of its profile's evidence headings, no evidence table. */
export const unevidenced = (intent: string, profile: IntentProfile = SDLC): boolean => profile.statusOf(intent) === profile.shipped && !profile.evidence.test(intent);

/** One finding per index row of `readme` whose status cell disagrees with the intent's own header. */
export const indexDrift = (readme: string, statuses: ReadonlyMap<string, string | undefined>): Finding[] =>
  [...statuses].flatMap(([slug, real]) =>
    readme
      .split('\n')
      .filter((line) => line.startsWith('|') && line.includes(`[\`${slug}/\`]`))
      .flatMap((row) => {
        const shown = (row.split('|').at(-2) as string).trim();
        return (STATUSES as readonly string[]).includes(shown) && shown !== real
          ? [
              {
                intent: slug,
                rule: 'index',
                message: `the index says "${shown}", the intent says "${String(real)}"`,
                fix: `set the index row's status to "${String(real)}"`,
              },
            ]
          : [];
      }),
  );

/** The success criteria of an intent, in order, numbered from 1. */
export const criteria = (intent: string): string[] => {
  const body = section(intent, SUCCESS_HEADINGS);
  return body === undefined ? [] : items(body);
};

/** Criterion, command, output: a row with fewer cells is not evidence. */
const EVIDENCE_CELLS = 3;

export interface EvidenceRow {
  readonly criterion: string;
  readonly command: string | undefined;
  readonly output: string;
}

/**
 * Each row of an evidence table (`| Criterion | Command… | Output |`). `command` is set only when
 * the cell is one code span and nothing else: a plain shell command (spec R3). Anything with prose
 * around it is a description of what ran, which cannot be re-run, and says so as `undefined`.
 */
export const evidenceRows = (intent: string): EvidenceRow[] =>
  tableRows(intent, 'Criterion')
    .filter((row) => row.length >= EVIDENCE_CELLS)
    .map((row) => {
      const [criterion, command, output] = row as [string, string, string];
      return { criterion, command: /^`[^`]+`$/u.test(command) ? codeSpans(command)[0] : undefined, output };
    });

/** The exit code an output cell records (`exit 2`), else 0. */
export const expectedExit = (output: string): number => Number(/\bexit (\d+)\b/u.exec(output)?.[1] ?? 0);

/** The code spans of an output cell that the re-run's output no longer contains. */
export const missingOutput = (output: string, actual: string): string[] => codeSpans(output).filter((span) => !actual.includes(span));

/** The `<YYYY-MM-DD>` and `<handle>` of a template, filled. */
export const fillTemplate = (template: string, date: string, owner: string): string => template.replaceAll('<YYYY-MM-DD>', date).replaceAll('<handle>', owner);

/** A slug `intent new` accepts: lowercase words joined by `-`. */
export const SLUG = /^[a-z\d]+(?:-[a-z\d]+)*$/u;
