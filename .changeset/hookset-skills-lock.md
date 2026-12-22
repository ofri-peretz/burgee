---
'hookset': minor
---

`hookset check` now reads `.claude/skills.lock`, the file a sync from `ofri-peretz/skills` writes. A
skill the lock lists and the repo lacks is an error; one the repo edited is a warning, because the
sync keeps a repo's own edits. `hookset init --claude` leaves the skills in the lock alone and still
writes its own copy of the others. A repo without the file sees no change.
