---
id: D-20261129-provedone-intent-profiles
subject: "How does `provedone intent check` read a repository whose intents use another format, such as blog's?"
taken: "a named profile per format, chosen with `--profile`; the files stay as they are — the verification loop, 2026-11-29, under the standing rules (an internal design of a published package's new option)"
date: "2026-11-29"
superseded_by: —
---

**`provedone intent check --profile <name>` reads intents in a named format. The default `sdlc`
profile is today's behaviour, byte for byte. A second profile, `frontmatter`, reads blog's
format.** The repository's files are not changed to fit the tool.

Blog keeps 38 intents in `docs/sdlc/intents/` as flat files. Each is `<slug>.intent.md`, with
`<slug>.plan.md` beside it. Status is in YAML frontmatter (`status:` one of open, shipped,
closed, withdrawn). The title is `# Intent: <title>`, and the sections are `## What`,
`## Why now`, `## Constraints`, `## How we will know it worked` and `## Not doing`. A shipped
intent records what happened under `## Outcome`. Blog's `apps/engage` reads these files too, so
renaming their headings would break a running consumer.

What a profile holds: whether intents are folders or flat files, and the design file's suffix
when flat. The title pattern, the status field and its allowed values. The required sections.
Which status needs a design file, and which status counts as shipped. Where non-goals must be
recorded (the design file, or a required intent section). What counts as evidence.

Rejected:

- **Migrate blog to the `sdlc` headings.** It churns 38 files, it breaks engage's parser, and it
  pushes one tool's vocabulary onto a format that already says the same things.
- **A per-repository config file of regexes.** It is a second schema to validate and document,
  with no second user yet. A named profile is data inside provedone that its own tests pin. A
  third format becomes a third profile, and the config file can wait until a format we don't
  own needs one.
- **Auto-detect the format.** A tree that half matches would be read with the wrong rules,
  silently. Naming the profile on the command line keeps the choice visible in CI.

Out of scope: `intent new` and `done` keep the folder layout. Blog scaffolds intents with its
own `npm run sdlc:new`.
