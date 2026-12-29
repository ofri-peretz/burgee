"""Grades this package by ../contract: the answers the JavaScript burgee gives, one test per case."""

import io
import json
import threading
import unittest
from pathlib import Path

from burgee import Hook, Plugin, run

CONTRACT = Path(__file__).parents[2] / "contract"
DEFINITION = json.loads((CONTRACT / "program.json").read_text("utf-8"))
CASES = [json.loads(line) for line in (CONTRACT / "cases.jsonl").read_text("utf-8").splitlines()]


def handler(command, hangs):
    if hangs:
        return lambda context: threading.Event().wait()
    changed = {"changed": True} if command["effects"] == "idempotent" else {}
    return lambda context: {"options": context.options, "args": context.args, **changed}


def plugin(given, fired):
    def hook(stage, rule):
        def handle(context):
            fired.append({"plugin": given["name"], "stage": stage, **context})
            if "throws" in rule:
                raise RuntimeError(rule["throws"])
            return rule.get("returns")

        return Hook(handle, rule.get("filter", ""))

    return Plugin(given["name"], {stage: hook(stage, rule) for stage, rule in given["hooks"].items()}, given.get("enforce"))


def play(case):
    fired = []
    out, err = io.StringIO(), io.StringIO()
    code = run(
        DEFINITION,
        {command["name"]: handler(command, case.get("hangs")) for command in DEFINITION["commands"]},
        case["argv"],
        env=case.get("env", {}),
        stdin=io.StringIO(case.get("stdin", "")),
        stdout=out,
        stderr=err,
        width=80,
        plugins=[plugin(given, fired) for given in case.get("plugins", [])],
    )
    return {"code": code, "stdout": out.getvalue(), "stderr": err.getvalue(), **({"fired": fired} if "plugins" in case else {})}


def comparable(answer):
    """JSON is compared as JSON; every other text byte for byte."""

    def read(text):
        try:
            return [json.loads(line) for line in text.splitlines()]
        except ValueError:
            return text

    fired = {"fired": answer["fired"]} if "fired" in answer else {}
    return {"code": answer["code"], "stdout": read(answer["stdout"]), "stderr": read(answer["stderr"]), **fired}


class Contract(unittest.TestCase):
    maxDiff = None

    def test_there_are_cases_and_doing_nothing_fails_every_one(self):
        self.assertGreater(len(CASES), 30)
        nothing = {"code": 0, "stdout": "", "stderr": ""}
        self.assertEqual([case["argv"] for case in CASES if comparable(case) == nothing], [])


def _test(case):
    return lambda self: self.assertEqual(comparable(play(case)), comparable(case))


for number, case in enumerate(CASES, 1):
    setattr(Contract, f"test_{number:02}_{' '.join(case['argv']) or 'no words'}", _test(case))
