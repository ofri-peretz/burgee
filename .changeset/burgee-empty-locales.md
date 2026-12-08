---
"burgee": patch
---

`burgee check` (through `checkLocales`) refuses a pack whose `locales` is `{}`, as
`burgee/locale-pack-schema.json` already did (`minProperties: 1`), with `E_PLUGIN_SCHEMA` and the fix to write.
Before, a pack that speaks no language passed the check, so the schema and burgee gave two verdicts on one pack.
