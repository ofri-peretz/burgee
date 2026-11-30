---
'replz': minor
---

`replz scorecard --ci` scores pass^3 per CI check from its re-runs: every completed workflow run in the window is read through `gh`, a run that passed after re-runs counts its earlier attempts as failures on passing code, and `--json` lists each check under `checks`, the least reliable first. `minPassK` in the band file holds it.
