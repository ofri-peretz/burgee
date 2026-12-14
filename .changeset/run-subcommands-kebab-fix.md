---
"burgee": minor
---

`run()` now runs a command that declares `commands`: it builds the tree through `defineProgram`, where it used to drop the subcommands silently so each answered "unknown command". A kebab-case option key such as `max-files` is still refused, and the error now names the fix: `keep one, keyed "maxFiles"`.
