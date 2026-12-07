# CLAUDE.md

Map, commands and package layout: [AGENTS.md](./AGENTS.md). Every other rule is a check whose
failure message names the fix.

Domain terms, and the words to avoid, are in [GLOSSARY.md](./GLOSSARY.md); the shared ones are in
[Interlace's](https://github.com/ofri-peretz/interlace/blob/main/GLOSSARY.md). `/grill-with-docs` keeps it current.

- Turbo rebuilds dependents: a `packages/*` change can make `turbo run test` far slower than the
  package's own vitest run.
- Every number in prose comes from a file in this repo (a generated page, a baseline, a band);
  a claim that cannot be measured is written as _unmeasured_. (judgment, until provedone)
