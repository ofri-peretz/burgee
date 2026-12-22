---
"contractdiff": patch
---

`props --emit` writes `import * as fc from 'fast-check'`, so the emitted arbitraries work with fast-check 5, which has no default export, as well as 4.
