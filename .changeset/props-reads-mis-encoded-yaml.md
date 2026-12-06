---
'contractdiff': patch
---

`diff` and `props` read a YAML side whose text was mis-encoded the way `gen` already did, each non-printable character as U+FFFD, instead of refusing the whole document. Two corpus documents (docusign, sendgrid) that `props` never ran on now run.
