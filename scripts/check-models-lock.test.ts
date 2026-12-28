/**
 * `check-models.mjs` runs each Quint model's checks and decides which results are wrong. Quint exits
 * 1 for a violated invariant and also for a module, step or invariant it cannot find, so a run that
 * must fail counts only when it reports a violation. These cases hold that, and that every pinned
 * check names a model that is there.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { checks, problem } from "./check-models.mjs";

const root = path.resolve(import.meta.dirname, "..");
const violated = { ok: false, output: "error: Invariant violated" };
const held = { ok: true, output: "[ok] No violation found" };
const missing = { ok: false, output: "error: [QNT404] Name 'nope' not found" };

describe("what a model check result means", () => {
  it("accepts a design that holds and a rejected design that is violated", () => {
    expect(problem({ expect: "holds" }, held)).toBeUndefined();
    expect(
      problem({ expect: "fails", why: "rejected" }, violated),
    ).toBeUndefined();
  });

  it("reports a design that no longer holds", () => {
    expect(problem({ expect: "holds" }, violated)).toBe("does not hold");
  });

  it("reports a rejected design that now holds", () => {
    expect(problem({ expect: "fails", why: "rejected" }, held)).toBe(
      "now holds: rejected",
    );
  });

  it("reports a rejected design that never ran", () => {
    expect(problem({ expect: "fails", why: "rejected" }, missing)).toBe(
      "did not run, so nothing was checked",
    );
  });
});

describe("which checks run", () => {
  it("type-checks every tracked model and runs its own safety invariant", () => {
    const own = checks(["a.qnt", "b.qnt"]).slice(0, 4);
    expect(own.map(({ args }) => args.slice(0, 2))).toEqual([
      ["typecheck", "a.qnt"],
      ["run", "a.qnt"],
      ["typecheck", "b.qnt"],
      ["run", "b.qnt"],
    ]);
    expect(own.every((check) => check.expect === "holds")).toBe(true);
  });

  it("pins designs that must fail, on models that exist", () => {
    const pinned = checks([]);
    expect(
      pinned.filter((check) => check.expect === "fails").length,
    ).toBeGreaterThan(0);
    expect(
      pinned
        .map(({ args }) => args[1])
        .filter((file) => !existsSync(path.join(root, file))),
    ).toEqual([]);
  });
});
