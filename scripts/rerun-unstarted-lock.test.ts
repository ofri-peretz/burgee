/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — a required job GitHub never gave a runner is re-run, not left blocking its pull request.
 *
 * `Node 24 · macos-latest` got no runner in 4 of 25 pull-request runs (2026-12-21/22): GitHub
 * cancelled it after about 16 minutes, the run ended `failure`, and auto-merge waited until someone
 * noticed. A scheduled run loses jobs the same way (#2191): the night went red with nothing wrong.
 * The step in rerun-unstarted.yml is run here under `bash` with `gh` stubbed, on the job
 * shapes those runs had.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

import { load as loadYaml } from "js-yaml";
import { describe, expect, it } from "vitest";

import { scratchDirs } from "./scratch-dir.js";

const scratchDir = scratchDirs();
const WORKFLOW = join(
  import.meta.dirname,
  "..",
  ".github",
  "workflows",
  "rerun-unstarted.yml",
);

interface Workflow {
  jobs: { rerun: { if: string; steps: { run: string }[] } };
}
const { rerun } = (loadYaml(readFileSync(WORKFLOW, "utf8")) as Workflow).jobs;

const passed = {
  name: "Node 24 · ubuntu-latest",
  conclusion: "success",
  runner_name: "GitHub Actions 1",
  steps: [{}],
};
const starved = {
  name: "Node 24 · macos-latest",
  conclusion: "cancelled",
  runner_name: "",
  steps: [],
};
const stopped = {
  name: "Node 24 · windows-latest",
  conclusion: "cancelled",
  runner_name: "GitHub Actions 2",
  steps: [{}],
};
const failed = {
  name: "Node 24 · windows-latest",
  conclusion: "failure",
  runner_name: "GitHub Actions 2",
  steps: [{}],
};

/** The `gh run` calls the step makes for a run with these jobs. */
function calls(jobs: object[]): string {
  const dir = scratchDir("rerun-unstarted-");
  writeFileSync(
    join(dir, "fixture.json"),
    jobs.map((j) => JSON.stringify(j)).join("\n"),
  );
  writeFileSync(
    join(dir, "gh"),
    '#!/usr/bin/env bash\nif [ "$1" = api ]; then cat fixture.json; else echo "$*" >> calls.txt; fi\n',
  );
  chmodSync(join(dir, "gh"), 0o755);
  const env = {
    ...process.env,
    PATH: `${dir}${delimiter}${process.env["PATH"]}`,
    GH_REPO: "o/r",
    RUN_ID: "7",
    GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
  };
  writeFileSync(join(dir, "step.sh"), String(rerun.steps[0]?.run));
  const r = spawnSync("bash", ["step.sh"], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  expect(r.status, r.stderr).toBe(0);
  return existsSync(join(dir, "calls.txt"))
    ? readFileSync(join(dir, "calls.txt"), "utf8").trim()
    : "";
}

describe.skipIf(process.platform === "win32")("rerun-unstarted.yml", () => {
  it("re-runs a run whose only trouble is a job with no runner", () => {
    expect(calls([passed, starved])).toBe("run rerun 7 --failed");
  });

  it("leaves a run alone when a job failed: that needs a push, which starts a new run", () => {
    expect(calls([starved, failed])).toBe("");
  });

  it("leaves a run alone when the cancelled job had a runner", () => {
    expect(calls([passed, stopped])).toBe("");
  });

  it("re-runs a scheduled run too", () => {
    expect(rerun.if).toContain("github.event.workflow_run.event == 'schedule'");
  });

  it("reads only failed runs, and stops after three attempts", () => {
    expect(rerun.if).toContain(
      "github.event.workflow_run.event == 'pull_request'",
    );
    // A newer push ends the old run `cancelled`, not `failure`.
    expect(rerun.if).toContain(
      "github.event.workflow_run.conclusion == 'failure'",
    );
    expect(rerun.if).toContain("github.event.workflow_run.run_attempt < 3");
  });
});
