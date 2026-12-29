#!/usr/bin/env bash
# Installs the built wheel in an empty environment and uses it the way the README says. PYTHON picks the version.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
unset FORCE_COLOR GREET_NAME PYTHONPATH
export NO_COLOR=1

uv build --quiet --out-dir "$work/dist" "$here"
uv venv --quiet --python "${PYTHON:-python3}" "$work/env"
python="$work/env/bin/python"
uv pip install --quiet --no-index --python "$python" "$work"/dist/*.whl
cd "$work"

is() { # is <what> <expected exit code> <expected text> <command…>
  local what="$1" code="$2" text="$3" got=0 out
  shift 3
  out="$("$@" 2>&1 </dev/null)" || got=$?
  if [[ "$got" != "$code" || "$out" != *"$text"* ]]; then
    printf 'FAILED %s: exit %s, wanted %s and "%s"\n%s\n' "$what" "$got" "$code" "$text" "$out" >&2
    exit 1
  fi
  echo "ok $what"
}

sed -n '/^```python$/,/^```$/p' "$here/README.md" | sed '1d;$d' > greet.py
is 'imports the installed package' 0 "$work/env" "$python" -c 'import burgee; print(burgee.__file__)'
is 'needs nothing else' 0 'burgee' "$python" -c 'from importlib.metadata import requires; assert not requires("burgee"); print("burgee")'
is '--help' 0 'Greet someone' "$python" greet.py --help
is 'an answer' 0 '"greeting":"Hello, Ada"' "$python" greet.py hello --name Ada --json
is 'a value from the environment' 0 'Hello, Bo' env GREET_NAME=Bo "$python" greet.py hello --json
is 'a missing option' 2 '--name' "$python" greet.py hello
is '--schema' 0 '"hello"' "$python" greet.py --schema
is '--explain' 0 'Ada' "$python" greet.py hello --name Ada --explain name
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' > ask.json
is '--mcp' 0 '"name":"hello"' bash -c '"$0" greet.py --mcp < ask.json' "$python"
is 'every test, on the installed package' 0 'OK' "$python" -B -m unittest discover -s "$here/tests"
