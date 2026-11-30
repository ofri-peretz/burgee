# Intent — every npm release is installed and smoke-tested from the registry, and a failure opens an intent

> Opened 2026-11-29 from the software-factory gap comparison (interlace
> `docs/intents/software-factory/intent.md`). Ranked fifth of five gaps.

**Status:** draft · **Opened:** `2026-11-29` · **Owner:** `@ofri-peretz`

---

## What is wanted

After each package publishes, a scheduled run installs the published version from npm into a
clean project (no workspace links, no repo `node_modules`), runs a smoke test that imports every
public subpath and runs the package's documented quick-start, and opens a `draft` intent when
anything fails. The Deploy stage ends at "a user can install it", not at "release.yml was green".

Ships as a package (a smoke runner), so every family repo checks its releases the same way.

## Why now

`release.yml` proves the tarball was built and uploaded. It does not prove the tarball works for
a user: a missing `files` entry, a broken `exports` map or a dependency that only resolves
inside the workspace all publish green. The repo's own index records a blocker that stayed
"open" for a day after it was fixed because nobody ran `npm view`; the reverse, a release
believed good and not, has no check at all.

## Affected users and systems

- Every package this repo publishes (`burgee`, `roundel`, `flagstaff`, `caique`, and the rest).
- A new scheduled workflow; `upstream-watch` is the model for the schedule and the intent write.
- The factory scorecard reads escaped defects from the intents this opens.

## Constraints

- `chore(release)` and publishing stay human; this runs **after** publish and never publishes,
  unpublishes or deprecates.
- Zero external dependencies; runs on GitHub's scheduled runners (rules 1, 2).
- Opens at most one intent per package version, so a flaky registry does not flood the index.

## Success criteria

- Run against a version with a deliberately broken `exports` entry (a local registry or a
  packed tarball), the smoke test exits non-zero and writes one `draft` intent naming the version.
- Every release in a 28-day window has a smoke result within 24 hours of publish.

## Open questions

- Does the smoke run trigger on the `release` event, on a schedule polling `npm view`, or both?
- What does a smoke test cover per package beyond importing each subpath: the README quick-start
  only, or a scenario from `holdout-scenarios`?
