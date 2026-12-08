---
"bellpull": patch
---

`validate` (and so `register`) refuses a resolver whose `extensions` is not an array of strings, as
`bellpull/schema.json` already did, with `E_PLUGIN_SCHEMA` and the fix to write. Before, `extensions: ".exe"` or `0`
registered, so the schema and the host gave two verdicts on one plugin.
