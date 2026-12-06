---
"contractdiff": patch
---

`props` compares a keyword two `allOf` parts both set once per schema, not once per draw. Microsoft Graph's discriminators hold mappings of thousands of names, and comparing them afresh on every merge was six tenths of its run: 100 values took 465 s, now 135 s. Same results.
