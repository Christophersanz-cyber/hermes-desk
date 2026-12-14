import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  GATEWAY_STATUS_TIMEOUT_MS,
  ensureGatewayRunning,
  gatewayStatusCheck,
  resetGatewayEnsure,
  startGatewayIfNeeded,
} from "../src/hermes/gateway";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";

afterEach(() => resetGatewayEnsure());

type Call = { args: string[]; timeoutMs: number };

function fake(handler: (args: string[], n: number) => { code?: number; stdout?: string; stderr?: string }): { runner: Runner; calls: Call[] } {
  const calls: Call[] = [];
  const counts = new Map<string, number>();
  return {
    calls,
    runner: {
      async run(args, timeoutMs) {
        calls.push({ args, timeoutMs });
        const key = args.join(" ");
        const n = (counts.get(key) ?? 0) + 1;
        counts.set(key, n);
        const r = handler(args, n);
        return { code: r.code ?? 0, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
      },
    },
  };
}

const TIMED_OUT = { code: 124, stderr: "Hermes took too long." };
const starts = (calls: Call[]) => calls.filter((c) => c.args.join(" ") === "gateway start");

function desk(runner: Runner) {
  const data = mkdtempSync(path.join(tmpdir(), "slow-data-"));
  const home = mkdtempSync(path.join(tmpdir(), "slow-home-"));
  const bin = path.join(home, "hermes");
  mkdirSync(home, { recursive: true });
  writeFileSync(bin, "x");
  return createDesk({ dataDir: data, env: { HERMES_HOME: home, HERMES_BIN: bin }, runner });
}

describe("slow gateway status", () => {
  it("uses long timeouts", () => {
    expect(GATEWAY_STATUS_TIMEOUT_MS).toBeGreaterThanOrEqual(20000);
  });

  it("retries once after a timeout and does not start the gateway", async () => {
    const { runner, calls } = fake((args, n) => (args[1] === "status" && n === 1 ? TIMED_OUT : { stdout: "running" }));
    const result = await ensureGatewayRunning(runner);
    expect(result).toEqual({ reachable: true, started: false });
    expect(starts(calls)).toHaveLength(0);
    expect(calls.filter((c) => c.args[1] === "status").map((c) => c.timeoutMs)).toEqual([GATEWAY_STATUS_TIMEOUT_MS, GATEWAY_STATUS_TIMEOUT_MS]);
  });

  it("does not retry a normal answer", async () => {
    const { runner, calls } = fake(() => ({ code: 1, stderr: "not running" }));
    await gatewayStatusCheck(runner);
    expect(calls).toHaveLength(1);
  });

  it("re-checks after start with the long timeout", async () => {
    const { runner, calls } = fake(() => ({ stdout: "running" }));
    await startGatewayIfNeeded(runner, false);
    const recheck = calls.filter((c) => c.args[1] === "status");
    expect(recheck).toHaveLength(1);
    expect(recheck[0].timeoutMs).toBeGreaterThanOrEqual(20000);
    expect(starts(calls)[0].timeoutMs).toBe(30000);
  });

  it("desk.gateway(): slow first status then OK is reachable without starting", async () => {
    const { runner, calls } = fake((args, n) => {
      if (args[0] === "gateway" && args[1] === "status") return n === 1 ? TIMED_OUT : { stdout: "running" };
      return { stdout: "hermes 0.1" };
    });
    const snap = await desk(runner).gateway();
    expect(snap.reachable).toBe(true);
    expect(starts(calls)).toHaveLength(0);
  });

  it("desk.gateway(): always timing out never starts and shows the timeout detail", async () => {
    const { runner, calls } = fake((args) => (args[0] === "gateway" ? TIMED_OUT : { stdout: "hermes 0.1" }));
    const snap = await desk(runner).gateway();
    expect(starts(calls)).toHaveLength(0);
    expect(snap.reachable).toBe(false);
    expect(snap.detail).toBe("The Hermes gateway did not respond in time.");
  });

  it("desk.gateway(): keeps a previously reachable snapshot when status times out", async () => {
    let slow = false;
    const { runner, calls } = fake((args) => {
      if (args[0] === "gateway" && args[1] === "status") return slow ? TIMED_OUT : { stdout: "running" };
      return { stdout: "hermes 0.1" };
    });
    const d = desk(runner);
    expect((await d.gateway()).reachable).toBe(true);
    slow = true;
    await new Promise((r) => setTimeout(r, 4100));
    const snap = await d.gateway();
    expect(snap.reachable).toBe(true);
    expect(snap.detail).toBe("The Hermes gateway is running (slow to answer).");
    expect(starts(calls)).toHaveLength(0);
  }, 15000);
});
