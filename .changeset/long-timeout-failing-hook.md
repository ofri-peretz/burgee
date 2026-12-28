---
'burgee': patch
---

A `--timeout` longer than about 24.8 days no longer ends the run at once, and a plugin whose `onError`
hook throws no longer hides the command's own error: the failure is a process warning instead.
