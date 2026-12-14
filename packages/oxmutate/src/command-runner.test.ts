import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { discard } from "./__fixtures__/scratch-dir.js";
import { armed, type CommandMutant, makeSandbox, runCommandMutants } from "./command-runner.js";

describe("makeSandbox", () => {
  it("keeps a tsconfig extends that climbs out of the project resolvable from the sandbox", () => {
    // The package's tsconfig extends a file above it, as a monorepo's packages do.
    const outer = mkdtempSync(path.join(tmpdir(), "oxmutate-sandbox-"));
    try {
      const root = path.join(outer, "pkg");
      mkdirSync(root);
      writeFileSync(
        path.join(outer, "tsconfig.base.json"),
        '{"compilerOptions":{"strict":true}}',
      );
      writeFileSync(
        path.join(root, "tsconfig.json"),
        '{ "extends": "../tsconfig.base.json" }',
      );

      const sandbox = makeSandbox(root);
      try {
        const ext = (
          JSON.parse(
            readFileSync(path.join(sandbox, "tsconfig.json"), "utf8"),
          ) as { extends: string }
        ).extends;
        expect(existsSync(path.resolve(sandbox, ext))).toBe(true);
        expect(
          JSON.parse(readFileSync(path.resolve(sandbox, ext), "utf8")),
        ).toEqual({ compilerOptions: { strict: true } });
      } finally {
        discard(sandbox);
      }
    } finally {
      discard(outer);
    }
  });

  it("copies neither a nested repository nor a nested node_modules", () => {
    // An agent's worktree under .claude/worktrees/ is a whole checkout with its own install (lanai, 2026-12-07).
    const root = mkdtempSync(path.join(tmpdir(), "oxmutate-sandbox-"));
    try {
      const worktree = path.join(root, ".claude", "worktrees", "x");
      mkdirSync(path.join(worktree, "node_modules", "dep"), { recursive: true });
      writeFileSync(path.join(worktree, ".git"), "gitdir: elsewhere\n");
      mkdirSync(path.join(root, "src", "node_modules"), { recursive: true });
      writeFileSync(path.join(root, "src", "index.js"), "export {};\n");

      const sandbox = makeSandbox(root);
      try {
        expect(existsSync(path.join(sandbox, "src", "index.js"))).toBe(true);
        expect(existsSync(path.join(sandbox, "src", "node_modules"))).toBe(false);
        expect(existsSync(path.join(sandbox, ".claude", "worktrees", "x"))).toBe(false);
      } finally {
        discard(sandbox);
      }
    } finally {
      discard(root);
    }
  });

  it("removes a sandbox a killed run left behind, and keeps one a live run holds", () => {
    const root = mkdtempSync(path.join(tmpdir(), "oxmutate-sandbox-"));
    // A child of the test's own as the live run: a mutant that turns the liveness probe into a real
    // signal must not reach the process running this test (the coordinator, under oxmutate).
    const owner = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e9)"], { stdio: "ignore" });
    try {
      const dead = spawnSync(process.execPath, ["-e", ""]).pid;
      const left = path.join(root, ".oxmutate-tmp", `sandbox-${String(dead)}-abc`);
      const live = path.join(root, ".oxmutate-tmp", `sandbox-${String(owner.pid)}-abc`);
      mkdirSync(left, { recursive: true });
      mkdirSync(live, { recursive: true });

      discard(makeSandbox(root));
      expect(existsSync(left)).toBe(false);
      expect(existsSync(live)).toBe(true);
      expect(owner.signalCode).toBeNull();
    } finally {
      owner.kill("SIGKILL");
      discard(root);
    }
  });
});

const verdicts = (ms: CommandMutant[]): string[][] => ms.map((m) => [m.id, m.status, String(Boolean(m.reused))]);

describe("runCommandMutants", () => {
  // A test host that runs code with no `process` (Claude Code's `claude plugin test` sandbox)
  // never sees the env var, so the armed mutant must reach the instrumented file another way.
  it("arms each mutant in the instrumented files, for a command whose tests cannot read the env", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "oxmutate-command-"));
    try {
      writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
      writeFileSync(path.join(root, "lib.js"), "export const value = 1;\n");
      // The check hides the env from the code it loads, as the plugin host does.
      writeFileSync(
        path.join(root, "check.mjs"),
        "delete process.env.__OXMUTATE_ACTIVE_MUTANT__;\nconst { value } = await import('./lib.js');\nprocess.exit(value === 1 ? 0 : 1);\n",
      );
      const instrumented =
        "const ns = globalThis.__oxmutate__ || {};\nexport const value = ns.activeMutant === '1' ? 2 : 1;\n";
      const mutants: CommandMutant[] = [
        { id: "1", status: "Pending" },
        { id: "2", status: "Pending" },
        { id: "3", status: "Ignored" },
      ];
      await runCommandMutants(
        {
          root,
          command: "node check.mjs",
          codeMap: { [path.join(root, "lib.js")]: instrumented },
          concurrency: 2,
          timeoutMS: 30_000,
          timeoutFactor: 1,
          dryRunTimeoutMinutes: 1,
        },
        mutants,
      );
      expect(mutants.map((m) => [m.id, m.status])).toEqual([
        ["1", "Killed"],
        ["2", "Survived"],
        ["3", "Ignored"],
      ]);
      expect(readFileSync(path.join(root, "lib.js"), "utf8")).toBe("export const value = 1;\n");
    } finally {
      discard(root);
    }
  }, 60_000);

  // lanai's pre-push: 202 mutants, each the whole node:test suite, ran 9 minutes against a 5-minute
  // hook timeout on every push, the second as long as the first (2026-12-08).
  it("reuses each verdict from the cache file while the project is unchanged, and runs again once a file changes", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "oxmutate-command-"));
    try {
      writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
      writeFileSync(path.join(root, "lib.js"), "export const value = 1;\n");
      writeFileSync(path.join(root, "check.mjs"), "const { value } = await import('./lib.js');\nprocess.exit(value === 1 ? 0 : 1);\n");
      const instrumented =
        "const ns = globalThis.__oxmutate__ || {};\nexport const value = ns.activeMutant === '1' ? 2 : 1;\n";
      const cacheFile = path.join(root, "reports/oxmutate-incremental.json");
      const run = async (): Promise<{ executions: number; mutants: CommandMutant[] }> => {
        const mutants: CommandMutant[] = [
          { id: "1", status: "Pending" },
          { id: "2", status: "Pending" },
        ];
        const { executions } = await runCommandMutants(
          {
            root,
            command: "node check.mjs",
            codeMap: { [path.join(root, "lib.js")]: instrumented },
            concurrency: 1,
            timeoutMS: 30_000,
            timeoutFactor: 1,
            dryRunTimeoutMinutes: 1,
            cache: { file: cacheFile, key: "env" },
          },
          mutants,
        );
        return { executions, mutants };
      };

      const first = await run();
      expect(first.executions).toBe(2);
      expect(verdicts(first.mutants)).toEqual([["1", "Killed", "false"], ["2", "Survived", "false"]]);

      const second = await run();
      expect(second.executions).toBe(0);
      expect(verdicts(second.mutants)).toEqual([["1", "Killed", "true"], ["2", "Survived", "true"]]);

      // A test the command runs changed: no verdict is the same run's any more.
      writeFileSync(path.join(root, "check.mjs"), "await import('./lib.js');\nprocess.exit(0);\n");
      const third = await run();
      expect(third.executions).toBe(2);
      expect(verdicts(third.mutants)).toEqual([["1", "Survived", "false"], ["2", "Survived", "false"]]);
    } finally {
      discard(root);
    }
  }, 60_000);
});

describe("armed", () => {
  it("sets the active mutant on globalThis first, and leaves the code alone with no mutant", () => {
    expect(armed("export const a = 1;\n", "7")).toBe(
      '(globalThis.__oxmutate__ || (globalThis.__oxmutate__ = {})).activeMutant = "7";\nexport const a = 1;\n',
    );
    expect(armed("export const a = 1;\n")).toBe("export const a = 1;\n");
  });

  it("keeps a shebang on the first line, where it must stay", () => {
    expect(armed("#!/usr/bin/env node\nrun();\n", "2")).toBe(
      '#!/usr/bin/env node\n(globalThis.__oxmutate__ || (globalThis.__oxmutate__ = {})).activeMutant = "2";\nrun();\n',
    );
  });
});
