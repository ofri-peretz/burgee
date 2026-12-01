---
"replz": patch
---

`scorecard --ci` no longer counts an attempt that waited for approval (`action_required`, a first-time or bot contributor's run) as a failure. Such an attempt never ran, so the run's approval looked like a re-run and lowered pass^k: on blog, all 17 re-runs in 30 days were approvals, and pass^3 read 0.88 where it is 1.0. For each green run past its first attempt, replz now reads the earlier attempts' conclusions and leaves out the ones that waited.
