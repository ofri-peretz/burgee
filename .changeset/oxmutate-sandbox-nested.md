---
'oxmutate': patch
---

The mutation sandbox no longer copies nested repositories or nested `node_modules`, and each run sweeps the sandboxes left by runs that were killed.
