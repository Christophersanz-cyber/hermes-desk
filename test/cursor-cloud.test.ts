import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { agentIdOk, cursorCommand, cursorIntent, wantsCursorCloud } from "../src/shared/cursor";
import { CursorRequestError, createCursorAgent, cursorAccount, followCursorAgent, listCursorAgents, mergePullRequest, runCursorTurn, stopCursorAgent, watchCursorAgent } from "../src/hermes/cursor-cloud";
import { readCursorSession, writeCursorSession } from "../src/hermes/cursor-session";
import { outgoingMail } from "../src/shared/outgoing";
import { reviewDecision } from "../src/shared/review";

const agentId = "bc_abc123";
const key = "super-cursor-key";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function agent(status: string) {
  return {
    id: agentId,
    name: "Add a README",
    status,
    summary: status === "FINISHED" ? "Added the README." : "",
    source: { repository: "https://github.com/acme/app", ref: "main" },
    target: {
      branchName: "cursor/add-readme",
      url: `https://cursor.com/agents/${agentId}`,
      prUrl: status === "FINISHED" ? "https://github.com/acme/app/pull/12" : "",
    },
    createdAt: "2026-11-26T12:00:00.000Z",
  };
}

describe("Cursor cloud agents", () => {
  it("launches on the v0 endpoint with Basic auth and hides the key", async () => {
    const calls: { url: string; auth: string; body: string }[] = [];
    const started = await createCursorAgent({
      key,
      prompt: "Add a README",
      repo: "https://github.com/acme/app",
      ref: "main",
      fetchImpl: async (url, init) => {
        const headers = init?.headers as Record<string, string>;
        calls.push({ url, auth: headers.authorization, body: String(init?.body ?? "") });
        return json(agent("CREATING"));
      },
    });
    expect(started.agent.id).toBe(agentId);
    expect(started.agent.branch).toBe("cursor/add-readme");
    expect(started.agent.repoUrl).toBe("https://github.com/acme/app");
    expect(calls[0]?.auth).toBe(`Basic ${Buffer.from(`${key}:`).toString("base64")}`);
    expect(calls[0]?.auth).not.toContain("Bearer");
    expect(calls[0]?.url).toBe("https://api.cursor.com/v0/agents");
    expect(calls[0]?.url).not.toContain(key);
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      prompt: { text: "Add a README" },
      source: { repository: "https://github.com/acme/app", ref: "main" },
      target: { autoCreatePr: true },
    });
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

  it("sends a follow-up to the v0 followup endpoint", async () => {
    const calls: { url: string; body: string }[] = [];
    const turn = await followCursorAgent({
      key,
      id: agentId,
      prompt: "Use tabs.",
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: String(init?.body ?? "") });
        return json({ id: agentId });
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`https://api.cursor.com/v0/agents/${agentId}/followup`);
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({ prompt: { text: "Use tabs." } });
    expect(calls[0]?.body).not.toContain("delivery");
    expect(calls[0]?.body).not.toContain(key);
    expect(turn?.status).toBe("RUNNING");
  });

  it("stops a running agent", async () => {
    const calls: string[] = [];
    const stopped = await stopCursorAgent({
      key,
      id: agentId,
      fetchImpl: async (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        return json(agent("FINISHED"));
      },
    });
    expect(calls[0]).toBe(`POST https://api.cursor.com/v0/agents/${agentId}/stop`);
    expect(calls[1]).toContain(`/v0/agents/${agentId}`);
    expect(stopped.status).toBe("FINISHED");
    expect(stopped.prUrl).toBe("https://github.com/acme/app/pull/12");
  });

  it("polls status and posts one finish update", async () => {
    let agents = 0;
    const seen: string[] = [];
    let finished = 0;
    const watch = await watchCursorAgent({
      key,
      id: agentId,
      polls: 3,
      intervalMs: 0,
      fetchImpl: async (url) => {
        expect(url).not.toContain("/v1/");
        expect(url).not.toContain("/stream");
        expect(url).not.toContain(key);
        if (url.endsWith("/conversation")) {
          return json({
            id: agentId,
            messages: [
              { id: "user-1", type: "user_message", text: "Add a README" },
              { id: "assistant-1", type: "assistant_message", text: agents < 3 ? "" : "Added README." },
            ],
          });
        }
        agents += 1;
        return json(agent(agents < 3 ? "RUNNING" : "FINISHED"));
      },
      onUpdate: (next) => {
        seen.push(`${next.agent.status}:${next.turns.map((turn) => turn.text).join(" ")}`);
      },
      onFinished: () => { finished += 1; },
    });
    expect(seen[0]).toContain("RUNNING");
    expect(seen.some((text) => text.includes("Added README."))).toBe(true);
    expect(seen.join("\n")).not.toContain(key);
    expect(watch.prUrl).toBe("https://github.com/acme/app/pull/12");
    expect(watch.agent.branch).toBe("cursor/add-readme");
    expect(watch.finished).toBe(true);
    expect(finished).toBe(1);
  });

  it("reads the signed-in key name from /v0/me and never the key", async () => {
    const account = await cursorAccount(key, async (url, init) => {
      expect(url).toBe("https://api.cursor.com/v0/me");
      const headers = init?.headers as Record<string, string>;
      expect(headers.authorization.startsWith("Basic ")).toBe(true);
      expect(url).not.toContain(key);
      return json({ apiKeyName: "Laptop", createdAt: "2026-01-01T00:00:00.000Z", userEmail: "owner@example.com" });
    });
    expect(account).toEqual({ connected: true, name: "Laptop", email: "owner@example.com" });
    const missing = await cursorAccount("", async () => { throw new Error("should not be called"); });
    expect(missing.connected).toBe(false);
    const rejected = await cursorAccount(key, async () => json({ error: key }, 401));
    expect(rejected.connected).toBe(false);
    expect(JSON.stringify(rejected)).not.toContain(key);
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
    expect(denied.text).toMatch(/not merged/i);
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
  });

  it("understands list, read, watch, follow, launch, and stop", async () => {
    expect(agentIdOk("bc_abc123")).toBe(true);
    expect(agentIdOk("bc-00000000-0000-0000-0000-000000000001")).toBe(true);
    expect(cursorCommand("list my cursor cloud agents")).toEqual({ kind: "list" });
    expect(cursorCommand("read the conversation for bc_abc123")).toMatchObject({ kind: "read", id: agentId });
    expect(cursorCommand("watch the cloud agent")).toMatchObject({ kind: "need-id", action: "watch" });
    expect(cursorCommand("stop bc_abc123")).toMatchObject({ kind: "stop", id: agentId });
    expect(cursorCommand("launch a cursor cloud agent on https://github.com/acme/app")).toMatchObject({ kind: "launch", repo: "https://github.com/acme/app" });
    expect(cursorIntent("tell the cursor agent to use tabs", agentId)).toMatchObject({ kind: "follow", id: agentId });
    expect(cursorIntent("use cursor on https://github.com/acme/app", "")).toMatchObject({ kind: "launch", repo: "https://github.com/acme/app" });
    expect(wantsCursorCloud("list my cursor cloud agents")).toBe(true);
    expect(wantsCursorCloud("hello")).toBe(false);
    const started: string[] = [];
    const reply = await runCursorTurn({
      key,
      text: "tell the cursor agent to use tabs",
      active: { id: agentId, name: "Add a README", prUrl: "" },
      fetchImpl: async (url, init) => {
        expect(String(init?.body ?? "")).not.toContain(key);
        if (String(url).endsWith("/followup")) return json({ id: agentId });
        return json(agent("RUNNING"));
      },
      approveMerge: async () => false,
      githubToken: async () => "",
      onStarted: (watch) => started.push(watch.agent.id),
    });
    expect(reply.text).toMatch(/Sent that to Cursor/);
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
    expect(missing.text).toMatch(/repository URL/);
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

  it("holds an outgoing mail draft and lets an allow rule skip only the whole command", () => {
    expect(outgoingMail("search my email for the invoice")).toBeNull();
    expect(outgoingMail("send an email to ada@example.com subject Lunch saying I will be late")).toMatchObject({
      recipients: "ada@example.com",
      subject: "Lunch",
      state: "pending",
    });
    expect(reviewDecision("allow search the web", { name: "Web search", action: "search", input: "search the web for news" })).toBe("default");
    expect(reviewDecision("allow search the web for news", { name: "Web search", action: "search", input: "search the web for news" })).toBe("allow");
    expect(reviewDecision("allow rm", { name: "Shell", action: "run", input: "rm -rf /tmp/cache" })).toBe("default");
    expect(reviewDecision("ask delete\nallow delete the cache", { name: "Files", action: "delete", input: "delete the cache" })).toBe("ask");
    expect(reviewDecision("", { name: "Files", action: "delete", input: "delete the cache" })).toBe("default");
  });
});
