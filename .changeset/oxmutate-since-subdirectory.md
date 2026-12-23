---
"oxmutate": patch
---

`--since` selects the changed lines when the project is a subdirectory of the repository; it selected no mutant and passed. The git settings `diff.relative`, `diff.noprefix` and `diff.mnemonicPrefix` no longer change what `--since` selects, and `diff.relative` no longer hides changed tests from `--frozen-oracle`. A `--since` run that selects no mutant although the project has changed lines now says so on stderr.
