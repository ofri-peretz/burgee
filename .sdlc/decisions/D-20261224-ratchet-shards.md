---
id: D-20261224-ratchet-shards
subject: "burgee's grades run on three runners, and the required ratchet merges them"
taken: 'Taken — the owner set the goal that every pull request check finishes within 180 seconds of the push'
date: '2026-12-24'
superseded_by: —
---

`grade`'s burgee part is now four: `ink` alone, four slow hosts, every other current host, and
`--majors` (`scripts/compat-shards.ts`). Each uploads its `results.json`. `ratchet` keeps its required name,
fails unless every part succeeded, merges the four files, refuses a host graded by no shard or by
two, and runs `compat:page -- --check` on the result.

## Measured before deciding

The burgee part took 336 to 445 s on the four latest pull-request runs that graded it. Locally,
with `--progress`: `ink` 136 s, the other current hosts 158 s, `--majors` 89 s.

The first CI run had three parts: `ink` 158 s, the other current hosts 173 s, `--majors` 131 s,
so the middle one was split again. `ink` stays over 150 s: it is one host, 136 s of the 158.

**The cost:** three more jobs per pull request, and `ratchet` takes an install and a merge.

## Rejected

- Grading hosts side by side on one runner: some vendored suites kill a case at a fixed 1000 ms.
- A separate merge job: it would be one more job for work the required one can do.
