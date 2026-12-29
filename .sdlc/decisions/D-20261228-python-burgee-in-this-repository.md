---
id: D-20261228-python-burgee-in-this-repository
subject: 'Does burgee get a Python version, where does it live, and what keeps it the same as the JavaScript one?'
taken: 'Accepted — the owner, 2026-12-28: "we can build burgee in python, etc.", "I''m accepting anything. should we have all languages in one code base", "I would like to ensure monorepo"'
date: '2026-12-28'
superseded_by: —
---

**Yes: a Python burgee in `python/` of this repository, graded by the shared cases in `contract/`.**

- One implementation per language, each a package with its own version. Python is first, then Go, then Rust.
- A case is one JSON line: the arguments, environment and input, and the exit code and output burgee gives for
  them. `contract/record.mjs` writes the answers from the JavaScript burgee, and `--check` fails when they no
  longer match it.
- No case is skipped. A runner that does nothing fails every case.
- The Python package uses the standard library only and needs Python 3.11 or later.

This changes point 6 of the native plan in `.sdlc/intents/README.md`, "Other ecosystems stay reachable, not
planned". The JavaScript packages stay in JavaScript: no package moves to Rust or Go because of this.

**Rejected:** one Rust engine behind a thin layer per language, and a repository per language. With separate
repositories, a change to a case and to the versions it grades could not land in one pull request.

Publishing the Python package is not part of this decision; it is the owner's.

**Size budgets raised.** Writing the cases found bugs in the JavaScript burgee, and their fixes add bytes:

| Entry | Before | After | Measured |
| ----- | ------ | ----- | -------- |
| `.` | 36,100 | 36,300 | 36,263 |
| `./mcp` | 31,100 | 31,300 | 31,230 |
| `./schema` | 15,700 | 15,900 | 15,819 |
| `./yargs` | 223,800 | 224,000 | 223,947 |
| `./yargs/v17` | 226,800 | 227,050 | 226,989 |
| `./yargs/v17/yargs` | 227,050 | 227,250 | 227,213 |

`burgee/yargs/v17` may now be 112,072 bytes over the package it replaces, up from 111,999.
