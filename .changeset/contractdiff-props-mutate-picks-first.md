---
"contractdiff": patch
---

`props` breaks a value by picking the break first and building only that one. It used to copy the payload once for every break it could make, and build every `maxLength`/`maxItems` break's long value, before picking one; on wide payloads that was most of the run (EPA echo at 1,000 values: over 300 s on the corpus lane, now 18 s; EVE: 92 s). Same seed, same draws, same results.
