---
'bellpull': patch
'burgee': patch
---

bellpull's `cross-spawn` drop-in now escapes `cmd.exe` arguments the way cross-spawn 7.1.2 does, closing three Windows command-injection advisories. burgee grades cross-spawn at 7.1.2.
