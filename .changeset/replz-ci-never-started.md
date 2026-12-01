---
'replz': minor
---

`replz scorecard --ci` keeps runs GitHub failed before any job started (a workflow file it could not read) out of each check's firing count, counts them as `unread`, and names those workflows with `actionlint` as the next step. The header now reads "CI checks in the window (failed / ran)". subagent-gateway's review workflow read 17 of 43 failed; 16 of those never started.
