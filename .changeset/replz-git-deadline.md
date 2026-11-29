---
'replz': patch
---

`replz compare` and `replz run` give a case's git worktree calls ten minutes instead of bellpull's 30 s default. Removing a worktree deletes the case's whole install, which took longer than 30 s on a CI runner (eslint#1864): the kill left stderr empty and the error said to fetch a missing commit. A git call that runs out of time now says so and how to look.
