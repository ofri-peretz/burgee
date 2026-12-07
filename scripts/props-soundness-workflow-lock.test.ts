/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: diff soundness runs on every pull request that touches contractdiff's classifier
 * (.sdlc/intents/contract-properties, the end state: "diff soundness runs on every PR that touches
 * the classifier").
 *
 * Before 2026-12-07 soundness ran only in bench.yml's nightly and weekly props job, so a PR that
 * taught the classifier to call a breaking change compatible merged green and the night found it.
 * Held:
 *
 *   1. `.github/workflows/props-soundness.yml` runs on PR pushes whose diff touches the classifier
 *      (`packages/contractdiff/src/diff-*.ts`), the props engine that judges it, or the lane itself;
 *   2. it runs the built CLI over the planted pairs only (`--sample 0 --pairs N`): soundness needs a
 *      pair, and the documents are the nightly's job;
 *   3. at the criterion's 1,000 values per payload with a fixed seed, so a counterexample replays;
 *   4. a counterexample fails the job (the lane exits 1; no `continue-on-error`, no `|| true`);
 *   5. its check is not a required one (a required check is a branch-protection change, which the
 *      owner decides).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { load as loadYaml } from "js-yaml";
import { describe, expect, it } from "vitest";

import { REQUIRED_CHECKS } from "./required-checks.mjs";

const ROOT = join(import.meta.dirname, "..");
const WORKFLOW = join(ROOT, ".github/workflows/props-soundness.yml");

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
const runs = (): string =>
  Object.values(workflow().jobs)
    .flatMap((job) => job.steps.map((step) => step.run ?? ""))
    .join("\n");

describe("diff soundness runs on every PR that touches the classifier", () => {
  it("exists and runs on PR pushes that touch the classifier, the props engine or the lane", () => {
    expect(existsSync(WORKFLOW), `${WORKFLOW} is missing: soundness would run only at night`).toBe(true);
    const pr = workflow().on.pull_request;
    expect(pr?.types).toEqual(expect.arrayContaining(["opened", "synchronize", "reopened"]));
    expect(pr?.paths).toEqual(
      expect.arrayContaining([
        "packages/contractdiff/src/diff-*.ts",
        "packages/contractdiff/src/props-*.ts",
        "benchmarks/apicontract/props-corpus.ts",
        "benchmarks/apicontract/diff-pairs.ts",
        ".github/workflows/props-soundness.yml",
      ]),
    );
  });

  it("runs the built CLI over the planted pairs only, at 1,000 values and a fixed seed", () => {
    expect(runs()).toMatch(/turbo run build --filter=contractdiff/u);
    expect(runs()).toMatch(/benchmarks\/apicontract\/props-corpus\.ts --sample 0 --pairs \d+/u);
    expect(runs()).toMatch(/--runs 1000 --seed 1\b/u);
  });

  it("fails on a counterexample: nothing swallows the lane's exit code", () => {
    for (const job of Object.values(workflow().jobs)) {
      expect(job["continue-on-error"]).toBeUndefined();
      for (const step of job.steps) expect(step["continue-on-error"]).toBeUndefined();
    }
    expect(runs()).not.toMatch(/\|\|\s*true/u);
  });

  it("is not a required check", () => {
    for (const job of Object.values(workflow().jobs)) expect(REQUIRED_CHECKS).not.toContain(job.name);
  });
});
