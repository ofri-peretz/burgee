---
"contractdiff": patch
---

`diff` and `props` read a YAML side whose text was mis-encoded the way `run` and `explain` already did: each non-printable character as U+FFFD, the structure untouched. Before, docusign v2.1 and sendgrid were refused with "the stream contains non-printable characters".
