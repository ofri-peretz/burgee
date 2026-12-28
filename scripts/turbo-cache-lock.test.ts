/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * Lock: the Turbo cache is saved on main only, on Linux by quality-full.yml's four heavy jobs, and
 * a job without a cache of its own starts from `build`'s, which holds every workspace's build.
 *
 * actions/cache tries the key and every restore-key among the pull request's own caches before
 * main's, so a bare `turbo-<os>-` let a small cache the pull request had saved hide main's complete
 * one, and the type check rebuilt everything (about 400 s).
 *
 * Every job used to save one, about 300 MB each per commit. The repository went over GitHub's
 * 10 GB, caches were evicted within two hours, and the heavy jobs restored whichever small cache
 * was newest and rebuilt for three to five minutes (2026-12-22: 3 of 10 runs).
 */
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { load as loadYaml } from "js-yaml";
import { describe, expect, it } from "vitest";

import { discard } from "./scratch-dir.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

interface Step {
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string>;
}
interface Yaml {
  jobs?: Record<string, { steps?: Step[] }>;
  runs?: { steps?: Step[] };
}
const read = (path: string): unknown =>
  loadYaml(readFileSync(join(ROOT, path), "utf8"));
const { steps } = (
  read(".github/actions/setup/action.yml") as { runs: { steps: Step[] } }
).runs;
const turbo = steps.filter((step) => step.with?.["path"] === ".turbo");
const savers = turbo.filter((step) => step.uses?.startsWith("actions/cache@"));
const readers = turbo.filter((step) =>
  step.uses?.startsWith("actions/cache/restore@"),
);

/** Every step of every workflow and composite action. */
const everyStep = readdirSync(join(ROOT, ".github"), {
  recursive: true,
  encoding: "utf8",
})
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => /^(?:workflows|actions)\/.*\.ya?ml$/u.test(file))
  .flatMap((file) => {
    const yaml = read(join(".github", file)) as Yaml;
    const all = [...Object.values(yaml.jobs ?? {}), yaml.runs ?? {}].flatMap(
      (job) => job.steps ?? [],
    );
    return all.map((step) => ({ file, ...step }));
  });

const LIST = `contains(fromJSON('["test","build","coverage"]'), github.job)`;
const SAVING_JOB = `(runner.os != 'Linux' || ${LIST})`;
const OWN =
  "turbo-${{ runner.os }}-${{ github.job }}${{ inputs.turbo-cache-shard }}-";
const BUILD = "turbo-${{ runner.os }}-build-";
const keys = (step: Step | undefined): string[] | undefined =>
  step?.with?.["restore-keys"]?.trim().split("\n");

describe("the Turbo cache in the setup action", () => {
  it("is saved on main only, on Linux by the four heavy jobs only", () => {
    expect(savers.map((step) => step.if)).toEqual([
      `inputs.turbo-cache == 'true' && github.ref == 'refs/heads/main' && ${SAVING_JOB}`,
    ]);
  });

  it("is restored, not saved, off main and by every other Linux job", () => {
    expect(readers.map((step) => step.if)).toEqual([
      `inputs.turbo-cache == 'true' && github.ref != 'refs/heads/main' && ${SAVING_JOB}`,
      `inputs.turbo-cache == 'true' && runner.os == 'Linux' && !${LIST}`,
    ]);
  });

  it("gives a job that saves its own cache first, then that of `build`", () => {
    const [offMain] = readers;
    expect(keys(savers[0])).toEqual([OWN, BUILD]);
    expect(offMain?.with).toEqual(savers[0]?.with);
  });

  it("gives a Linux job that never saves the cache of `build` alone", () => {
    // main still holds old caches named after such jobs, a few MB each, which nothing replaces.
    expect(keys(readers[1])).toEqual([BUILD]);
  });

  it("is saved off main by no workflow or action", () => {
    const offMain = everyStep.filter(
      (step) =>
        /^actions\/cache(?:\/save)?@/u.test(step.uses ?? "") &&
        step.with?.["path"]?.includes(".turbo") &&
        !step.if?.includes("github.ref == 'refs/heads/main' &&"),
    );
    expect(offMain.map((step) => step.file)).toEqual([]);
  });

  it("is never restored by the operating system alone", () => {
    const lines = everyStep.flatMap((step) =>
      (keys(step) ?? []).map((key) => `${step.file}: ${key.trim()}`),
    );
    expect(lines.length).toBeGreaterThan(0);
    expect(
      lines.filter((line) =>
        /: turbo-(?:\$\{\{[^}]*\}\}|Linux|macOS|Windows)-$/u.test(line),
      ),
    ).toEqual([]);
  });

  it.each(["release.yml", "oxmutate-native.yml"])(
    "is never restored by %s, which builds what is published",
    (file) => {
      const { jobs } = read(`.github/workflows/${file}`) as Required<
        Pick<Yaml, "jobs">
      >;
      const used = Object.values(jobs).flatMap((job) =>
        (job.steps ?? []).map((step) => step.uses ?? ""),
      );
      expect(used.length).toBeGreaterThan(0);
      expect(
        used.filter((uses) =>
          /^\.\/\.github\/actions\/setup|ts-monorepo-ci|^actions\/cache/.test(uses),
        ),
      ).toEqual([]);
    },
  );

  it("saves and looks up each shard under a key of its own", () => {
    expect(turbo.length).toBeGreaterThan(0);
    for (const step of turbo) {
      expect(step.with?.["key"]).toContain(
        "-${{ github.job }}${{ inputs.turbo-cache-shard }}-",
      );
    }
  });

  it("names jobs quality-full.yml has", () => {
    const { jobs } = read(".github/workflows/quality-full.yml") as {
      jobs: Record<string, unknown>;
    };
    expect(Object.keys(jobs)).toEqual(
      expect.arrayContaining(["test", "build", "coverage"]),
    );
  });
});

/** Runs the action's own step against a `turbo --dry=json` answer; `null` is a dry run that fails. */
const rebuild = (tasks: [string, string][] | null): string => {
  const dir = mkdtempSync(join(tmpdir(), "next-cache-"));
  try {
    const plan = tasks?.map(([directory, status]) => ({
      directory,
      cache: { status },
    }));
    writeFileSync(join(dir, "plan.json"), JSON.stringify({ tasks: plan }));
    writeFileSync(
      join(dir, "npx"),
      `#!/bin/sh\n${tasks ? 'cat "$RUNNER_TEMP/plan.json"' : "exit 1"}\n`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(dir, "step.sh"),
      steps.find((step) => step.id === "docs")?.run ?? "exit 1",
    );
    execFileSync("bash", ["-e", join(dir, "step.sh")], {
      env: {
        ...process.env,
        PATH: `${dir}${delimiter}${process.env["PATH"] ?? ""}`,
        RUNNER_TEMP: dir,
        DOCS_SITES: "docs",
        GITHUB_OUTPUT: join(dir, "output"),
      },
    });
    return readFileSync(join(dir, "output"), "utf8").trim();
  } finally {
    discard(dir);
  }
};

/** A pull request's copy serves that pull request alone; those copies were 883 MB on 2026-12-23. */
describe("the Next.js cache in the setup action", () => {
  const next = steps.filter(
    (step) => step.with?.["path"] === "apps/*/.next/cache",
  );

  it("is saved on main only, and restored everywhere else", () => {
    expect(next.map((step) => [step.uses?.split("@")[0], step.if])).toEqual([
      [
        "actions/cache",
        `(inputs.next-cache == 'true' || steps.docs.outputs.rebuild == 'true') && github.ref == 'refs/heads/main'`,
      ],
      [
        "actions/cache/restore",
        `(inputs.next-cache == 'true' || steps.docs.outputs.rebuild == 'true') && github.ref != 'refs/heads/main'`,
      ],
    ]);
  });

  it("is restored under the keys main saves it with", () => {
    const [saver, reader] = next;
    expect(reader?.with).toEqual(saver?.with);
  });

  it("is restored when a docs app will be rebuilt, or when that is unknown", () => {
    expect(
      rebuild([
        ["apps/docs", "MISS"],
        ["packages/burgee", "HIT"],
      ]),
    ).toBe("rebuild=true");
    expect(rebuild(null)).toBe("rebuild=true");
  });

  it("is left alone when Turbo already has every docs app", () => {
    expect(
      rebuild([
        ["apps/docs", "HIT"],
        ["packages/burgee", "MISS"],
      ]),
    ).toBe("rebuild=false");
  });
});

const manifest = (path: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(ROOT, path), "utf8")) as Record<string, unknown>;

/**
 * Turbo hashes every workspace the root manifest lists, with all its dependencies, into the global
 * hash. Six entries there reached 13 packages, so one edit to any of them rebuilt all the others
 * (2026-12-24: 0 of 42 builds reused on main). npm links every workspace into the root
 * node_modules without them.
 */
it("lists no workspace package in the root manifest, which would key every cached task on it", () => {
  const lock = manifest("package-lock.json") as {
    packages: Record<string, { link?: boolean }>;
  };
  const workspaces = Object.entries(lock.packages)
    .filter(([, entry]) => entry.link === true)
    .map(([path]) => path.replace(/^.*node_modules\//u, ""));
  expect(workspaces).toContain("burgee");

  const root = manifest("package.json");
  const listed = [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ].flatMap((field) => Object.keys((root[field] ?? {}) as object));
  expect(listed.filter((name) => workspaces.includes(name))).toEqual([]);
});
