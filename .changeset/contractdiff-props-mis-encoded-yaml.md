---
'contractdiff': patch
---

`diff` and `props` read a contract whose text was mis-encoded (a C0/C1 control inside a description)
the way a run's input already did: each such character as U+FFFD, the structure untouched. The
weekly corpus reading left docusign v2.1 and sendgrid 1.0.0 unread for this alone.
