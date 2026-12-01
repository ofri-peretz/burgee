---
'hookset': minor
---

`hookset check` fails `unreadable-action-ref` on a step action whose ref holds an `@` (`.../triggerlist-review@hookset@1.1.1`), the hookset remote included: GitHub fails such a workflow before any job starts. A reusable workflow at a `hookset@<version>` tag still passes.
