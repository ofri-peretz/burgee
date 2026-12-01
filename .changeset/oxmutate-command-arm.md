---
'oxmutate': patch
---

The command runner arms each mutant in the instrumented files as well as through the env, with one sandbox per worker, so a test host that runs code with no `process` (Claude Code's `claude plugin test`) sees the mutant. Before, every mutant survived there: subagent-gateway's `hooks/rules.ts` read 0% (688 survived) and now reads 71.95% (495 killed).
