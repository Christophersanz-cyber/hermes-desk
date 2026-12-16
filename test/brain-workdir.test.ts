import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { brainReadDirs, brainWorkdir, runSubscriptionTurn, type CliRequest, type CliResult } from "../src/hermes/subscription-cli";
import { extraReadRoots } from "../src/shared/brain-access";

const made: string[] = [];
function tempHome(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mybot-home-"));
  made.push(dir);
  return dir;
}
function envFor(home: string): NodeJS.ProcessEnv {
  return { USERPROFILE: home, HOME: home };
}
afterEach(() => {
  vi.restoreAllMocks();
  while (made.length) rmSync(made.pop() as string, { recursive: true, force: true });
});

function claudeStream(sessionId: string, text = "Hello there"): string {
  return [
    JSON.stringify({ type: "system", subtype: "init", session_id: sessionId }),
    JSON.stringify({ type: "result", subtype: "success", result: text, session_id: sessionId, is_error: false }),
  ].join("\n");
}

describe("brainWorkdir", () => {
  it("returns <home>/My Bot and creates it", () => {
    const home = tempHome();
    const dir = brainWorkdir(envFor(home));
    expect(dir).toBe(path.join(home, "My Bot"));
    expect(path.basename(dir as string)).toBe("My Bot");
    expect(existsSync(dir as string) && statSync(dir as string).isDirectory()).toBe(true);
  });

  it("falls back to the home folder when My Bot cannot be created", () => {
    const home = tempHome();
    writeFileSync(path.join(home, "My Bot"), "a file, not a folder");
    expect(brainWorkdir(envFor(home))).toBe(home);
  });

  it("returns undefined when there is no home folder", () => {
    vi.spyOn(os, "homedir").mockReturnValue("");
    expect(brainWorkdir({})).toBeUndefined();
    expect(brainWorkdir({ HOME: path.join(os.tmpdir(), "mybot-does-not-exist-xyz") })).toBeUndefined();
  });

  it("always keeps the home folder in the readable dirs", () => {
    const home = tempHome();
    vi.spyOn(os, "homedir").mockReturnValue(home);
    expect(brainReadDirs(extraReadRoots({}))).toEqual([home]);
    expect(brainReadDirs(extraReadRoots(envFor("/x/y")))).toEqual(["/x/y"]);
  });
});

describe("runSubscriptionTurn in the My Bot folder", () => {
  function recorder(stdout: (request: CliRequest) => string) {
    const calls: CliRequest[] = [];
    const run = async (request: CliRequest): Promise<CliResult> => {
      calls.push(request);
      return { code: 0, stdout: stdout(request), stderr: "" };
    };
    return { calls, run };
  }
  const base = { model: "m", prompt: "hi", history: "", sessionId: null, access: "full" as const };

  it("claude runs in My Bot and still gets --add-dir for the home folder (filtered env, no extraDirs)", async () => {
    const home = tempHome();
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const { calls, run } = recorder(() => claudeStream("s-1"));
    const turn = await runSubscriptionTurn({ ...base, provider: "claude", command: "claude", run, env: { PATH: "/usr/bin", HOME: home } });
    expect(turn.ok).toBe(true);
    expect(path.basename(calls[0]?.cwd ?? "")).toBe("My Bot");
    const args = calls[0]?.args ?? [];
    expect(args[args.indexOf("--add-dir") + 1]).toBe(home);
  });

  it("claude gets the home folder even when the env has no home variables", async () => {
    const home = tempHome();
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const { calls, run } = recorder(() => claudeStream("s-1"));
    await runSubscriptionTurn({ ...base, provider: "claude", command: "claude", run, env: { PATH: "/usr/bin" }, extraDirs: [] });
    const args = calls[0]?.args ?? [];
    expect(args[args.indexOf("--add-dir") + 1]).toBe(home);
    expect(path.basename(calls[0]?.cwd ?? "")).toBe("My Bot");
  });

  it("chatgpt (codex) runs in My Bot with --add-dir for the home folder", async () => {
    const home = tempHome();
    const env = envFor(home);
    const { calls, run } = recorder(() => [
      JSON.stringify({ type: "thread.started", thread_id: "t-1" }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Hello there" } }),
    ].join("\n"));
    await runSubscriptionTurn({ ...base, provider: "chatgpt", command: "codex", run, env });
    expect(path.basename(calls[0]?.cwd ?? "")).toBe("My Bot");
    const args = calls[0]?.args ?? [];
    expect(args[args.indexOf("--add-dir") + 1]).toBe(home);
  });

  it("grok runs in My Bot", async () => {
    const home = tempHome();
    const { calls, run } = recorder(() => JSON.stringify({ sessionId: "g-1", agentResult: "Hello there" }));
    await runSubscriptionTurn({ ...base, provider: "grok", command: "grok", run, env: envFor(home) });
    expect(calls[0]?.cwd).toBe(path.join(home, "My Bot"));
  });

  it("a resumed Claude session that is not found starts a new one with the recap and saves the new id", async () => {
    const home = tempHome();
    const calls: CliRequest[] = [];
    let forgot = 0;
    const run = async (request: CliRequest): Promise<CliResult> => {
      calls.push(request);
      if (request.args.includes("--resume")) {
        return { code: 1, stdout: "", stderr: "No conversation found with session ID: old-session" };
      }
      return { code: 0, stdout: claudeStream("new-session"), stderr: "" };
    };
    const turn = await runSubscriptionTurn({
      ...base,
      provider: "claude",
      command: "claude",
      run,
      env: envFor(home),
      sessionId: "old-session",
      history: "user: earlier question\nassistant: earlier answer",
      preamble: "PERSONA-PREAMBLE",
      forgetSession: () => { forgot += 1; },
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.args).toContain("--resume");
    expect(calls[1]?.args).not.toContain("--resume");
    expect(calls[1]?.input).toContain("Earlier messages:");
    expect(calls[1]?.input).toContain("earlier answer");
    expect(calls[1]?.input).toContain("PERSONA-PREAMBLE");
    expect(forgot).toBe(1);
    expect(turn.ok).toBe(true);
    if (turn.ok) expect(turn.sessionId).toBe("new-session");
  });

  it("a plan limit on a resumed session does not retry", async () => {
    const home = tempHome();
    const calls: CliRequest[] = [];
    const run = async (request: CliRequest): Promise<CliResult> => {
      calls.push(request);
      return { code: 1, stdout: "", stderr: "You've hit your usage limit." };
    };
    const turn = await runSubscriptionTurn({ ...base, provider: "claude", command: "claude", run, env: envFor(home), sessionId: "old-session" });
    expect(calls).toHaveLength(1);
    expect(turn.ok).toBe(false);
    if (!turn.ok) expect(turn.reason).toBe("limit");
  });
});
