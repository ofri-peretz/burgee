---
id: C-20261224-timed-out-weekly-b1-is-silent
section: C
status: open
source: 'ci/no-silent-scheduled-failures: the audit of which scheduled runs can fail unseen'
needs: 'a change to nightly-report.yml → `bench`, and to the lock assertion that keeps B1 unwatched'
---

`bench.yml`'s weekly `agent` job (B1 agent cost) reports from a step of its own, which runs only when
the job reaches it. If the job fails earlier, hits its 60-minute limit or is cancelled, that step does
not run, and `nightly-report.yml` → `bench` does not watch the job. The same reporter opens nothing
for a Benchmarks run cancelled before any job started, and the `compat` one likewise.
`scripts/heavy-ci-nightly-lock.test.ts` asserts today that a cancelled B1 job opens nothing.
