---
'contractdiff': patch
---

`props` and `diff` read YAML whose text was mis-encoded the way `run` already does, each non-printable character as U+FFFD, so docusign's and sendgrid's descriptions no longer stop the read.
