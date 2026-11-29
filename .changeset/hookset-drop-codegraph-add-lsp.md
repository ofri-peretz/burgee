---
'hookset': minor
---

`init --claude` no longer installs the CodeGraph MCP server (+21% cost over plain grep in a measured bench, no Anthropic endorsement), and removes the CodeGraph wiring an earlier init left (hook, vendored file, enabled server, allowed tool, and the `.mcp.json` entry when it is the old pin). It enables Anthropic's `typescript-lsp@claude-plugins-official` plugin instead, never flipping an explicit `false`. `verify-before-stop` no longer judges `.claude/settings.local.json*` or `*.tmp.*` files, which sent turns back over Claude Code's own atomic-write temp files.
