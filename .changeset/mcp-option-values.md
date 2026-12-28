---
'burgee': patch
---

`--mcp`: a tool argument that starts with `-` can no longer switch an option on. An option's value is now passed as `--name=value`, and a positional argument that starts with `-` is refused with `"target" must not start with "-"` (a lone `-` still works). A request line that is `null` gets an "invalid request" reply and the server keeps running.
