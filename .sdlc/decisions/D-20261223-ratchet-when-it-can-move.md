---
id: D-20261223-ratchet-when-it-can-move
subject: "When a pull request runs burgee's own grade: only when it can move the score or the published page; every night regardless"
taken: 'Taken — the owner asked on 2026-12-23 ("why do we need it in CI and not as a scheduler in GHA")'
date: '2026-12-23'
superseded_by: —
---

This amends point 2 of [D-20261223-os-cells-and-controls-nightly](./D-20261223-os-cells-and-controls-nightly.md),
which kept burgee's grade on every pull request.

**The ratchet grades burgee on a pull request that can move a grade, and reports without grading on
one that cannot.** The nightly run grades everything and opens an issue when it falls. The required
name reports on every pull request, and the weight page is still checked on every one.

Paths that cannot move a grade are listed in `compat.yml`; anything else grades, a new package
included. A lock test derives the graded packages, with their dependencies, from `HOSTS`.

## Measured before deciding

- 353 pull request runs since 2026-11-26: a grade or page step failed in 7, on 5 branches. Three
  updated the vendored suites, one changed a graded package, one failed the weight page check.
- Replayed on those 5 branches, this rule still grades the 4 whose grade or compatibility page failed;
  the fifth failed the weight page check, which stays on every pull request.
- Of the last 48 merged pull requests that are not releases, 21 would have skipped the grade.
- `Grade · burgee` took 445 s on its first run as a job of its own.

## Rejected

- Nightly only: a pull request that breaks a drop-in would merge, and could be released, before the
  night finds it.
