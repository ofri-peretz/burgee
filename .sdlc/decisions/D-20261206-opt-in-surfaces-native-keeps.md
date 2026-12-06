---
id: D-20261206-opt-in-surfaces-native-keeps
subject: "Does burgee's native engine also turn its surfaces off by default, or only the drop-ins?"
taken: "only the drop-ins; the native engine keeps them on — the OSS loop, 2026-12-06, drafting opt-in-surfaces (reversible until the release that ships it)"
date: "2026-12-06"
superseded_by: —
---

**Only `burgee/yargs` and `burgee/commander` turn the surfaces off by default. A program written
against burgee itself keeps them on.**

The ask is about drop-ins, where the author chose yargs or commander and did not choose burgee's
surfaces. An author who writes against burgee chose them.

Rejected: off everywhere. It changes the native engine's published default with no one asking for it.
