---
"hookset": patch
---

guard-bash lints a `git commit` message against the repo the commit runs in (`cd X &&` or `git -C X`), not the session's cwd.
