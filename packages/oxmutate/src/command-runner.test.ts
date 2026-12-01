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
});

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
