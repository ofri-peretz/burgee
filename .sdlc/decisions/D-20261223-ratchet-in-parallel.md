---
id: D-20261223-ratchet-in-parallel
subject: 'How the ratchet and the unit test job get shorter without testing less: their parts run on separate runners, behind the same required names'
taken: 'Taken — the owner asked for the cut on 2026-12-23 ("Lets plan, design and execute")'
date: '2026-12-23'
superseded_by: —
---

**1. The ratchet's four grades run as three jobs.** `grade` has a part for burgee (current and
previous majors, then the page check, which reads both from one `results.json`), one for the real
packages, and one for the previous majors' real packages with the weight page check. `ratchet` keeps
the required name and passes only when every part succeeded.

**2. The repository's locks run beside the unit tests**, in a `locks` job `Quality (Full) Gate` needs.

## Measured before deciding

Medians over 12 pull requests. The ratchet took 898 s and finished last in all 12: real packages
406 s, burgee 272 s, previous majors 81 s, their real packages 86 s. `Unit Tests (Turbo)` took 448 s:
suites 228 s, locks 144 s.

**The cost:** up to four more jobs per pull request, one of them a few seconds long.

## Rejected

- Running the grades side by side on one runner: some vendored suites kill a case at a fixed 1000 ms,
  so a busy machine turns into a false fall.
- One job per grade: burgee's two would then need their results merged before the page check.
