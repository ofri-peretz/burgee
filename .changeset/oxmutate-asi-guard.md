---
'oxmutate': patch
---

A mutant switch that opens an expression statement no longer joins the line before it in code written without semicolons. The switch opened its line with `(`, so `const u = m ?? {}` followed by `tokens += u.a` became `const u = (…)(…)`, and the dry run failed with "Cannot access 'u' before initialization". Such a switch now leads with `void 0` and a comma: `void` cannot continue the previous line, and the comma leaves the statement's value as it was.
