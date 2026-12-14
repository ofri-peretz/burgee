---
"burgee": minor
---

`run()` refuses a command that declares `commands` with `burgee: use defineProgram`, where it used to drop the subcommands silently so each answered "unknown command". A kebab-case option key such as `max-files` is still refused, and the error now names the key to keep: `keep "maxFiles"`.
