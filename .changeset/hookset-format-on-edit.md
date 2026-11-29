---
"hookset": minor
---

`init --claude` vendors a fifth Claude Code hook, `format-on-edit.mjs`: on PostToolUse for Edit, Write and MultiEdit it runs the repo's own `node_modules/.bin/prettier --write` on the file just written, only in a repo that formats with prettier (a config, `.prettierignore`, a `prettier` key or a `prettier --check` script). It never blocks and prints nothing; `HOOKSET_FORMAT=0` turns it off.
