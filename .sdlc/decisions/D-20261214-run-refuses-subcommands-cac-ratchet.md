---
id: D-20261214-run-refuses-subcommands-cac-ratchet
subject: 'run() refuses a command with subcommands, and a kebab option key''s error names the camelCase key: are 71 B on the bare bundle worth raising lighter-than-cac?'
taken: 'Taken by an agent session under the owner''s standing delegation (2026-11-30), 2026-12-14'
date: '2026-12-14'
superseded_by: —
---

**Yes. `lighter-than-cac` rises 2.35 → 2.40.** The bare `burgee` bundle measures 24,582 B
(was 24,511), over cac's 10,452 B = 2.352. The derive rule unchanged: (24,582 + 80) / 10,452 =
2.360, rounded up to the next 0.05, is 2.40.

B4's byte ceiling on the bare bundle (`benchmarks/axes/weight.ts`) rises with it, 24,560 → 24,650:
CI's 24,582 plus its ~32 B drift, rounded up to the next 50.

**What costs the bytes.** One line in `run()`: a command with `commands` throws
`burgee: use defineProgram` (about 55 B), and the option-key clash in `checkDefinition` now ends
`; keep "<camelKey>"` (about 16 B).

**Why pay it.** Both were traps found building ringosec on 2.2.6. `run(defineCommand({ commands }))`
dropped every subcommand silently, so each one answered "unknown command", and the clash error
named the conflict but not the key to keep. A silent drop costs a user an afternoon; the bytes
are the smallest form that names the fix.

**Rejected.** Making `run()` build the tree through `defineProgram` pulled 968 B into the bare
bundle (2.438×). Trimming unrelated error messages to fit under 2.35 would trade other
messages' clarity for this one's and leave 0 B for CI's heavier build.
