---
id: D-20261226-oxlint-replaces-eslint
subject: 'Oxlint runs our plugins on our own code, and ESLint no longer does'
taken: 'Taken — the owner''s directive of 2026-12-26'
date: '2026-12-26'
superseded_by: —
---

**The owner: "We want t replace eslint with oxlint, remember ?"**

One Oxlint run replaces two linters. `oxlint.config.mts` loads the Interlace plugins and truepass
through `jsPlugins`, beside Oxlint's own rules. Every rule that was on is still on. `eslint.config.mjs`,
`.oxlintrc.json` and `eslint-suppressions.json` are gone.

ESLint stays installed for two things: `lint:guidance`, because Oxlint does not read Markdown, and
truepass's own tests, because truepass is a plugin for both linters.

## Measured before deciding

- **The whole repository:** ESLint reported 45 findings and Oxlint 51, both counting the 39 accepted
  truepass findings. No finding was lost. The others are on the files this change adds or removes.
- **Planted violations:** 3,032 examples from the documentation of all 31 plugins, 505 rules on in both.
  310 rules reported in both, and no rule that reported in ESLint was silent in Oxlint. ESLint reported
  9,102 findings and Oxlint 9,073; the 29 others are in files with an `eslint-disable` comment, which the
  ESLint run was told to ignore. The rules no example triggers are not proven either way.
- **Time:** on a busy laptop a whole-repository run took 67 to 95 s in Oxlint and 61 to 68 s in ESLint,
  so a full run is not faster. The plugins are JavaScript in both. The 3,032 examples took 16.6 s
  against 28.6 s, and a pull request now starts one linter instead of two.

**The cost:** Oxlint's JavaScript plugins are an alpha feature. Rule options reach a plugin as JSON, so
a regular expression in an option has to become an override. Oxlint has no `no-restricted-syntax`, so
`scripts/oxlint-plugin.mjs` carries it. It has no suppressions file either, so the 39 accepted findings
are comments on their own lines, and `--report-unused-disable-directives` fails one that outlives its
finding. If the Lint job is slower over the next 12 pull requests, this is reverted.
