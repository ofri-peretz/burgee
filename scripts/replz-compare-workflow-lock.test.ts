/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: every pull request that touches a package runs the same inputs through its base and its
 * head (.sdlc/intents/replz-compare, the differential station).
 *
 * The workflow shipped on 2026-11-26 with nothing holding it: a `|| true`, a dropped path or an
 * emptied inputs folder would leave the check green while it compared nothing. Held:
 *
 *   1. `.github/workflows/replz-compare.yml` runs on PR pushes that touch `packages/**`, the
 *      compare config and inputs, the lockfile, or the workflow itself;
 *   2. it builds replz and runs the built `replz compare` against the PR's base commit, with the
 *      pipe into `tee` keeping the exit code (`set -o pipefail`);
 *   3. a changed output fails the job: no `continue-on-error`, no `|| true`;
 *   4. `.sdlc/replz/compare.yaml` names an inputs folder that holds at least one input, so a run
 *      always compares something;
 *   5. its check is not a required one (a required check is a branch-protection change, which the
 *      owner decides).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { load as loadYaml } from "js-yaml";
import { describe, expect, it } from "vitest";

import { REQUIRED_CHECKS } from "./required-checks.mjs";

const ROOT = join(import.meta.dirname, "..");
const WORKFLOW = join(ROOT, ".github/workflows/replz-compare.yml");
const CONFIG = join(ROOT, ".sdlc/replz/compare.yaml");

interface Step {
  readonly name?: string;
  readonly run?: string;
  readonly "continue-on-error"?: unknown;
}
interface Job {
  readonly name?: string;
  readonly "continue-on-error"?: unknown;
  readonly steps: readonly Step[];
}
interface Workflow {
  readonly on: { readonly pull_request?: { readonly types?: readonly string[]; readonly paths?: readonly string[] } };
  readonly jobs: Record<string, Job>;
}

const workflow = (): Workflow => loadYaml(readFileSync(WORKFLOW, "utf8")) as Workflow;
const compareStep = (): Step | undefined =>
  Object.values(workflow().jobs)
    .flatMap((job) => job.steps)
    .find((step) => /replz\/dist\/bin\.js compare\b/u.test(step.run ?? ""));

describe("replz compare runs on every PR that touches a package", () => {
  it("exists and runs on PR pushes that touch packages, the compare config, the lockfile or the lane", () => {
    expect(existsSync(WORKFLOW), `${WORKFLOW} is missing: no PR is compared against its base`).toBe(true);
    const pr = workflow().on.pull_request;
    expect(pr?.types).toEqual(expect.arrayContaining(["opened", "synchronize", "reopened"]));
    expect(pr?.paths).toEqual(
      expect.arrayContaining([
        "packages/**",
        ".sdlc/replz/**",
        "package-lock.json",
        ".github/workflows/replz-compare.yml",
      ]),
    );
  });

  it("builds replz and runs the built compare against the PR's base commit, keeping its exit code", () => {
    const runs = Object.values(workflow().jobs).flatMap((job) => job.steps.map((step) => step.run ?? ""));
    expect(runs.join("\n")).toMatch(/turbo run build --filter=replz\.\.\./u);
    const step = compareStep();
    expect(step, "no step runs packages/replz/dist/bin.js compare").toBeDefined();
    expect(step?.run).toMatch(/compare --base "\$BASE_SHA"/u);
    expect(step?.run).toMatch(/set -o pipefail/u);
  });

  it("fails on a changed output: nothing swallows the exit code", () => {
    for (const job of Object.values(workflow().jobs)) {
      expect(job["continue-on-error"]).toBeUndefined();
      for (const step of job.steps) {
        expect(step["continue-on-error"]).toBeUndefined();
        expect(step.run ?? "").not.toMatch(/\|\|\s*true/u);
      }
    }
  });

  it("always compares something: the config's inputs folder holds at least one input", () => {
    const config = loadYaml(readFileSync(CONFIG, "utf8")) as { readonly inputs?: string };
    expect(config.inputs, `${CONFIG} names no inputs`).toBeTruthy();
    const inputs = join(ROOT, config.inputs ?? "");
    expect(existsSync(inputs), `${inputs} is missing`).toBe(true);
    expect(readdirSync(inputs).length).toBeGreaterThan(0);
  });

  it("is not a required check", () => {
    for (const job of Object.values(workflow().jobs)) expect(REQUIRED_CHECKS).not.toContain(job.name);
  });
});
