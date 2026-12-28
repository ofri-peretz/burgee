/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock — the artifact ratchet weighs both numbers a consumer pays.
 *
 * `artifact-size-baseline.json` has recorded `size` and `unpackedSize` side by side
 * since the file existed, and for just as long only `size` was ever compared. That is
 * wrong in both directions, and burgee@0.4.0 hit both on the same release:
 *
 *   - The tarball fired at +12.1% while the unpacked tree grew 5.9%, because `dist/`
 *     moved from flat to nested (`dist/commander-command.js` ->
 *     `dist/commander/command.js`) and gzip pays for every new path. A ratchet that
 *     moves on a rename is measuring layout, not weight.
 *   - Going the other way, an unpacked regression rode in free for as long as it
 *     compressed well — `unpackedSize` is what lands on disk and what Node reads at
 *     require time, and nothing was watching it.
 *
 * The `unpacked` case below is the one that fails on the old single-dimension check.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";


import { describe, expect, it } from "vitest";

import {
  dryPack,
  measuredPack,
  nativeCores,
  sizeVerdict,
  type Baseline,
  type PackEntry,
  type Pkg,
} from "./check-published-artifacts";
import { discard } from "./scratch-dir.js";

const pkg: Pkg = { name: "demo" };

const pack = (size: number, unpackedSize: number): PackEntry => ({
  name: "demo",
  size,
  unpackedSize,
  files: [],
});

/** 10% is the allowance, so 1000 -> 1101 is over and 1000 -> 1100 is not. */
const base = (): Baseline => ({ demo: { size: 1000, unpackedSize: 5000 } });

describe("artifact size ratchet", () => {
  it("catches a gzipped-tarball regression", () => {
    expect(sizeVerdict(pkg, pack(1200, 5000), base(), false)).toEqual([
      expect.stringContaining("gzipped tarball grew 20.0%"),
    ]);
  });

  it("catches an unpacked regression the tarball hides", () => {
    /*
     * The tarball is flat — well-compressed additions, or a layout that packs the
     * same — while what lands on disk grew 20%. The single-dimension check read
     * this as no change at all.
     */
    expect(sizeVerdict(pkg, pack(1000, 6000), base(), false)).toEqual([
      expect.stringContaining("unpacked grew 20.0%"),
    ]);
  });

  it("names both when both regress", () => {
    expect(sizeVerdict(pkg, pack(1200, 6000), base(), false)).toHaveLength(2);
  });

  it("allows growth inside the 10% allowance", () => {
    expect(sizeVerdict(pkg, pack(1100, 5500), base(), false)).toEqual([]);
  });

  it("does not fail a shrink in either dimension", () => {
    expect(sizeVerdict(pkg, pack(900, 4000), base(), false)).toEqual([]);
  });

  it("records a package that has no baseline yet", () => {
    const baseline: Baseline = {};
    expect(sizeVerdict(pkg, pack(1000, 5000), baseline, false)).toEqual([]);
    expect(baseline["demo"]).toEqual({ size: 1000, unpackedSize: 5000 });
  });

  it("rewrites both numbers under --update-baseline", () => {
    const baseline = base();
    expect(sizeVerdict(pkg, pack(9999, 8888), baseline, true)).toEqual([]);
    expect(baseline["demo"]).toEqual({ size: 9999, unpackedSize: 8888 });
  });
});

describe("the gate runs where a PR cannot merge past it", () => {
  // The lint job is not a required check; the build job feeds the required Quality (Full) Gate.
  it("runs check:artifacts in quality-full.yml's build job", () => {
    const workflow = readFileSync(join(import.meta.dirname, "..", ".github", "workflows", "quality-full.yml"), "utf8");
    const build = workflow.slice(workflow.indexOf("\n  build:"), workflow.indexOf("\n  coverage:"));
    expect(build).toContain("npm run check:artifacts");
  });

  // A typecheck job of its own built all 18 docs sites a second time.
  it("typechecks every workspace in the same run as its build", () => {
    const workflow = readFileSync(join(import.meta.dirname, "..", ".github", "workflows", "quality-full.yml"), "utf8");
    const build = workflow.slice(workflow.indexOf("\n  build:"), workflow.indexOf("\n  coverage:"));
    expect(build).toContain("npx turbo run build typecheck ${elsewhere//=/=!} --concurrency=4");
    expect(workflow).toContain("npx turbo run build typecheck $sites --concurrency=4");
    expect(workflow).not.toContain("\n  typecheck:");
  });
});

/**
 * oxmutate 0.1 bundles six prebuilt cores (~1.6 MB each) that exist only on the release runner,
 * after this gate ran. A laptop that ran `build:native` holds one, so the same commit measured
 * 1.6 MB heavier there than in CI; the ratchet measures the tarball without them.
 */
describe("the ratchet measures a tarball without its native cores", () => {
  it("finds the cores in a pack list, and nothing else", () => {
    const listed: PackEntry = { name: "oxmutate", size: 0, unpackedSize: 0, files: [{ path: "dist/index.js" }, { path: "binding/oxmutate.darwin-arm64.node" }, { path: "package.json" }] };
    expect(nativeCores(listed)).toEqual(["binding/oxmutate.darwin-arm64.node"]);
    expect(nativeCores({ ...listed, files: [{ path: "dist/index.js" }] })).toEqual([]);
  });

  it("re-measures a pack that lists a core from its other files, and leaves one without alone", () => {
    const dir = mkdtempSync(join(tmpdir(), "artifact-cores-"));
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "demo-cores", version: "1.0.0", files: ["dist", "binding/oxmutate.*.node"] }));
      mkdirSync(join(dir, "dist"));
      writeFileSync(join(dir, "dist", "index.js"), "export const x = 1;\n");
      const without = dryPack(dir) as PackEntry;
      expect(measuredPack(dir, without)).toBe(without);
      mkdirSync(join(dir, "binding"));
      // Incompressible, like a real core, so it would move the gzipped figure too.
      writeFileSync(join(dir, "binding", "oxmutate.darwin-arm64.node"), Buffer.from(Array.from({ length: 200_000 }, (_, i) => (i * 2_654_435_761) >>> 24)));
      const withCore = dryPack(dir) as PackEntry;
      expect(nativeCores(withCore)).toEqual(["binding/oxmutate.darwin-arm64.node"]);
      expect(withCore.unpackedSize).toBeGreaterThan(without.unpackedSize + 199_000);
      const measured = measuredPack(dir, withCore);
      expect(measured.unpackedSize).toBe(without.unpackedSize);
      expect(measured.size).toBe(without.size);
    } finally {
      discard(dir);
    }
  });
});
