/**
 * Copyright (c) 2026 Ofri Peretz
 * Licensed under the MIT License. Use of this source code is governed by the
 * MIT license that can be found in the LICENSE file.
 */

/**
 * `heavy`, the machine-wide queue the pre-push preset waits in: at most HEAVY_SLOTS jobs at once,
 * the rest wait their turn, and a killed job never keeps its slot.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { scratchDirs } from "./__fixtures__/scratch-dir.js";

const HEAVY = join(import.meta.dirname, "..", "heavy");
const made = scratchDirs();
const started: ChildProcess[] = [];

afterEach(() => {
  // Each heavy runs in its own process group: this also ends a command a killed heavy left behind.
  for (const p of started.splice(0)) {
    try {
      process.kill(-Number(p.pid), "SIGKILL");
    } catch {
      // the group is already gone
    }
  }
});

function env(dir: string, slots = 2): NodeJS.ProcessEnv {
  return {
    ...process.env,
    HEAVY_DIR: dir,
    HEAVY_SLOTS: String(slots),
    HEAVY_POLL: "0.1",
  };
}

/** Starts `heavy <args>` and resolves with its output and exit code when it ends. */
function heavy(
  dir: string,
  args: string[],
  slots = 2,
): {
  proc: ChildProcess;
  out: () => string;
  done: Promise<{ code: number | null; out: string }>;
} {
  const proc = spawn(HEAVY, args, {
    env: env(dir, slots),
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  started.push(proc);
  let out = "";
  proc.stdout?.on("data", (d: Buffer) => (out += d.toString()));
  proc.stderr?.on("data", (d: Buffer) => (out += d.toString()));
  const done = new Promise<{ code: number | null; out: string }>((resolve) =>
    proc.on("close", (code) => resolve({ code, out })),
  );
  return { proc, out: () => out, done };
}

const until = (ok: () => boolean): Promise<void> =>
  vi.waitFor(() => expect(ok()).toBe(true), { timeout: 5000, interval: 50 });
const slotsHeld = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith("slot.")) : [];

describe.skipIf(process.platform === "win32")("heavy", () => {
  it("runs the command and passes its exit code through", () => {
    const r = spawnSync(HEAVY, ["sh", "-c", "echo hi; exit 3"], {
      env: env(made("heavy-")),
      encoding: "utf8",
    });
    expect(r.stdout).toBe("hi\n");
    expect(r.status).toBe(3);
  });

  it("makes a third caller wait until one of the two slots is free", async () => {
    const dir = made("heavy-");
    const a = heavy(dir, ["sleep", "30"]);
    const b = heavy(dir, ["sleep", "30"]);
    await until(() => slotsHeld(dir).length === 2);
    const c = heavy(dir, ["echo", "third ran"]);
    await until(() => c.out().includes("heavy: waiting"));
    expect(c.proc.exitCode).toBeNull();
    a.proc.kill("SIGTERM");
    const third = await c.done;
    expect(third.out).toContain("heavy: waiting, place 1 in the queue");
    expect(third.out).toContain("third ran");
    b.proc.kill("SIGTERM");
    await b.done;
    expect(slotsHeld(dir)).toEqual([]);
  });

  it("frees the slot and stops the command when killed with TERM", async () => {
    const dir = made("heavy-");
    const job = heavy(dir, ["sh", "-c", "echo $$; exec sleep 30"], 1);
    let child = 0;
    job.proc.stdout?.on(
      "data",
      (d: Buffer) => (child = Number(String(d).trim())),
    );
    await until(() => child > 0);
    job.proc.kill("SIGTERM");
    expect((await job.done).code).toBe(143);
    expect(slotsHeld(dir)).toEqual([]);
    await until(() => spawnSync("kill", ["-0", String(child)]).status !== 0);
  });

  it("treats the slot of a job killed with -9 as free", async () => {
    const dir = made("heavy-");
    const job = heavy(dir, ["sleep", "30"], 1);
    await until(() => slotsHeld(dir).length === 1);
    // Its `sleep` lives on and keeps the pipes open, so wait for heavy's own exit, not 'close'.
    const exited = new Promise((r) => job.proc.once("exit", r));
    job.proc.kill("SIGKILL");
    await exited;
    const r = spawnSync(HEAVY, ["echo", "next"], {
      env: env(dir, 1),
      encoding: "utf8",
      timeout: 4000,
    });
    expect(r.stdout).toBe("next\n");
  });

  it("--hold keeps a slot until the given process exits, and what runs under it does not queue again", async () => {
    const dir = made("heavy-");
    const owner = spawn(
      "sh",
      ["-c", '"$0" --hold $$ && exec "$0" echo nested', HEAVY],
      { env: env(dir, 1), stdio: ["ignore", "pipe", "ignore"] },
    );
    started.push(owner);
    let out = "";
    owner.stdout.on("data", (d: Buffer) => (out += d.toString()));
    await new Promise((r) => owner.on("close", r));
    expect(out).toBe("nested\n");
    // The owner is gone, so its held slot is free for the next caller.
    expect(
      spawnSync(HEAVY, ["true"], { env: env(dir, 1), timeout: 4000 }).status,
    ).toBe(0);
  });
});
