---
"oxmutate": patch
---

Run from outside the project (`npx oxmutate` from npx's cache) under a DOM test environment such as jsdom, every mutant was a `RuntimeError` with no reason: inlining every dependency also sent oxmutate's own runner through Vite. Its own files are now left to Node, so those runs get real verdicts. A run in which every mutant ended in an error now exits 1 and says nothing was measured, and its score reads `n/a` instead of 100%.
