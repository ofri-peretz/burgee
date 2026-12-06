---
"contractdiff": patch
---

`diff` and `props` read a YAML contract whose text was mis-encoded the way `generate` already did: each non-printable character becomes U+FFFD and the structure is kept. Before, sendgrid's and docusign's published descriptions were refused with "the stream contains non-printable characters".
