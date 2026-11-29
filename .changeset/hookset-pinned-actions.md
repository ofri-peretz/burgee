---
"hookset": minor
---

`hookset check` fails on a `uses:` under `.github` that names a tag or a branch instead of a commit SHA (`unpinned-action`), by file and line, with the `git ls-remote` that finds the commit. A tag can be moved to other code; a SHA cannot. Local actions, docker images and the hookset remote itself (pinned by its `hookset@<version>` tag) are exempt.
