---
"hookset": minor
---

`hookset init --claude` now writes a planning kit, and `hookset check` reports any piece that is missing:
`grill-me` and `grilling` (interview before planning), `domain-modeling` with its glossary and ADR formats
(vendored from mattpocock/skills, MIT, pinned), `plan` (writes `intent.md` and `spec.md`, then stops at the
human gate), and a shared `.github/PULL_REQUEST_TEMPLATE.md` checklist marked `hookset:pr-checklist v1`.
