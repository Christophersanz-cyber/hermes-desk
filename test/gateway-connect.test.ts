import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assertHermesArgs } from "../src/hermes/guard";
import {
  ensureGatewayRunning,
  gatewayLooksUp,
  gatewayStatusDetail,
  resetGatewayEnsure,
  startGatewayIfNeeded,
} from "../src/hermes/gateway";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";

afterEach(() => {
  resetGatewayEnsure();
});

function scripted(handler: (args: string[]) => { code?: number; stdout?: string; stderr?: string }): Runner {
  return {
    async run(args) {
      assertHermesArgs(args);
      const result = handler(args);
      return { code: result.code ?? 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    },
  };
}

describe("gateway connect", () => {
  it("treats a healthy status as already up", () => {
    expect(gatewayLooksUp(0, "running on 127.0.0.1")).toBe(true);
    expect(gatewayLooksUp(0, "not running")).toBe(false);
    expect(gatewayLooksUp(1, "gateway is stopped")).toBe(false);
    expect(gatewayStatusDetail(false, false, "", "Hermes took too long.")).toBe("The Hermes gateway did not respond in time.");
    expect(gatewayStatusDetail(true, false, "running", "")).toBe("The existing Hermes gateway is running.");
  });

  it("reuses a healthy gateway and only starts one when it is down", async () => {
    const calls: string[] = [];
    let up = true;
    const runner = scripted((args) => {
      calls.push(args.join(" "));
      if (args[0] === "gateway" && args[1] === "status") {
        return up ? { stdout: "running" } : { code: 1, stderr: "not running" };
      }
      if (args[0] === "gateway" && args[1] === "start") {
        up = true;
        return { stdout: "started" };
      }
      return { stdout: "" };
    });
    expect(await ensureGatewayRunning(runner)).toEqual({ reachable: true, started: false });
    expect(calls.filter((line) => line === "gateway start")).toEqual([]);
    up = false;
    const first = ensureGatewayRunning(runner);
    const second = ensureGatewayRunning(runner);
    expect(await first).toEqual({ reachable: true, started: true });
    expect(await second).toEqual({ reachable: true, started: true });
    expect(calls.filter((line) => line === "gateway start")).toHaveLength(1);
    expect(await startGatewayIfNeeded(runner, true)).toEqual({ reachable: true, started: false });
  });

  it("probes Hermes in parallel, starts a missing gateway, and reuses the snapshot", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "hermes-desk-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    const bin = path.join(root, "hermes-bin");
    mkdirSync(home, { recursive: true });
    mkdirSync(data, { recursive: true });
    writeFileSync(bin, "x");
    const calls: string[] = [];
    let up = false;
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: bin },
      runner: scripted((args) => {
        calls.push(args.join(" "));
        if (args[0] === "--version") return { stdout: "hermes 0.1" };
        if (args[0] === "status") return { stdout: "model: claude" };
        if (args[0] === "gateway" && args[1] === "status") {
          return up ? { stdout: "running" } : { code: 1, stderr: "not running" };
        }
        if (args[0] === "gateway" && args[1] === "start") {
          up = true;
          return { stdout: "started" };
        }
        return { stdout: "" };
      }),
    });
    const [first, second] = await Promise.all([desk.gateway(), desk.gateway()]);
    expect(first.reachable).toBe(true);
    expect(first.connecting).toBe(false);
    expect(first.detail).toBe("The Hermes gateway is running.");
    expect(second.detail).toBe(first.detail);
    expect(calls.filter((line) => line === "gateway start")).toHaveLength(1);
    expect(calls.filter((line) => line === "--version")).toHaveLength(1);
    const again = await desk.gateway();
    expect(again.reachable).toBe(true);
    expect(calls.filter((line) => line === "gateway start")).toHaveLength(1);
    expect(calls.filter((line) => line === "--version")).toHaveLength(1);
  });
});
