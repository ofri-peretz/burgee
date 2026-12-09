---
'contractdiff': patch
---

`props --emit` now draws the entries of a map-type object: where `additionalProperties` is a schema, the generated arbitrary adds up to four entries under names the object does not declare, each drawn from that schema. Before, every such object was drawn as `{}` (or with its declared properties only), and `notGenerated` did not say so.
