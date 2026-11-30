---
'hookset': patch
---

The Claude pack passes oxlint's correctness, suspicious and perf categories, so a consumer that lints its whole tree (serverless does) no longer fails on the vendored `guard-bash.mjs` and `verify-before-stop.mjs`. A pack test runs oxlint over every hook to keep it that way.
