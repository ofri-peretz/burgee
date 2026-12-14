---
'hookset': minor
---

Pre-push now waits in one machine-wide queue first. `hookset-queue` runs the new `heavy` script,
which lets at most two heavy jobs run at once and holds the slot until the push ends, so pushes from
many sessions take turns and no step spends its own timeout waiting. A killed job frees its slot.
Without `heavy` on `PATH` the step passes at once.
