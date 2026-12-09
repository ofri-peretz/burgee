---
"oxmutate": patch
---

`incremental` now works with `testRunner: "command"`. Before, the command runner returned before the cache was
written, so every run re-ran every mutant (lanai's pre-push: 202 mutants, 9 minutes, against a 5-minute hook
timeout). A verdict is keyed on oxmutate, node, the lockfile, the options, the command and a hash of every file
the sandbox copies, and is reused only while none of them changed. When every verdict is reused, the dry run is
skipped too.
