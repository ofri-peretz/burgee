---
"oxmutate": patch
---

The frozen oracle found no changed test files when git spells the repository root differently
from the project path it was given: a Windows short name, or a linked directory such as macOS's
temp folder. A changed test file was then silently treated as unchanged. It now asks git for the
relative way up to the root. It also accepts a CRLF-terminated `git diff` listing, and reports
`changedTests` with `/` on every platform.
