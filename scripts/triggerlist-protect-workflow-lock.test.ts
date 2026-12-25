/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: every pull request runs `triggerlist protect` in CI, in observe mode (triggerlist intent,
 * "a protected-checks job"; spec R6).
 *
 * Before 2026-11-26 protect ran only as a pre-push step, which a push from a clone without hooks
 * never runs, and which leaves no record the enforce decision can be read from. Held:
 *
 *   1. `quality-full.yml`'s `build` job runs it on every PR push (no `paths` filter: a gate and its
 *      code can sit anywhere in the tree), after the build and with full history;
 *   2. it runs triggerlist built from this checkout. The shared action passes the PR's base SHA, so
 *      the gate list is the base branch's, never one the PR edited;
 *   3. it runs in observe mode: no `--enforce` until a decision file moves it (the intent's
 *      constraint). The shared action leaves the `::warning` the decision can count;
 *   4. the check's old name still reports, and fails when the job that runs it did not finish.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { load as loadYaml } from "js-yaml";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

interface Step {
  readonly name?: string;
  readonly run?: string;
  readonly uses?: string;
  readonly if?: string;
  readonly with?: Record<string, string>;
}
interface Workflow {
  readonly on: { readonly pull_request?: { readonly types?: readonly string[]; readonly paths?: unknown } };
  readonly jobs: Record<string, { readonly name?: string; readonly if?: string; readonly needs?: readonly string[]; readonly steps: readonly Step[] }>;
}

const { on, jobs } = loadYaml(readFileSync(join(ROOT, ".github/workflows/quality-full.yml"), "utf8")) as Workflow;
const steps = jobs["build"]?.steps ?? [];
const at = steps.findIndex((step) => step.uses?.includes("/triggerlist-protect@") === true);

describe("triggerlist protect runs on every pull request", () => {
  it("runs on every PR push, with no paths filter", () => {
    expect(on.pull_request?.types).toEqual(expect.arrayContaining(["opened", "synchronize", "reopened", "ready_for_review"]));
    expect(on.pull_request?.paths).toBeUndefined();
    expect(at, "no step of the build job runs triggerlist protect").toBeGreaterThan(-1);
    expect(steps[at]?.if).toBe("${{ !cancelled() }}");
  });

  it("runs the triggerlist this checkout built, with the history protect diffs", () => {
    expect(steps[at]?.with?.["command"]).toBe("node packages/triggerlist/dist/bin.js");
    expect(steps.findIndex((step) => step.run?.startsWith("npx turbo run build ") === true)).toBeLessThan(at);
    expect(steps.find((step) => step.uses?.startsWith("actions/checkout@") === true)?.with?.["fetch-depth"]).toBe("${{ github.event_name == 'pull_request' && 0 || 1 }}");
  });

  it("runs the shared action at a pinned commit, in observe mode", () => {
    expect(steps[at]?.uses).toMatch(/^ofri-peretz\/ts-monorepo-ci\/triggerlist-protect@[0-9a-f]{40}$/u);
    expect(JSON.stringify(steps[at])).not.toContain("--enforce");
  });

  it("keeps the old check name, which fails when the build job fails or is cancelled", () => {
    const old = Object.values(jobs).filter((job) => job.name === "triggerlist protect");
    expect(old).toHaveLength(1);
    expect(old[0]?.needs).toEqual(["build"]);
    expect(old[0]?.if).toBe(`\${{ always() && contains(fromJSON('["failure","cancelled"]'), needs.build.result) }}`);
    expect(old[0]?.steps.map((step) => step.run)).toEqual(["exit 1"]);
  });
});
