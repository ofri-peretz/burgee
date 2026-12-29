"""What the shared cases cannot say about plugins: the JavaScript burgee crashes on the first one today."""

import contextlib
import io
import unittest

from burgee import Plugin, run

DEFINITION = {"name": "demo", "version": "1.0.0", "commands": [{"name": "go", "effects": "read_only"}]}


def fail(context):
    raise RuntimeError("the hook broke")


class Plugins(unittest.TestCase):
    def test_a_failing_error_hook_does_not_hide_the_error(self):
        err, noise = io.StringIO(), io.StringIO()
        with contextlib.redirect_stderr(noise):
            plugins = [Plugin("broken", {"onError": fail})]
            code = run(DEFINITION, {"go": lambda context: 1 / 0}, ["go"], env={}, stderr=err, width=80, plugins=plugins)
        self.assertEqual(code, 1)
        self.assertIn("error: division by zero", err.getvalue())
        self.assertIn("the hook broke", noise.getvalue())

    def test_a_wrong_plugin_is_refused_before_any_command_runs(self):
        for plugin in (Plugin("x", {"foo": fail}), Plugin("x", {}, enforce="soon"), Plugin("x", {}, contract=2)):
            with self.subTest(plugin), self.assertRaisesRegex(ValueError, 'plugin "x"'):
                run(DEFINITION, {"go": fail}, ["go"], plugins=[plugin])
