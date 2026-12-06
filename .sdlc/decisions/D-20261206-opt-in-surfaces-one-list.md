---
id: D-20261206-opt-in-surfaces-one-list
subject: "How does a program turn on burgee's extra surfaces in a drop-in: one option per surface, or one list?"
taken: "one list, `surfaces`, naming each surface to turn on — the OSS loop, 2026-12-06, drafting opt-in-surfaces (reversible until the release that ships it)"
date: "2026-12-06"
superseded_by: —
---

**One option, `surfaces`, takes the names of the surfaces to turn on (`['schema', 'json', 'mcp',
'completion']`).** Omitted or empty, the drop-in adds nothing.

A future surface then adds a value, not an option, which is what the concurrently maintainer asked
for on open-cli-tools/concurrently#639: any future feature off by default too.

Rejected: one boolean per surface. Four options today and one more per surface, each a new name in
the drop-in's API.
