---
'provedone': minor
---

`provedone intent check --profile frontmatter` reads intents written as flat `<slug>.intent.md` files: a `<slug>.plan.md` beside each one, `status:` (open, shipped, closed or withdrawn) in YAML frontmatter, `# Intent: <title>`, and `## Not doing` for the non-goals. A shipped intent counts `## Outcome` as evidence. The default, `--profile sdlc`, keeps today's folder format unchanged, and an unknown profile is refused with the profiles' names. `checkIntent`, `statusOf` and `unevidenced` take the profile, and `PROFILES`, `SDLC` and `FRONTMATTER` are exported.
