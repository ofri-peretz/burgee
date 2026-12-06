---
id: D-20261206-npm-search-length-not-downloads
subject: 'npm-search: send controlroom and flagstaff to a shortest description, not to an adoption intent, and keep one incumbent in each?'
taken: 'Taken in the building session, 2026-12-06, under the owner''s standing rule to proceed on defaults (relayed by the coordinator); reversible by the next release'
date: '2026-12-06'
superseded_by: —
---

**Taken: controlroom and flagstaff get the shortest description positioning R7 allows. Each keeps
its phrase, its dependency sentence and one incumbent, the largest by downloads.** This amends
[D-20261125-npm-search-shorter-openings](./D-20261125-npm-search-shorter-openings.md), which said
a second miss goes to an adoption intent rather than another rewording.

| Package | Before | After |
| --- | --- | --- |
| controlroom | `TUI framework with a static view for pipes and CI. … Drop-in alternative to ink.` (119) | `TUI framework. No dependency outside the burgee family. Drop-in alternative to ink.` (83) |
| flagstaff | `CLI spinner, progress bars, boxes and tables. … Drop-in alternative to ora, log-update, boxen and cli-table3.` (148) | `CLI spinner. No dependency outside the burgee family. Drop-in alternative to ora.` (81) |

**Why.** [`research/npm-search-downloads-2026-12-06.md`](../research/npm-search-downloads-2026-12-06.md):
the #10 package for "tui framework" has 30 weekly downloads and for "cli spinner" 220, against
our 236 and 286. Downloads are not what holds them out. The 2026-11-25 rewording measured the
length term at about length^−0.7, and at that exponent the shortest descriptions predict
~146 against 142.5 and ~175 against 154.

**What it costs.** flagstaff's description stops naming log-update, boxen and cli-table3, and its
first sentence stops naming progress bars, boxes and tables. Those leave the npm description, the
docs homes, the package map on the docs site and the family table in every package README, which
all read it. The README, the docs pages and
`compat.ts` still carry every drop-in, and `burgee migrate` still rewrites all four. No
"`<incumbent>` alternative" search ranked in the first 250 for any package, so the dropped names
were not finding anyone.

**Not done here.** burgee, seniority and bellpull are predicted to move up but stay outside the
top 10 even at the shortest description, and oxmutate is downloads-bound. They are the adoption
plan's, which is in the research note and the intent.

**What would prove it wrong.** The reading one week after the release that publishes this. If
either is still outside the top 10, the length model was wrong and the remaining lever is
dependents and downloads.
