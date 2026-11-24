import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyStreamEvent, assembleWatch, asksToMerge, cursorIntent, parseSseChunk, type CursorWatch } from "../src/shared/cursor";
import { CursorRequestError, createCursorAgent, followCursorAgent, listCursorAgents, mergePullRequest, runCursorTurn, watchCursorAgent } from "../src/hermes/cursor-cloud";
import { readCursorSession, writeCursorSession } from "../src/hermes/cursor-session";

const agentId = "bc-00000000-0000-0000-0000-000000000001";
const runId = "run-00000000-0000-0000-0000-000000000001";
const key = "super-cursor-key";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Cursor cloud agents", () => {
  it("launches with the key in the header and not in the error text", async () => {
    const calls: { url: string; auth: string; body: string }[] = [];
    const started = await createCursorAgent({
      key,
      prompt: "Add a README",
      repo: "https://github.com/acme/app",
      fetchImpl: async (url, init) => {
        const headers = init?.headers as Record<string, string>;
        calls.push({ url, auth: headers.authorization, body: String(init?.body ?? "") });
        return json({
          agent: { id: agentId, name: "Add a README", status: "ACTIVE", url: `https://cursor.com/agents/${agentId}`, latestRunId: runId },
          run: { id: runId, status: "CREATING" },
        });
      },
    });
    expect(started.agent.id).toBe(agentId);
    expect(calls[0]?.auth).toBe(`Bearer ${key}`);
    expect(calls[0]?.url).toBe("https://api.cursor.com/v1/agents");
    expect(calls[0]?.url).not.toContain(key);
    expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({ autoCreatePR: true, repos: [{ url: "https://github.com/acme/app" }] });
    await expect(createCursorAgent({
      key,
      prompt: "nope",
      repo: "https://api.x.ai/v1",
      fetchImpl: async () => {
        throw new Error("should not be called");
      },
    })).rejects.toThrow(/https/);
    try {
      await listCursorAgents(key, async () => json({ error: `bad ${key}` }, 500));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(CursorRequestError);
      expect((error as Error).message).not.toContain(key);
      expect((error as Error).message).toContain("[redacted]");
    }
  });

  it("steers a busy agent and still hides the key", async () => {
    const bodies: string[] = [];
    const turn = await followCursorAgent({
      key,
      id: agentId,
      prompt: "Use tabs.",
      fetchImpl: async (_url, init) => {
        bodies.push(String(init?.body ?? ""));
        if (bodies.length === 1) return json({ error: key }, 409);
        return json({ run: { id: runId, status: "RUNNING" } });
      },
    });
    expect(JSON.parse(bodies[0] ?? "{}")).not.toHaveProperty("delivery");
    expect(JSON.parse(bodies[1] ?? "{}")).toMatchObject({ delivery: "steer" });
    expect(bodies[1]).not.toContain(key);
    expect(turn?.status).toBe("RUNNING");
  });

  it("streams progress into the watch and notifies once when the run finishes", async () => {
    let agents = 0;
    let runs = 0;
    const seen: string[] = [];
    let finished = 0;
    const watch = await watchCursorAgent({
      key,
      id: agentId,
      polls: 2,
      fetchImpl: async (url) => {
        if (url.endsWith("/stream")) {
          const stream = new ReadableStream({
            start(controller) {
              const text = [
                `event: assistant`,
                `data: {"text":"Added "}`,
                ``,
                `event: tool_call`,
                `data: {"callId":"1","name":"read_file","status":"running","args":{"token":"${key}"}}`,
                ``,
                `event: result`,
                `data: {"status":"FINISHED","text":"Added README.","git":{"branches":[{"prUrl":"https://github.com/acme/app/pull/12"}]}}`,
                ``,
                `event: done`,
                `data: {}`,
                ``,
              ].join("\n");
              controller.enqueue(new TextEncoder().encode(text));
              controller.close();
            },
          });
          return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
        }
        if (url.includes("/runs?")) {
          return json({ items: [{ id: runId, status: runs === 0 ? "RUNNING" : "FINISHED" }] });
        }
        if (url.includes(`/runs/${runId}`)) {
          runs += 1;
          return json(runs === 1
            ? { id: runId, status: "RUNNING" }
            : { id: runId, status: "FINISHED", result: "Added README.", git: { branches: [{ prUrl: "https://github.com/acme/app/pull/12" }] } });
        }
        agents += 1;
        return json({
          id: agentId,
          name: "Add a README",
          status: agents === 1 ? "ACTIVE" : "IDLE",
          url: `https://cursor.com/agents/${agentId}`,
          latestRunId: runId,
        });
      },
      onUpdate: (next) => {
        seen.push(next.turns.map((turn) => turn.text).join(""));
      },
      onFinished: () => { finished += 1; },
    });
    expect(seen.some((text) => text.includes("Added "))).toBe(true);
    expect(seen.join("\n")).not.toContain(key);
    expect(watch.prUrl).toBe("https://github.com/acme/app/pull/12");
    expect(watch.finished).toBe(true);
    expect(finished).toBe(1);
  });

  it("does not merge until Approve, then calls GitHub and not Cursor", async () => {
    const calls: string[] = [];
    const denied = await runCursorTurn({
      key,
      text: "Please merge the pull request",
      active: { id: agentId, name: "Add a README", prUrl: "https://github.com/acme/app/pull/12" },
      fetchImpl: async () => { throw new Error("fetch should not run"); },
      approveMerge: async () => false,
      githubToken: async () => "github-token",
      onStarted: () => undefined,
    });
    expect(denied).toMatch(/not merged/i);
    const merged = await mergePullRequest({
      prUrl: "https://github.com/acme/app/pull/12",
      token: "github-token",
      approved: true,
      fetchImpl: async (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        const headers = init?.headers as Record<string, string>;
        expect(headers.authorization).toBe("Bearer github-token");
        expect(url).not.toContain("api.cursor.com");
        expect(url).not.toContain(key);
        return json({ merged: true });
      },
    });
    expect(merged.ok).toBe(true);
    expect(calls).toEqual(["PUT https://api.github.com/repos/acme/app/pulls/12/merge"]);
    const blocked = await mergePullRequest({
      prUrl: "https://github.com/acme/app/pull/12",
      token: "github-token",
      approved: false,
      fetchImpl: async () => { throw new Error("fetch should not run"); },
    });
    expect(blocked.ok).toBe(false);
  });

  it("follows the active agent and refuses a cloud launch without a repository", async () => {
    expect(cursorIntent("tell the cursor agent to use tabs", agentId)).toMatchObject({ kind: "follow", id: agentId });
    expect(cursorIntent("use cursor on https://github.com/acme/app", "")).toMatchObject({ kind: "launch", repo: "https://github.com/acme/app" });
    expect(cursorIntent("use cursor on the readme", "")).toEqual({ kind: "need-repo" });
    expect(asksToMerge("add a merge function")).toBe(false);
    const started: string[] = [];
    const reply = await runCursorTurn({
      key,
      text: "tell the cursor agent to use tabs",
      active: { id: agentId, name: "Add a README", prUrl: "" },
      fetchImpl: async (url, init) => {
        expect(String(init?.body)).not.toContain(key);
        expect(url).toContain(`/v1/agents/${agentId}/runs`);
        return json({ run: { id: runId, status: "RUNNING" } });
      },
      approveMerge: async () => false,
      githubToken: async () => "",
      onStarted: (watch) => started.push(watch.agent.id),
    });
    expect(reply).toMatch(/Sent that to Cursor/);
    expect(started).toEqual([agentId]);
    const missing = await runCursorTurn({
      key,
      text: "use cursor on the readme",
      active: null,
      fetchImpl: async () => { throw new Error("fetch should not run"); },
      approveMerge: async () => false,
      githubToken: async () => "",
      onStarted: () => undefined,
    });
    expect(missing).toMatch(/repository URL/);
  });

  it("keeps the saved agent id free of secrets", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cursor-session-"));
    writeCursorSession(dir, { id: agentId, name: "Add a README", prUrl: "https://user:pass@github.com/acme/app/pull/5" });
    const raw = readFileSync(path.join(dir, "cursor-session.json"), "utf8");
    expect(raw).not.toContain(key);
    expect(raw).not.toContain("pass");
    expect(readCursorSession(dir)).toEqual({ id: agentId, name: "Add a README", prUrl: "" });
    writeCursorSession(dir, { id: "nope", name: key, prUrl: "" });
    expect(readCursorSession(dir)?.id).toBe(agentId);
  });

  it("reads an assistant stream without tool arguments", () => {
    const first = parseSseChunk(`event: assistant\ndata: {"text":"Hi"}\n\ndata: {"text":" there"}`);
    expect(first.events.map((item) => item.event)).toEqual(["assistant"]);
    expect(first.rest).toContain("there");
    const watch: CursorWatch = assembleWatch({
      id: agentId,
      name: "Add a README",
      status: "ACTIVE",
      url: `https://cursor.com/agents/${agentId}`,
      latestRunId: runId,
      repoUrl: "https://github.com/acme/app",
    }, [{ id: runId, status: "RUNNING", text: "" }], "");
    const next = applyStreamEvent(watch, "tool_call", JSON.stringify({ name: "read_file", status: "running", args: { token: key } }));
    expect(next.turns[0]?.text).toContain("read_file");
    expect(next.turns[0]?.text).not.toContain(key);
  });
});
