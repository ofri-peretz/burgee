---
'hookset': patch
---

`verify-before-stop` no longer blames a session for code it did not write. Ownership is now per checkout, so moving to another worktree does not claim what was already uncommitted there, and overlapping Bash calls each keep their own snapshot.
