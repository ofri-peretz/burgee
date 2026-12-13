---
"linegauge": patch
---

`validate` refuses a width override field linegauge does not read (`reason` for `why`, `column` for `columns`) as
`E_PLUGIN_SCHEMA`, naming the fields it reads. The published schema's `additionalProperties: false` already refused
them; until now linegauge registered the override and ignored the field.
