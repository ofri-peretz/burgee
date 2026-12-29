# burgee for Python

Command lines for people and agents: help, JSON answers, a schema, and errors that say what to type.
It needs Python 3.11 or later and nothing else.

A program is a description of its commands and one function for each:

```python
import sys

from burgee import run

PROGRAM = {
    "name": "greet",
    "version": "1.0.0",
    "description": "Says hello.",
    "commands": [
        {
            "name": "hello",
            "description": "Greet someone",
            "effects": "read_only",
            "options": {
                "name": {"type": "string", "required": True, "env": "GREET_NAME", "description": "Who to greet"},
            },
        },
    ],
}


def hello(context):
    return {"greeting": f"Hello, {context.options['name']}"}


sys.exit(run(PROGRAM, {"hello": hello}))
```

Every program then has these:

| You type | You get |
| --- | --- |
| `greet.py --help` | the commands and options |
| `greet.py hello --name Ada --json` | the answer as JSON |
| `greet.py --schema` | the whole program as JSON |
| `greet.py hello --explain name` | where the value of `name` came from |
| `greet.py --mcp` | the commands as tools for an agent |

`effects` says what a command does: `read_only`, `idempotent`, `non_idempotent` or `withheld`. An
`idempotent` command returns `changed`, true or false. A `withheld` command is not offered to agents.

The answers are the ones the JavaScript burgee gives: both are graded by the same cases in `contract/`.
Shell completion, configuration files and `--print-config` are only in the JavaScript one.
