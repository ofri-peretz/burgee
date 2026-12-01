---
'hookset': minor
---

The pre-push preset no longer runs a `hookset-proofline` step (`npm run --if-present hook:proofline`), and `hookset check` no longer warns that the proofline station is not declared. The commit-msg `provedone` station (`hook:provedone`, a `Verified-by:` receipt) replaced it, no repo declares `hook:proofline`, and the warning showed in every consumer repo while the station it named was already live.
