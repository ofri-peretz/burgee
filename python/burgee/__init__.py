"""burgee in Python: a program is its schema document plus one function per command.

    run({"name": "demo", "commands": [{"name": "status", "effects": "read_only"}]},
        {"status": lambda context: {"pending": 0}})

What it prints is fixed by ../contract/cases.jsonl, the answers the JavaScript burgee gives.
"""

from __future__ import annotations

import contextlib
import contextvars
import io
import json
import os
import re
import shutil
import sys
import textwrap
import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, TextIO

__all__ = ["ConfigError", "Context", "Hook", "Plugin", "UsageError", "run"]

EFFECTS = ("read_only", "idempotent", "non_idempotent", "withheld")
EXIT = {"OK": 0, "RUNTIME": 1, "USAGE": 2, "CONFIG": 3, "CANCELLED": 4, "AUTH": 5, "TIMEOUT": 6, "SIGINT": 130}
SCHEMA_HINT = (
    "run --schema for every command and option as JSON, in one call; "
    "--explain <option> says where a value came from"
)
EXIT_HELP = [
    ("0", "ok: the command completed"),
    ("1", "runtime: it ran and failed; read the message"),
    ("2", "usage: bad arguments or an unknown command; rewrite the command"),
    ("3", "config: the config or environment did not load; fix it, not the command"),
    ("4", "cancelled: cancelled, or a decision is needed; decide, then run a next command"),
    ("6", "timeout: the --timeout deadline passed; run it again with more time"),
    ("130", "sigint: interrupted; stop"),
]
MCP_VERSIONS = ("2025-06-18", "2025-11-25")
COLORS = ("always", "never", "auto")
GLOBALS: dict[str, dict[str, Any]] = {
    "json": {"type": "boolean", "description": "machine-readable output"},
    "help": {"type": "boolean", "description": "show this help"},
    "schema": {"type": "boolean", "description": "the program as data"},
    "color": {
        "type": "string",
        "description": "always, never or auto (default: auto); NO_COLOR is honoured",
        "enum": list(COLORS),
        "default": "auto",
        "placeholder": "when",
    },
    "no-color": {"type": "boolean", "description": "the same as --color=never"},
    "quiet": {"type": "boolean", "description": "silence progress and hints; data and errors still print", "short": "q"},
    "timeout": {
        "type": "string",
        "description": "end the run after this long, exit 6: 500ms, 5s, 2m",
        "placeholder": "duration",
    },
    "explain": {"type": "string", "description": "where an option's value came from", "placeholder": "option"},
}
SHELLS = "bash, zsh, fish, pwsh or fig"
AGENTS = (
    "For agents: --schema prints every command, option, default and env var as JSON, in one call. "
    "--json prints one envelope on stdout, and --explain <option> says where a value came from."
)


class UsageError(Exception):
    """The command line is wrong: exit 2, with what to type instead."""

    kind, code = "usage", EXIT["USAGE"]

    def __init__(self, message: str, hint: str | None = None, *, fix: str | None = None, usage: bool = False):
        super().__init__(message)
        self.hint, self.fix, self.usage = hint, fix, usage


class ConfigError(UsageError):
    """The configuration or environment is wrong: exit 3."""

    kind, code = "config", EXIT["CONFIG"]


class _TimedOut(UsageError):
    kind, code = "timeout", EXIT["TIMEOUT"]


@dataclass(frozen=True)
class Context:
    """What a command's function receives."""

    options: dict[str, Any]
    args: dict[str, str]
    passthrough: list[str]
    env: Mapping[str, str]
    stdin: TextIO
    timed_out: threading.Event
    """Set when `--timeout` passes: a long command can watch it and stop cleanly."""


Command = dict[str, Any]
Handler = Callable[[Context], Any]


STAGES = ("parse", "preRun", "postRun", "onError", "shutdown")


@dataclass
class Hook:
    """A plugin function that runs only for the commands its pattern matches."""

    handler: Callable[[dict[str, Any]], Any]
    command: str = ""


@dataclass
class Plugin:
    """Functions that run around every command, under burgee's own stage names."""

    name: str
    hooks: Mapping[str, Hook | Callable[[dict[str, Any]], Any]]
    enforce: str | None = None
    contract: int = 1


def _use_utf8(stream: TextIO) -> None:
    """Read and write UTF-8, as burgee does everywhere: a piped stream on Windows is cp1252 before Python 3.15."""
    if isinstance(stream, io.TextIOWrapper):
        with contextlib.suppress(io.UnsupportedOperation):  # the program has already read from it
            stream.reconfigure(encoding="utf-8", errors=stream.errors)


def run(
    definition: Mapping[str, Any],
    handlers: Mapping[str, Handler],
    argv: Sequence[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
    width: int | None = None,
    plugins: Sequence[Plugin] = (),
) -> int:
    """Run one command line and return its exit code: `sys.exit(run(definition, handlers))`."""
    _check(definition, handlers)
    _check_plugins(plugins)
    for given, stream in ((stdin, sys.stdin), (stdout, sys.stdout), (stderr, sys.stderr)):
        if given is None:
            _use_utf8(stream)
    words = list(sys.argv[1:] if argv is None else argv)
    program = _Program(
        definition,
        handlers,
        os.environ if env is None else env,
        stdin or sys.stdin,
        stdout or sys.stdout,
        stderr or sys.stderr,
        width or shutil.get_terminal_size((100, 24)).columns,
        sorted(plugins, key=lambda plugin: {"pre": 0, None: 1, "post": 2}[plugin.enforce]),
    )
    try:
        return _answer(program, words)
    finally:
        program.fire_safely("shutdown")


def _answer(program: _Program, words: list[str]) -> int:
    own = _before_terminator(words)
    try:
        words = program.rewrite(words)
        own = _before_terminator(words)
        return program.dispatch(words)
    except UsageError as error:
        program.fire_safely("onError")
        return program.refuse(error, _wants_json(own))
    except KeyboardInterrupt:
        program.fire_safely("onError")
        return program.fail("interrupted", "interrupted", EXIT["SIGINT"], _wants_json(own))
    except Exception as error:  # a command's own failure: exit 1, never a traceback
        program.fire_safely("onError")
        failure = UsageError(str(error) or type(error).__name__, usage=True)
        failure.kind, failure.code = "runtime", EXIT["RUNTIME"]
        return program.refuse(failure, _wants_json(own), program.command or program.named(words))


def _check(definition: Mapping[str, Any], handlers: Mapping[str, Handler]) -> None:
    """A mistake in the program itself stops here, before any command line is read."""
    names = [command["name"] for command in definition["commands"]]
    for command in definition["commands"]:
        if command.get("effects") not in EFFECTS:
            raise ValueError(f'command "{command["name"]}" must declare effects: one of {", ".join(EFFECTS)}')
        for name in command.get("options", {}):
            if name in GLOBALS:
                raise ValueError(f'command "{command["name"]}" declares --{name}, which every command already has')
    if sorted(names) != sorted(handlers):
        raise ValueError(f"commands {sorted(names)} and functions {sorted(handlers)} differ")


def _check_plugins(plugins: Sequence[Plugin]) -> None:
    for plugin in plugins:
        if plugin.contract != 1:
            raise ValueError(f'plugin "{plugin.name}" declares contract {plugin.contract}; this burgee knows 1')
        if plugin.enforce not in (None, "pre", "post"):
            raise ValueError(f'plugin "{plugin.name}": "{plugin.enforce}" is not an enforce; use pre or post')
        for stage in plugin.hooks:
            if stage not in STAGES:
                raise ValueError(f'plugin "{plugin.name}": "{stage}" is not a hook stage; use one of {", ".join(STAGES)}')


class _RpcError(Exception):
    def __init__(self, code: int, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass
class _Program:
    definition: Mapping[str, Any]
    handlers: Mapping[str, Handler]
    env: Mapping[str, str]
    stdin: TextIO
    stdout: TextIO
    stderr: TextIO
    width: int
    plugins: list[Plugin]
    command: Command | None = None

    @property
    def name(self) -> str:
        return self.definition["name"]

    @property
    def commands(self) -> list[Command]:
        return self.definition["commands"]

    def rewrite(self, words: list[str]) -> list[str]:
        """Every parse hook in turn, each reading what the one before it returned."""
        for plugin in self.plugins:
            line = " ".join(words)
            hook = _hook(plugin, "parse", line)
            got = hook.handler({"command": line, "argv": list(words), "options": {}}) if hook else None
            if got is None:
                continue
            if not isinstance(got, (list, tuple)) or not all(isinstance(word, str) for word in got):
                raise RuntimeError(
                    f'burgee: plugin "{plugin.name}"\'s parse hook returned {_json_type(got)}; return string[] or nothing'
                )
            words = list(got)
        return words

    def fire(self, stage: str, options: dict[str, Any]) -> None:
        name = self.command["name"] if self.command else ""
        for plugin in self.plugins:
            hook = _hook(plugin, stage, name)
            if hook:
                hook.handler({"command": name, "options": options})

    def fire_safely(self, stage: str) -> None:
        """A hook that fails here must not hide the answer the command already has."""
        try:
            self.fire(stage, {})
        except Exception as error:
            print(f"burgee: a plugin's {stage} hook failed: {error}", file=sys.stderr)

    def dispatch(self, words: list[str]) -> int:
        if words[:1] == ["--mcp"]:
            return self.serve()
        typed_first, rest = _leading_globals(words)
        if typed_first and rest:
            known = any(c["name"] == rest[0] for c in self.commands)
            moved = typed_first if known else [word for word in typed_first if _wants_json([word])]
            words = [rest[0], *moved, *rest[1:]]
        elif typed_first and not _wants_json(typed_first):
            _Parser(self, {"name": ""}, ["", *typed_first]).parse()  # a bad value is still refused
            words = []
        if not words:
            self.stderr.write(self.root_help(_Paint(False)))
            return EXIT["USAGE"]
        first = words[0]
        if first == "--version":
            self.stdout.write(f"{self.definition.get('version', '')}\n")
            return EXIT["OK"]
        if first == "--schema":
            self.stdout.write(_compact(self.schema()) + "\n")
            return EXIT["OK"]
        self.command = self.named(words)
        if self.command is None:
            if "--help" in _before_terminator(words) and first.startswith("-"):
                self.stdout.write(self.root_schema() if _wants_json(_before_terminator(words)) else self.root_help(self.paint(words)))
                return EXIT["OK"]
            raise self.unknown_command(words)
        if "--help" in _before_terminator(words):
            if _wants_json(_before_terminator(words)):
                self.stdout.write(_compact({"schemaVersion": 1} | self.command_schema(self.command)) + "\n")
            else:
                self.stdout.write(self.command_help(self.command, self.paint(words)))
            return EXIT["OK"]
        return self.execute(self.command, words)

    def serve(self) -> int:
        """Answer MCP requests, one JSON line each, until the input ends."""
        for line in self.stdin:
            reply = self.reply(line) if line.strip() else None
            if reply is not None:
                self.stdout.write(_compact({"jsonrpc": "2.0", **reply}) + "\n")
                self.stdout.flush()
        return EXIT["OK"]

    def reply(self, line: str) -> dict[str, Any] | None:
        try:
            request = json.loads(line)
        except ValueError:
            return {"id": None, "error": {"code": -32600, "message": "invalid JSON"}}
        if not isinstance(request, dict) or not isinstance(request.get("method"), str):
            known = request.get("id") if isinstance(request, dict) else None
            return {"id": known, "error": {"code": -32600, "message": "missing method"}}
        if "id" not in request:
            return None
        params = request.get("params")
        try:
            return {"id": request["id"], "result": self.result(request["method"], params if isinstance(params, dict) else {})}
        except _RpcError as error:
            return {"id": request["id"], "error": {"code": error.code, "message": str(error)}}

    def result(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        if method == "initialize":
            asked = params.get("protocolVersion")
            return {
                "protocolVersion": asked if asked in MCP_VERSIONS else MCP_VERSIONS[-1],
                "capabilities": {"tools": {}},
                "serverInfo": {"name": self.name, "version": self.definition.get("version", "")},
            }
        if method == "ping":
            return {}
        tools = {c["name"]: c for c in self.commands if c["effects"] != "withheld"}
        if method == "tools/list":
            return {"tools": [self.tool(command) for command in tools.values()]}
        if method != "tools/call":
            raise _RpcError(-32601, f"method not found: {method}")
        name = params.get("name", "")
        if not isinstance(name, str) or name not in tools:
            raise _RpcError(-32602, f'unknown tool "{name}"')
        given = params.get("arguments")
        return self.call(tools[name], given if isinstance(given, dict) else {})

    def tool(self, command: Command) -> dict[str, Any]:
        examples = [
            f"Example: {e['command']}" + (f" — {e['description']}" if e.get("description") else "")
            for e in command.get("examples", [])
        ]
        repeats = command["effects"] != "non_idempotent"
        return {
            "name": command["name"],
            "description": "\n".join([command.get("description", ""), *examples]),
            "inputSchema": self.command_schema(command)["inputSchema"],
            "annotations": {
                "readOnlyHint": command["effects"] == "read_only",
                "idempotentHint": repeats,
                "destructiveHint": not repeats,
            },
        }

    def call(self, command: Command, given: dict[str, Any]) -> dict[str, Any]:
        try:
            words = _tool_words(command, given)
        except ValueError as error:
            return {"content": [{"type": "text", "text": str(error)}], "isError": True}
        out, err = io.StringIO(), io.StringIO()
        # A command's own print() must not land between the protocol's lines.
        with contextlib.redirect_stdout(sys.stderr):
            code = _answer(replace(self, stdin=io.StringIO(), stdout=out, stderr=err, command=None), words)
        text = out.getvalue().strip() or err.getvalue().strip()
        answer = {"content": [{"type": "text", "text": text}], "isError": code != EXIT["OK"]}
        try:
            envelope = json.loads(text)
        except ValueError:
            return answer
        if not isinstance(envelope, dict) or not isinstance(envelope.get("ok"), bool):
            return answer
        return answer | {"structuredContent": envelope["data"] if envelope["ok"] else envelope["error"]}

    def execute(self, command: Command, words: list[str]) -> int:
        fields = _fields(command["name"], words)
        parsed = _Parser(self, command, words).parse()
        if "explain" in parsed.globals:
            self.stdout.write(self.explain(command, parsed, parsed.globals["explain"]))
            return EXIT["OK"]
        options, provenance = self.resolve(command, parsed)
        args = self.arguments(command, words, parsed.positionals)
        context = Context(options, args, parsed.passthrough, self.env, self.stdin, threading.Event())
        self.fire("preRun", options)
        result = _within(parsed.globals.get("timeout"), self.handlers[command["name"]], context)
        self.fire("postRun", options)
        idempotent = command["effects"] == "idempotent"
        if idempotent and not (isinstance(result, Mapping) and isinstance(result.get("changed"), bool)):
            raise RuntimeError(f'"{command["name"]}" is idempotent, so it must return changed: True or False')
        if "json" in parsed.globals:
            meta: dict[str, Any] = {"provenance": provenance}
            if idempotent:
                meta["changed"] = result["changed"]
            data = result if fields is None else _select(result, fields)
            self.stdout.write(_compact({"ok": True, "data": data, "meta": meta}) + "\n")
        elif isinstance(result, Mapping):
            self.stdout.writelines(f"{key}: {_text(value)}\n" for key, value in result.items())
        elif result is not None:
            self.stdout.write(_text(result) + "\n")
        return EXIT["OK"]

    def resolve(self, command: Command, parsed: _Parsed) -> tuple[dict[str, Any], dict[str, Any]]:
        """Flag, then environment, then default; and where each value came from."""
        options: dict[str, Any] = {}
        provenance: dict[str, Any] = {}
        from_env = self.from_env(command)
        for name, spec in command.get("options", {}).items():
            if name in parsed.options:
                value, typed = parsed.options[name]
                source = {"source": "flag", "location": typed}
            elif name in from_env:
                value, source = from_env[name], {"source": "env", "location": spec["env"]}
            elif "default" in spec:
                value, source = spec["default"], {"source": "default"}
            elif spec.get("required"):
                raise UsageError(f"missing required option --{name}", f"pass --{name} <value>", usage=True)
            else:
                continue
            choices = spec.get("choices")
            for one in value if isinstance(value, list) else [value]:
                if choices and one not in choices:
                    raise UsageError(
                        f'--{name} must be one of {", ".join(choices)}, got "{one}"', f"pass --{name} {choices[0]}", usage=True
                    )
            options[name], provenance[name] = value, source
        return options, provenance

    def from_env(self, command: Command) -> dict[str, Any]:
        """Every option the environment sets. A bad value is an error even when a flag wins."""
        return {
            name: _from_env(spec["env"], self.env[spec["env"]], spec)
            for name, spec in command.get("options", {}).items()
            if spec.get("env") and self.env.get(spec["env"]) is not None
        }

    def explain(self, command: Command, parsed: _Parsed, asked: str) -> str:
        """Where one option's value came from, and the places that lost to it."""
        specs = command.get("options", {})
        from_env = self.from_env(command)
        if asked not in specs:
            return f"{asked} is not an option of this command\n"
        value, typed = parsed.options.get(asked, (None, f"--{asked}"))
        candidates = [(f"flag {typed}", value)]
        if specs[asked].get("env"):
            candidates.append((f"env {specs[asked]['env']}", from_env.get(asked)))
        candidates.append(("default", specs[asked].get("default")))
        winner = next((c for c in candidates if c[1] is not None), None)
        head = f"{asked} = {_compact(winner[1])}   from {winner[0]}" if winner else f"{asked} is unset"
        rest = [f"{place} {'(unset)' if v is None else _compact(v)}" for place, v in candidates if (place, v) != winner]
        return f"{head}\n         candidates: {', '.join(rest)}\n"

    def arguments(self, command: Command, words: list[str], found: list[tuple[int, str]]) -> dict[str, str]:
        declared = command.get("arguments", [])
        extra = found[len(declared) :]
        if extra:
            dropped = {at for at, _ in extra}
            listed = ", ".join(f'"{word}"' for _, word in extra)
            raise UsageError(
                f"too many arguments: expected {len(declared)}, got {len(found)} ({listed})",
                fix=self.line([word for at, word in enumerate(words) if at not in dropped]),
            )
        for spec in declared[len(found) :]:
            if spec.get("required", True):
                raise UsageError(f'missing required argument "{spec["name"]}"', usage=True)
        return {spec["name"]: word for spec, (_, word) in zip(declared, found)}

    # Refusals

    def unknown_command(self, words: list[str]) -> UsageError:
        first = words[0]
        message = f'unknown command "{first}"'
        # ponytail: later in the spec. Without this line the answer would be "did you mean completion?".
        if first == "completion":
            return UsageError("completion is not in the Python burgee yet", "")
        near = [] if first.startswith("-") else _similar(first, [c["name"] for c in self.commands] + ["completion"])
        if len(near) == 1:
            return UsageError(message, f"did you mean {near[0]}?", fix=self.line([near[0], *words[1:]]))
        if near:
            return UsageError(message, f"did you mean one of {', '.join(near)}?")
        # A word near no command may be what one takes: `demo v2` is `demo up v2`.
        count = next((at for at, word in enumerate(words) if word.startswith("-")), len(words))
        takers = [] if first.startswith("-") else [c for c in self.commands if c.get("arguments")]
        if len(takers) > 1:
            takers = [c for c in takers if _required(c) <= count <= len(c["arguments"])]
        if len(takers) == 1:
            name = takers[0]["name"]
            return UsageError(message, f"did you mean {name} {first}?", fix=self.line([name, *words]))
        error = UsageError(message, SCHEMA_HINT)
        error.group = True
        return error

    def named(self, words: list[str]) -> Command | None:
        return next((c for c in self.commands if words and c["name"] == words[0]), None)

    def refuse(self, error: UsageError, as_json: bool, command: Command | None = None) -> int:
        command = command or self.command
        usage = self.usage(command) if error.usage and command else None
        if getattr(error, "group", False):
            commands = [{"name": " ".join([c["name"], *_signature(c)]), "description": c.get("description", "")} for c in self.commands]
            usage = {"command": f"{self.name} <command>", "commands": commands}
        body = {"kind": error.kind, "code": error.code, "message": str(error)}
        if as_json:
            extra = {"hint": error.hint, "fix": error.fix, "usage": usage}
            full = {**body, **{key: value for key, value in extra.items() if value}}
            self.stdout.write(_compact({"ok": False, "error": full}) + "\n")
        else:
            lines = [f"error: {error}"]
            if error.hint:
                lines.append(f"hint: {error.hint}")
            if error.fix:
                lines.append(f"fix: {error.fix}")
            if usage:
                lines.append(f"usage: {usage['command']}")
                kind = "commands" if "commands" in usage else "options"
                rows = usage.get(kind, [])
                column = max((len(row["name"]) for row in rows), default=0) + 2
                lines += [f"{kind}:"] if rows else []
                lines += [f"  {row['name']:<{column}}{row['description']}" for row in rows]
            self.stderr.write("\n".join(lines) + "\n")
        self.stderr.write(_compact({"error": body}) + "\n")
        return error.code

    def fail(self, kind: str, message: str, code: int, as_json: bool) -> int:
        body = {"kind": kind, "code": code, "message": message}
        if as_json:
            self.stdout.write(_compact({"ok": False, "error": body}) + "\n")
        else:
            self.stderr.write(f"error: {message}\n")
        self.stderr.write(_compact({"error": body}) + "\n")
        return code

    def usage(self, command: Command) -> dict[str, Any]:
        options = command.get("options", {})
        usage: dict[str, Any] = {"command": self.usage_line(command, bool(options))}
        if options:
            usage["options"] = [{"name": _flag(n, s), "description": _notes(s)} for n, s in options.items()]
        return usage

    def usage_line(self, command: Command, options: bool = True) -> str:
        return " ".join([self.name, command["name"], *(["[options]"] if options else []), *_signature(command)])

    def line(self, words: list[str]) -> str:
        return " ".join(_quote(word) for word in [self.name, *words])

    # Help and schema

    def paint(self, words: list[str]) -> _Paint:
        own = _before_terminator(words)
        when = next((w.split("=", 1)[1] for w in own if w.startswith("--color=")), None)
        if when is None and "--color" in own[:-1]:
            when = own[own.index("--color") + 1]
        if "--no-color" in own:
            when = "never"
        auto = self.stdout.isatty() and not self.env.get("NO_COLOR")
        return _Paint(when == "always" or (when in (None, "auto") and auto))

    def root_help(self, paint: _Paint) -> str:
        rows = [(" ".join([c["name"], *_signature(c)]), c.get("description", "")) for c in self.commands]
        rows.append(("completion <shell>", f"Print a shell completion script: {SHELLS}"))
        parts = [
            f"{paint.heading('Usage:')} {self.name} <command> [options]",
            self.definition.get("description", ""),
            self.section("Global options:", _global_rows(root=True), paint, paint.option),
            self.section("Commands:", rows, paint, paint.option),
            self.section("Exit codes:", EXIT_HELP, paint),
            self.examples(self.commands, paint),
            textwrap.fill(AGENTS, self.width, break_on_hyphens=False, break_long_words=False),
        ]
        return "\n\n".join(part for part in parts if part) + "\n"

    def command_help(self, command: Command, paint: _Paint) -> str:
        options = command.get("options", {})
        arguments = [(_argument(a), a.get("description", "")) for a in command.get("arguments", [])]
        env = [(spec["env"], f"--{name}") for name, spec in options.items() if spec.get("env")]
        parts = [
            f"{paint.heading('Usage:')} {self.usage_line(command)}",
            command.get("description", ""),
            self.section("Arguments:", arguments, paint, paint.name),
            self.section("Options:", [(_flag(n, s), _notes(s, True)) for n, s in options.items()], paint, paint.option),
            self.section("Global options:", _global_rows(root=False), paint, paint.option),
            self.examples([command], paint),
            self.section("Environment:", env, paint, paint.name),
        ]
        return "\n\n".join(part for part in parts if part) + "\n"

    def examples(self, commands: list[Command], paint: _Paint) -> str:
        found = [example for command in commands for example in command.get("examples", [])]
        lines = [f"  $ {e['command']}\n    {e.get('description', '')}".rstrip() for e in found]
        return "\n".join([paint.heading("Examples:"), *lines]) if lines else ""

    def section(self, title: str, rows: list[tuple[str, str]], paint: _Paint, style: Callable[[str], str] = str) -> str:
        if not rows:
            return ""
        lines = [paint.heading(title)]
        for name, text in rows:
            wrapped = textwrap.wrap(text, max(self.width - 24, 20), break_on_hyphens=False, break_long_words=False) or [""]
            gap = " " * max(22 - len(name), 2)
            lines.append(f"  {style(name)}{gap}{wrapped[0]}".rstrip())
            lines += [" " * 24 + more for more in wrapped[1:]]
        return "\n".join(lines)

    def schema(self) -> dict[str, Any]:
        completion = {
            "name": "completion",
            "description": f"Print a shell completion script: {SHELLS}",
            "effects": "read_only",
            "arguments": [{"name": "shell", "description": SHELLS, "required": True}],
            "examples": [{"command": f"{self.name} completion bash"}],
        }
        document: dict[str, Any] = {
            "schemaVersion": 1,
            "clispec": "0.3",
            "name": self.name,
            "exitCodes": EXIT,
            "explain": "--explain <option> on a command says where its value came from: default, env, config or flag",
            "errors": [
                {"kind": "interrupted" if kind == "sigint" else kind, "exit_code": int(code), "retryable": kind == "timeout", "description": text}
                for code, (kind, text) in ((code, line.split(": ", 1)) for code, line in EXIT_HELP[1:])
            ],
            "global_args": [
                {"name": name, **{k: f"-{v}" if k == "short" else v for k, v in spec.items() if k != "placeholder"}}
                for name, spec in GLOBALS.items()
                if name != "explain"
            ],
            "output": {"tty": "text", "piped": "text", "formats": ["text", "json", "agent", "tsv"]},
            "commands": [self.command_schema(c) for c in self.commands]
            + [{**self.command_schema(completion), "output_kind": "opaque", "media_type": "text/plain"}],
        }
        return document | {key: self.definition[key] for key in ("version", "description") if key in self.definition}

    def root_schema(self) -> str:
        """What `--help --json` prints: the program itself, and its command names."""
        return _compact({
            "schemaVersion": 1, "name": "", "arguments": [], "options": {}, "examples": [],
            "inputSchema": {"type": "object", "properties": {}, "required": [], "additionalProperties": False},
            "description": self.definition.get("description", ""),
            "commands": [command["name"] for command in self.definition["commands"]],
        }) + "\n"

    def command_schema(self, command: Command) -> dict[str, Any]:
        arguments, options = command.get("arguments", []), command.get("options", {})
        properties: dict[str, Any] = {a["name"]: {"type": "string", "description": a["description"]} for a in arguments}
        for name, spec in options.items():
            kind = {"type": "array", "items": {"type": spec["type"]}} if spec.get("multiple") else {"type": spec["type"]}
            renamed = {"description": "description", "env": "env", "choices": "enum", "default": "default"}
            properties[name] = kind | {"flag": f"--{name}"} | {new: spec[old] for old, new in renamed.items() if old in spec}
        required = [a["name"] for a in arguments if a.get("required", True)]
        required += [name for name, spec in options.items() if spec.get("required")]
        examples = command.get("examples", [])
        schema = {
            "name": command["name"],
            "arguments": arguments,
            "options": options,
            "examples": examples,
            "inputSchema": {"type": "object", "properties": properties}
            | {"required": required, "additionalProperties": False},
            "description": command.get("description", ""),
            "effects": command["effects"],
        }
        return schema | ({"example": {"args": examples[0]["command"].split()[1:]}} if examples else {})


@dataclass
class _Paint:
    on: bool

    def _wrap(self, start: int, end: int, text: str) -> str:
        return f"\x1b[{start}m{text}\x1b[{end}m" if self.on else text

    def heading(self, text: str) -> str:
        return self._wrap(1, 22, text)

    def name(self, text: str) -> str:
        return self._wrap(2, 22, text)

    def option(self, text: str) -> str:
        return self._wrap(36, 39, text)


@dataclass
class _Parsed:
    options: dict[str, tuple[Any, str]]
    globals: dict[str, Any]
    positionals: list[tuple[int, str]]
    passthrough: list[str]


class _Parser:
    """Reads the words after the command name, by the rules of Node's `parseArgs`."""

    def __init__(self, program: _Program, command: Command, words: list[str]):
        self.program, self.words = program, words
        self.own: dict[str, Any] = command.get("options", {})
        self.known = self.own | {name: spec for name, spec in GLOBALS.items() if name != "schema"}
        self.shorts = {spec["short"]: name for name, spec in self.known.items() if "short" in spec}
        self.parsed = _Parsed({}, {}, [], [])

    def parse(self) -> _Parsed:
        at = 1
        while at < len(self.words):
            word = self.words[at]
            if word == "--":
                self.parsed.passthrough = self.words[at + 1 :]
                break
            if word.startswith("--"):
                at = self.long(at)
            elif word.startswith("-") and len(word) > 1:
                at = self.short(at)
            else:
                self.parsed.positionals.append((at, word))
                at += 1
        return self.parsed

    def long(self, at: int) -> int:
        typed, equals, inline = self.words[at].partition("=")
        name = typed[2:]
        negated = name.startswith("no-") and self.own.get(name[3:], {}).get("type") == "boolean"
        if name not in self.known and not negated:
            raise self.unknown(at, typed)
        if negated or self.known[name]["type"] == "boolean":
            if equals and name != "json":  # `--json=a,b` is a list of fields: see `_fields`
                raise self.misuse(f"{typed} takes no value", 'pass it without "="')
            self.store(name[3:] if negated else name, not negated, typed)
            return at + 1
        return self.value(name, typed, inline if equals else None, at)

    def short(self, at: int) -> int:
        word = self.words[at]
        for index, letter in enumerate(word[1:], 1):
            name = self.shorts.get(letter)
            if name is None:
                raise self.unknown(at, f"-{letter}")
            if self.known[name]["type"] == "string":
                return self.value(name, f"-{letter}", word[index + 1 :] or None, at)
            self.store(name, True, f"-{letter}")
        return at + 1

    def value(self, name: str, typed: str, inline: str | None, at: int) -> int:
        if inline is not None:
            self.store(name, inline, typed)
            return at + 1
        following = self.words[at + 1] if at + 1 < len(self.words) else None
        if name in ("color", "timeout"):  # these take the next word, whatever it is
            self.store(name, following or "", typed)
            return at + 2
        if following is None:
            raise self.misuse(f"--{name} needs a value", f"pass --{name} <value>")
        if following.startswith("-") and len(following) > 1:
            raise self.misuse(f"--{name} needs a value", f"pass --{name}=<value>")
        self.store(name, following, typed)
        return at + 2

    def store(self, name: str, value: Any, typed: str) -> None:
        if name in self.own:
            if self.own[name].get("multiple"):
                value = [*self.parsed.options.get(name, ([], ""))[0], *_split(self.own[name], value)]
            self.parsed.options[name] = (value, typed)
            return
        if name == "color" and value not in COLORS:
            hint = "pass --no-color to turn colour off"
            raise UsageError(f'--color takes always, never or auto, not "{value}"', hint, usage=True)
        if name == "timeout":
            typed_value, value = value, _duration(value)
            if value is None:
                hint = "a bare number is milliseconds; it must be above 0"
                raise UsageError(f'--timeout takes a duration such as 500ms, 5s or 2m, not "{typed_value}"', hint, usage=True)
        self.parsed.globals[name] = value

    def misuse(self, message: str, hint: str) -> UsageError:
        return UsageError(message, self.single_dash() or hint, usage=True)

    def single_dash(self) -> str | None:
        """`-url=x` is several short options to a parser, and one long option to a person."""
        for word in _before_terminator(self.words):
            if match := re.fullmatch(r"-([a-zA-Z][A-Za-z0-9_-]+)(=.*)?", word):
                return f"did you mean --{match[1]}? a single dash introduces one-letter options"
        return None

    def unknown(self, at: int, typed: str) -> UsageError:
        message = f"unknown option {typed}"
        near = _similar(typed, [f"--{name}" for name in [*self.own, "json"]]) if typed.startswith("--") else []
        if not near or self.single_dash():
            return self.misuse(message, "run --help to see the available options")
        fixed = near[0] + self.words[at][len(typed) :]
        hint = f"did you mean {near[0]}?" if len(near) == 1 else f"did you mean one of {', '.join(near)}?"
        return UsageError(message, hint, fix=self.program.line([*self.words[:at], fixed, *self.words[at + 1 :]]))


def _before_terminator(words: list[str]) -> list[str]:
    return words[: words.index("--")] if "--" in words else words


def _wants_json(words: list[str]) -> bool:
    return any(word == "--json" or word.startswith("--json=") for word in words)


def _fields(name: str, words: list[str]) -> list[str] | None:
    """The fields `--json=a,b` asks for, or None for all of them. The last one typed wins."""
    asked = [word[7:] for word in _before_terminator(words) if word.startswith("--json=")]
    if not asked:
        return None
    fields = [field.strip() for field in asked[-1].split(",") if field.strip()]
    if not fields:
        raise UsageError(f'"{name}" declares no fields to list', f'run "{name} --json" to see its whole result', usage=True)
    return fields


def _select(result: Any, fields: list[str]) -> Any:
    """Only `fields` of a result, or of each item of a list. A field nothing has is refused."""
    rows = [row for row in (result if isinstance(result, list) else [result]) if isinstance(row, Mapping)]
    valid = list(dict.fromkeys(key for row in rows for key in row))
    unknown = [field for field in dict.fromkeys(fields) if field not in valid]
    if rows and unknown:
        named = ", ".join(f'"{field}"' for field in unknown)
        raise UsageError(f"unknown field{'s' * (len(unknown) > 1)} {named}", f"valid fields: {', '.join(valid)}", usage=True)

    def pick(row: Any) -> Any:
        return {field: row[field] for field in fields if field in row} if isinstance(row, Mapping) else row

    return [pick(row) for row in result] if isinstance(result, list) else pick(result)


def _tool_words(command: Command, given: dict[str, Any]) -> list[str]:
    """A tool call as the command line it stands for. No value can become an option of its own."""
    words = [command["name"]]
    for name, spec in command.get("options", {}).items():
        value = given.get(name)
        if value is None:
            continue
        if spec["type"] != "boolean":
            words.append(f"--{name}={_typed(value)}")
        elif value is True:
            words.append(f"--{name}")
        elif value is False and (spec.get("default") is True or "env" in spec):
            words.append(f"--no-{name}")
    words.append("--json")
    skipped: dict[str, Any] | None = None
    for argument in command.get("arguments", []):
        name, value = argument["name"], given.get(argument["name"])
        if value is None:
            skipped = skipped or argument
            continue
        if skipped:
            raise ValueError(f'"{skipped["name"]}" has no default and comes before an argument the call gave: pass it too')
        text = _typed(value)
        if text.startswith("-") and text != "-":
            raise ValueError(f'"{name}" must not start with "-"')
        words.append(text)
    return words


def _typed(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return ",".join("" if item is None else _typed(item) for item in value)
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return _compact(value)


def _compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _hook(plugin: Plugin, stage: str, command: str) -> Hook | None:
    hook = plugin.hooks.get(stage)
    if hook is not None and not isinstance(hook, Hook):
        hook = Hook(hook)
    return hook if hook and re.search(hook.command, command) else None


def _json_type(value: Any) -> str:
    return {str: "string", bool: "boolean", int: "number", float: "number"}.get(type(value), "object")


def _text(value: Any) -> str:
    return value if isinstance(value, str) else _compact(value)


def _quote(word: str) -> str:
    return word if re.fullmatch(r"[A-Za-z0-9_@%+=:,./-]+", word) else "'" + word.replace("'", "'\\''") + "'"


def _leading_globals(words: list[str]) -> tuple[list[str], list[str]]:
    """The options every command has, typed before the command, and the words after them."""
    at = 0
    while at < len(words) and re.fullmatch(r"-q|--(quiet|no-color|(json|color|timeout)(=.*)?)", words[at], re.DOTALL):
        at += 2 if words[at] in ("--color", "--timeout") else 1
    return words[:at], words[at:]


def _duration(text: str) -> int | None:
    """Milliseconds, or None when `text` is not a duration."""
    match = re.fullmatch(r"([1-9][0-9]*)(ms|s|m)?", text)
    return int(match[1]) * {"s": 1000, "m": 60_000}.get(match[2], 1) if match else None


def _within(milliseconds: int | None, handler: Handler, context: Context) -> Any:
    """What the handler returns, or a refusal once the deadline passes."""
    if milliseconds is None:
        return handler(context)
    outcome: dict[str, Any] = {}

    def work() -> None:
        try:
            outcome["result"] = handler(context)
        except BaseException as error:  # raised again below, in the caller's thread
            outcome["error"] = error

    # A daemon thread, so a handler that never ends cannot keep the process open.
    thread = threading.Thread(target=contextvars.copy_context().run, args=(work,), daemon=True)
    thread.start()
    thread.join(min(milliseconds / 1000, threading.TIMEOUT_MAX))
    if thread.is_alive():
        context.timed_out.set()
        raise _TimedOut(f"timed out after {milliseconds} ms", "run it again with a larger --timeout")
    if "error" in outcome:
        raise outcome["error"]
    return outcome["result"]


def _from_env(variable: str, text: str, spec: dict[str, Any]) -> Any:
    if spec["type"] == "boolean":
        word = text.strip().lower()
        if word not in ("true", "yes", "1", "false", "no", "0"):
            raise ConfigError(f'{variable}="{text}" is not a boolean', f"use {variable}=true or {variable}=false")
        return word in ("true", "yes", "1")
    return _split(spec, text) if spec.get("multiple") else text


def _split(spec: dict[str, Any], text: str) -> list[str]:
    separator = spec.get("separator", ",")
    return [text] if separator is False else [part.strip() for part in text.split(separator) if part.strip()]


def _required(command: Command) -> int:
    return sum(a.get("required", True) for a in command["arguments"])


def _argument(argument: dict[str, Any]) -> str:
    return f"<{argument['name']}>" if argument.get("required", True) else f"[{argument['name']}]"


def _signature(command: Command) -> list[str]:
    return [_argument(a) for a in command.get("arguments", [])]


def _flag(name: str, spec: dict[str, Any]) -> str:
    short = f"-{spec['short']}, " if "short" in spec else ""
    value = f" <{spec.get('placeholder', 'value')}>" if spec["type"] == "string" else ""
    return f"{short}--{name}{value}"


def _notes(spec: dict[str, Any], repeatable: bool = False) -> str:
    notes = [spec.get("description", "")]
    if spec.get("required"):
        notes.append("(required)")
    if "default" in spec:
        notes.append(f"(default: {_text(spec['default'])})")
    if "choices" in spec:
        notes.append(f"(one of: {', '.join(spec['choices'])})")
    if repeatable and spec.get("multiple"):
        notes.append("(repeatable)")
    if "env" in spec:
        notes.append(f"[env: {spec['env']}]")
    return " ".join(note for note in notes if note)


def _global_rows(root: bool) -> list[tuple[str, str]]:
    return [(_flag(n, s), s["description"]) for n, s in GLOBALS.items() if n != ("explain" if root else "schema")]


def _similar(word: str, candidates: list[str]) -> list[str]:
    """The nearest candidates, by commander's rule: at most 3 edits, and more than 40% alike."""
    bare = word.removeprefix("--")
    best, near = 3, []
    for candidate in candidates:
        other = candidate.removeprefix("--")
        if len(other) <= 1:
            continue
        distance, longest = _edits(bare, other), max(len(bare), len(other))
        if (longest - distance) / longest <= 0.4 or distance > best:
            continue
        near = [*near, candidate] if distance == best else [candidate]
        best = distance
    return sorted(near)


def _edits(a: str, b: str) -> int:
    """Damerau-Levenshtein: a swap of two neighbours is one edit."""
    if abs(len(a) - len(b)) > 3:
        return max(len(a), len(b))
    rows = [list(range(len(b) + 1))]
    for i in range(1, len(a) + 1):
        row = [i]
        for j in range(1, len(b) + 1):
            cost = min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] != b[j - 1]))
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                cost = min(cost, rows[i - 2][j - 2] + 1)
            row.append(cost)
        rows.append(row)
    return rows[-1][-1]
