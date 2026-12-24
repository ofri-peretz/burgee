---
"oxmutate": patch
---

The frozen oracle's `git diff --name-only` listing was split on `\n` only. A native Windows
build of git leaves a trailing `\r` on each line, so the path never matched a changed test file
built with `path.join`, and a test file edited on Windows was silently treated as unchanged.
