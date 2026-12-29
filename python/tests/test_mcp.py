"""What the shared cases cannot show: a client that waits for each answer, a command that prints, and an older encoding."""

import json
import os
import subprocess
import sys
import unittest

SERVER = """
from burgee import run
command = {"name": "hello", "description": "Say hello.", "effects": "read_only", "arguments": [], "options": {}}
def hello(context):
    print("from the command")
    return {"said": "hello"}
run({"name": "demo", "version": "1.0.0", "description": "A demo.", "commands": [command]}, {"hello": hello}, ["--mcp"])
"""


class Mcp(unittest.TestCase):
    def test_answers_while_the_input_is_open_and_keeps_prints_out(self):
        with subprocess.Popen(
            [sys.executable, "-c", SERVER], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
        ) as server:
            for number in (1, 2):
                request = {"jsonrpc": "2.0", "id": number, "method": "tools/call", "params": {"name": "hello"}}
                server.stdin.write(json.dumps(request) + "\n")
                server.stdin.flush()
                reply = json.loads(server.stdout.readline())
                self.assertEqual((reply["id"], reply["result"]["structuredContent"]), (number, {"said": "hello"}))
            rest, errors = server.communicate(timeout=60)
        self.assertEqual((rest, errors.count("from the command")), ("", 2))


ECHO = """
import sys
from burgee import run
text = {"name": "text", "description": "Any text.", "required": True}
command = {"name": "echo", "description": "Say \u2192 back.", "effects": "read_only", "arguments": [text], "options": {}}
program = {"name": "demo", "version": "1.0.0", "description": "A demo.", "commands": [command]}
sys.exit(run(program, {"echo": lambda context: {"said": context.args["text"], "length": len(context.args["text"])}}))
"""


class Encoding(unittest.TestCase):
    """Python before 3.15 on Windows opens a piped stream as cp1252, which has no arrow."""

    def answer(self, *words, sent=""):
        env = {**os.environ, "PYTHONUTF8": "0", "PYTHONIOENCODING": "cp1252"}
        done = subprocess.run([sys.executable, "-c", ECHO, *words], input=sent.encode(), capture_output=True, env=env, timeout=60)
        self.assertEqual((done.returncode, done.stderr.decode()), (0, ""))
        return done.stdout.decode()

    def test_help_and_schema_print_any_character(self):
        self.assertIn("Say \u2192 back.", self.answer("--help"))
        self.assertIn("echo", self.answer("--schema"))

    def test_mcp_reads_and_writes_utf8(self):
        call = {"name": "echo", "arguments": {"text": "a \u2192 b"}}
        request = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": call}
        reply = json.loads(self.answer("--mcp", sent=json.dumps(request, ensure_ascii=False) + "\n"))
        self.assertEqual(reply["result"]["structuredContent"], {"said": "a \u2192 b", "length": 5})


if __name__ == "__main__":
    unittest.main()
