---
id: D-20261209-controlroom-plugin-unknown-fields-weight
subject: 'controlroom refuses a keymap or pane field the family schema refuses: are 378 B on `./plugin` and the root worth it?'
taken: 'Taken by the autonomous loop under the owner''s standing delegation (2026-11-23), 2026-12-09'
date: '2026-12-09'
superseded_by: —
---

**Yes. Two static-graph budgets in `packages/controlroom/src/weight.test.ts` rise**, each the
measurement rounded up to the next 50 B: `./plugin` 4,250 → 4,650 (measured 4,624, was 4,246) and
`.` 24,250 → 24,650 (measured 24,609), since the root reaches `plugin.js`.

**What costs the bytes.** `refuseUnknown` in `plugin.js` (one loop, one refusal with its fix) and
its two calls, from `validateKeymap` and `validatePane`.

**Why pay it.** The contract-properties agreement property (`plugin-arbitraries.test.ts`) found
that controlroom kept a plugin whose keymap or pane carried a field it does not read, while the
schema it publishes refuses that plugin (`additionalProperties: false`). A misspelt `label` for
`labels` was a hint line that silently showed nothing. The schema and the host must give one
verdict on one plugin; bellpull's `when` closed the same gap the same way.

**Rejected.** Loosening the schema (`additionalProperties` open) would let every host's typo
through to agree with controlroom. Moving the check into a shared helper in caique or flagstaff
would add an import to `./plugin`'s allow list for 300 B of code.
