---
'oxmutate': patch
---

A run's volume is labelled with its repository path, and each run removes this machine's unused volumes whose repository is gone. A deleted worktree no longer leaves its install volume behind (33 of them had piled up to 31 GB on one machine).
