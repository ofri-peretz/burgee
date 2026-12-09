---
"controlroom": patch
---

`validate` refuses a keymap or pane field controlroom does not read (`label` for `labels`, `title` on a pane) as
`E_PLUGIN_SCHEMA`, naming the fields it reads. The published schema's `additionalProperties: false` already refused
them; until now controlroom kept the plugin and ignored the field.
