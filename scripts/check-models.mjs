#!/usr/bin/env node
// Every Quint check of the `models` workflow, one per core: each tracked `.qnt` holds `safety`, and
// the checks in EXPECTED still go the way their spec says.
// Run: npx -y -p @informalsystems/quint@0.33.0 node scripts/check-models.mjs
import { execFile, execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";

const REJECTED =
  "the model no longer tells the shipped design from the one it rejects";
const VACUOUS = "the witness is never reached, so safety holds vacuously";
const OPEN =
  "the open question is answered: write it in the spec.md beside the model and drop this check";

/**
 * Per model: `fails` lists what must still be violated (why it matters if it is not), `holds` what
 * must hold beside the model's own `safety`. A check is `[invariant, ...step or main]`.
 */
export const EXPECTED = [
  // spec.md R-Q1: adjacent FULL verdicts do not chain, so `diff --since` compares endpoints.
  { model: "contractdiff/compat", fails: [["fullChains", "", REJECTED]] },
  // spec.md R-Q3: some $ref walk still finishes.
  {
    model: "contractdiff/adapter",
    fails: [["everyGraphFinishes", "", VACUOUS]],
  },
  {
    model: "migrate-preflight/preflight",
    fails: [["writesHappen", "", VACUOUS]],
  },
  // Computed specifiers: some run still moves a file whose computed specifier passed.
  {
    model: "migrate-dynamic-specifiers/dynamic",
    fails: [
      ...rejected("step", "NoGuard", "Wide", "ImportsOnly", "Eager"),
      ["passedNeverMoves", "", VACUOUS],
    ],
  },
  {
    model: "migrate-older-majors/majors",
    fails: [
      ...rejected("step", "Unchecked", "OffByOne", "Latest", "Eager", "NoDeep"),
      ["neverMoves", "", VACUOUS],
    ],
  },
  // Some source is outranked and some plugin wins.
  {
    model: "seniority/precedence",
    fails: [
      ...rejected(
        "step",
        "LastWriter",
        "StaleProvenance",
        "Unbounded",
        "PluginTie",
        "OldestFirst",
      ),
      ["neverOutranked", "", VACUOUS],
      ["pluginNeverWins", "", VACUOUS],
    ],
  },
  // Enter straight after a key answers from the list drawn for the term before it, as
  // @inquirer/search does: an open question.
  {
    model: "inquirer-prompts-drop-in/search",
    fails: [
      ...rejected("step", "NoAbort", "EnterLoading"),
      ["someAnswer", "", VACUOUS],
      ["answersFromTermOnScreen", "", OPEN],
    ],
  },
  // spec.md R4: some run still calls an async hook.
  {
    model: "closeout-at-incumbent-weight/lean",
    fails: [
      ...rejected("step", "NoGuard", "AsyncOnSync", "NoTimer", "ClearFirst"),
      ["asyncNeverRuns", "", VACUOUS],
    ],
  },
  // spec.md R1-R3: some line still puts a failed value in `raw`.
  {
    model: "completion-context/context",
    fails: [
      ...rejected(
        "step",
        "CountValues",
        "FoldTrailing",
        "FirstWins",
        "KeepStale",
        "FlagsAfterEnd",
      ),
      ["rawNeverHolds", "", VACUOUS],
    ],
  },
  // D-20261101-idle-stall-is-timeout: re-running idle stops fails. A deadlock the worker calls
  // itself (quiescence.ts) is safe only while a quiet wait is one that never settles.
  {
    model: "oxmutate/stall",
    holds: [["safety", "main=stall"]],
    fails: [
      ...rejected("main", "stallBefore", "stallUnsound"),
      ["neverFlips", "", VACUOUS],
      ["noDeadlock", "", VACUOUS],
    ],
  },
  // `static.group`: without the audit a pair that hides each other is still reported Survived,
  // which is why the option is off by default.
  {
    model: "oxmutate-fastest/group",
    steps: 10,
    holds: [
      ["safety", "main=auditAll"],
      ["noFalseKill", "main=auditNone"],
    ],
    fails: [
      ...rejected("main", "auditNone"),
      ["neverHides", "main=auditNone", VACUOUS],
    ],
  },
  // Verdicts are held until their group's canary reports.
  {
    model: "oxmutate/staticwarm",
    holds: [
      ["safety", "main=grouped"],
      ["safety", "main=groupedVisible"],
    ],
    fails: rejected("main", "groupedNoHold"),
  },
  // Confirming in a live worker is safe; running every body, or dropping the guards, is not. Warm
  // and whole-file verdicts still differ (neverCross).
  {
    model: "oxmutate/confirm",
    steps: 10,
    holds: [
      ["safety", "main=confirm"],
      ["safety", "main=confirmAll"],
      ["safety", "main=confirmLive"],
    ],
    fails: [
      ...rejected(
        "main",
        "confirmSkipSingle",
        "confirmLiveAllBodies",
        "confirmLiveUnguarded",
      ),
      ["neverCross", "main=confirm", VACUOUS],
    ],
  },
  // Recovery needs both guards and the reset; a recovery and a restart are both still reachable.
  {
    model: "oxmutate/recover",
    holds: [["safety", "main=recover"]],
    fails: [
      ...rejected("main", "noGuard", "noProve", "doNothing"),
      ["neverRecovers", "main=recover", VACUOUS],
      ["neverRestarts", "main=recover", VACUOUS],
    ],
  },
  // Re-running the same closure (1.2.2) fails, and pollution still restarts.
  {
    model: "oxmutate/rerun",
    fails: [
      ...rejected("main", "v122"),
      ["neverRestarts", "main=rerun", VACUOUS],
    ],
  },
  // closeout's late add() is silently dropped today: an open question.
  { model: "closeout/registry", fails: [["lateAddRuns", "", OPEN]] },
];

/** `safety` must fail under each of these designs. */
function rejected(kind, ...names) {
  return names.map((name) => [
    "safety",
    kind === "step" ? `step=step${name}` : `main=${name}`,
    REJECTED,
  ]);
}

/** Every Quint run to make: the tracked models' own `safety` first, then EXPECTED. */
export function checks(models) {
  const own = models.flatMap((model) => [
    { args: ["typecheck", model], expect: "holds" },
    { args: run(model, "safety", ""), expect: "holds" },
  ]);
  const pinned = EXPECTED.flatMap(({ model, steps, holds = [], fails }) => {
    const file = `.sdlc/intents/${model}.qnt`;
    return [
      ...holds.map(([invariant, design]) => ({
        args: run(file, invariant, design, steps),
        expect: "holds",
      })),
      ...fails.map(([invariant, design, why]) => ({
        args: run(file, invariant, design, steps),
        expect: "fails",
        why,
      })),
    ];
  });
  return [...own, ...pinned];
}

function run(model, invariant, design, steps = 30) {
  const chosen = design === "" ? [] : [`--${design}`];
  return [
    "run",
    model,
    ...chosen,
    `--invariant=${invariant}`,
    `--max-steps=${steps}`,
    "--max-samples=20000",
  ];
}

/**
 * Why a run is wrong, or undefined. A run that must fail has to report a violation: Quint also exits
 * 1 for a module, step or invariant it cannot find, and that proves nothing.
 */
export function problem({ expect, why }, { ok, output }) {
  if (expect === "holds") return ok ? undefined : "does not hold";
  if (ok) return `now holds: ${why}`;
  return output.includes("Invariant violated")
    ? undefined
    : "did not run, so nothing was checked";
}

function quint(args) {
  return new Promise((resolve) => {
    execFile(
      "quint",
      args,
      { maxBuffer: Infinity },
      (error, stdout, stderr) => {
        resolve({ ok: error === null, output: `${stdout}${stderr}` });
      },
    );
  });
}

async function main() {
  const models = execFileSync("git", ["ls-files", "*.qnt"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  if (models.length === 0) throw new Error("no .qnt files tracked");
  // The first run downloads the evaluator when the cache is cold, so it goes alone: parallel ones
  // would unpack it over each other.
  await quint(["run", models[0], "--max-steps=1", "--max-samples=1"]);

  const all = checks(models);
  const queue = all.values();
  let failed = 0;
  const worker = async () => {
    const { value: check, done } = queue.next();
    if (done) return;
    const result = await quint(check.args);
    const wrong = problem(check, result);
    if (wrong !== undefined) {
      failed += 1;
      console.log(
        `::group::quint ${check.args.join(" ")}\n${result.output}\n::endgroup::`,
      );
      console.log(
        `::error file=${check.args[1]}::quint ${check.args.join(" ")}: ${wrong}`,
      );
    }
    await worker();
  };
  await Promise.all(Array.from({ length: availableParallelism() }, worker));
  console.log(
    `${all.length - failed} of ${all.length} checks over ${models.length} models went as expected`,
  );
  if (failed > 0) process.exitCode = 1;
}

if (
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();
