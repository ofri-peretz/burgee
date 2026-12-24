---
"oxmutate": patch
---

The frozen oracle finds changed test files when git spells the repository's path differently from the project: a Windows
short name, or a linked directory such as macOS's temporary folder. It found none before, and scored the change as if no
test had changed. `changedTests` now lists paths with forward slashes on every platform.
