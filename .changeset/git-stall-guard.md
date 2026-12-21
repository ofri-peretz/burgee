---
"hookset": minor
---

Stop agents stalling on merge conflicts. `guard-bash` denies bailing out (`--abort`, `rebase --skip`), taking one side for the whole tree (`checkout --ours .`, `-X theirs`, `-s ours`) and tools that wait on a terminal (`mergetool`, `add -p`, `rebase -i`), and says how to resolve instead. `init --claude` sets `GIT_EDITOR=true`, `GIT_SEQUENCE_EDITOR=true`, `GIT_MERGE_AUTOEDIT=no`, `GIT_TERMINAL_PROMPT=0` and `GIT_PAGER=cat` in `.claude/settings.json`, and `check` fails (`claude-git-env`) without them.
