import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createClaudeWarm, type WarmChild } from "../src/hermes/claude-warm";
import { claudeModelForCli, noteClaudeModel, readResolvedClaudeModels } from "../src/hermes/claude-model";
import { saveRoutine } from "../src/hermes/routines";
import { createDesk } from "../src/hermes/service";
import { loadSettings } from "../src/hermes/settings";
import { sharedMemoryBlock } from "../src/hermes/shared-memory";
import { ClaudeStreamParser, CodexStreamParser } from "../src/hermes/stream-parse";
import { readSubscriptionSession, type CliRequest, type CliResult } from "../src/hermes/subscription-cli";
import { trimMemoryLines } from "../src/hermes/memory-trim";
import type { ModelAvailability } from "../src/shared/models";
import type { SharedFact } from "../src/shared/types";

const SECRET = "sk-ant-testkeyvalue";

const models: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-5-5", "claude-opus-4-6"],
  chatgpt: true,
  chatgptModels: ["gpt-4.1"],
  grok: false,
  grokModels: [],
  nous: false,
  ollama: false,
  ollamaModels: [],
};

function stream(text: string, sessionId = "session-1234"): string {
  return [
    JSON.stringify({ type: "system", subtype: "init", session_id: sessionId }),
    JSON.stringify({ type: "result", subtype: "success", result: text, session_id: sessionId, is_error: false }),
  ].join("\n");
}

function deskWith(run: (request: CliRequest) => Promise<CliResult>) {
  const data = mkdtempSync(path.join(tmpdir(), "mybot-p2-"));
  const calls: CliRequest[] = [];
  const desk = createDesk({
    dataDir: data,
    env: { HERMES_HOME: path.join(data, "missing-hermes") },
    modelAvailability: async () => models,
    readKey: async () => null,
    readOpenAIKey: async () => null,
    runCli: async (request) => {
      calls.push(request);
      return run(request);
    },
  });
  return { desk, calls, data };
}

async function take(desk: ReturnType<typeof createDesk>, text: string) {
  const events = [];
  for await (const event of desk.streamChat("my-bot", text, [])) events.push(event);
  return events;
}

describe("Claude 5.5 on the subscription CLI", () => {
  it("follows the cached CLI model and leaves an explicit older id unchanged", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-model-"));
    expect(claudeModelForCli("claude-opus-5-5", null)).toBe("claude-opus-5-5");
    expect(claudeModelForCli("claude-opus-4-6", null)).toBe("claude-opus-4-6");
    noteClaudeModel(dir, "claude-opus-5-5", "claude-opus-4-6");
    const saved = readResolvedClaudeModels(dir);
    expect(saved?.opus).toBe("claude-opus-4-6");
    expect(claudeModelForCli("", saved)).toBe("claude-opus-4-6");
    expect(claudeModelForCli("claude-sonnet-4-6", saved)).toBe("claude-sonnet-4-6");
  });

  it("migrates only the old default and keeps an explicit model and Standard access", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-migrate-"));
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({
      schema: 2,
      claudeModel: "claude-opus-4-6",
      brainAccess: "standard",
    }));
    const migrated = loadSettings(dir);
    expect(migrated.claudeModel).toBe("");
    expect(migrated.brainAccess).toBe("standard");
    expect(migrated.schema).toBe(3);
    expect(migrated.fastMyBot).toBe(true);
    expect(migrated.sendAllMemory).toBe(false);
    expect(migrated.keepClaudeWarm).toBe(false);
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 2, claudeModel: "claude-sonnet-4-6", brainAccess: "standard" }));
    expect(loadSettings(dir).claudeModel).toBe("claude-sonnet-4-6");
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 3, claudeModel: "claude-opus-4-6", brainAccess: "readonly" }));
    const kept = loadSettings(dir);
    expect(kept.claudeModel).toBe("claude-opus-4-6");
    expect(kept.brainAccess).toBe("readonly");
  });

  it("falls back once when the CLI rejects the 5.5 model and retries without a rejected partial flag", async () => {
    const seen: string[][] = [];
    const { desk, data } = deskWith(async (request) => {
      seen.push(request.args);
      const joined = request.args.join(" ");
      if (joined.includes("--include-partial-messages")) {
        return { code: 1, stdout: "", stderr: "unknown option --include-partial-messages" };
      }
      if (joined.includes("--model claude-opus-5-5")) {
        return { code: 1, stdout: "", stderr: "unknown model claude-opus-5-5" };
      }
      return { code: 0, stdout: stream("Hello from the subscription"), stderr: "" };
    });
    const events = await take(desk, "what time is it");
    expect(events.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(seen.some((args) => args.includes("--include-partial-messages"))).toBe(true);
    expect(seen.some((args) => args.includes("claude-opus-4-6") && !args.includes("--include-partial-messages"))).toBe(true);
    expect(readResolvedClaudeModels(data)?.opus).toBe("claude-opus-4-6");
    expect(JSON.parse(readFileSync(path.join(data, "claude-cli.json"), "utf8")).includePartial).toBe(false);
  });
});

describe("streaming replies", () => {
  it("reads Claude text deltas and ignores thinking and tool deltas", () => {
    const parser = new ClaudeStreamParser();
    const first = parser.feed('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}}\n');
    expect(first).toBe("Hello");
    const ignored = parser.feed([
      JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "secret thought" } } }),
      JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "input_json_delta", partial_json: "{\"a\":1}" } } }),
    ].join("\n") + "\n");
    expect(ignored).toBeNull();
    const held = "Hel";
    expect(parser.feed('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":" ')).toBeNull();
    expect(parser.feed(`${held}"}}}\n`)).toBe("Hello Hel");
  });

  it("accumulates Codex agent messages from item.completed rows", () => {
    const parser = new CodexStreamParser();
    const first = parser.feed(`${JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "One" } })}\n`);
    expect(first).toBe("One");
    const second = parser.feed(`${JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Two" } })}\n`);
    expect(second).toBe("One\nTwo");
    expect(parser.feed(`${JSON.stringify({ type: "item.completed", item: { type: "command_execution", text: "skip" } })}\n`)).toBeNull();
  });

  it("streams a redacted cumulative reply and lets the final result replace it", async () => {
    const { desk } = deskWith(async (request) => {
      request.onStdout?.(`${JSON.stringify({
        type: "stream_event",
        event: { type: "content_block_delta", delta: { type: "text_delta", text: `Hello ${SECRET}` } },
      })}\n`);
      return { code: 0, stdout: stream("Hello [redacted]"), stderr: "" };
    });
    const events = await take(desk, "what time is it");
    const deltas = events.filter((event) => event.type === "delta");
    expect(deltas.length).toBeGreaterThan(0);
    expect(deltas.every((event) => event.type === "delta" && !event.text.includes("sk-ant-"))).toBe(true);
    expect(events.some((event) => event.type === "done" && event.text === "Hello [redacted]")).toBe(true);
    expect(JSON.stringify(events)).not.toContain(SECRET);
  });
});

describe("one call for a plain Elevate OS message", () => {
  it("answers a plain question in one call and plans a tool, a routine, and a skill", async () => {
    const prompts: string[] = [];
    const { desk, calls, data } = deskWith(async (request) => {
      prompts.push(request.input);
      return { code: 0, stdout: stream("Ready."), stderr: "" };
    });
    desk.addCapability({ name: "Notesbot", kind: "task", invoke: "cli", target: "notesbot" });
    saveRoutine(data, "my-bot", { name: "Morning", match: "morning lamp", prompt: "Turn the lamp on." });
    const plain = await take(desk, "what time is it");
    expect(plain.some((event) => event.type === "done" && event.text === "Ready.")).toBe(true);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain("return JSON only");
    expect(calls[0]?.args).not.toContain("--no-session-persistence");
    expect(readSubscriptionSession(data, "my-bot:claude")).toBe("session-1234");

    const planned = await take(desk, "use notesbot");
    expect(planned.some((event) => event.type === "done")).toBe(true);
    expect(prompts.at(-1)).toContain("return JSON only");
    expect(calls.at(-1)?.args).toContain("--no-session-persistence");
    expect(calls.at(-1)?.args).not.toContain("--resume");

    const routine = await take(desk, "morning lamp");
    expect(routine.some((event) => event.type === "done")).toBe(true);
    expect(prompts.at(-1)).toContain("return JSON only");

    const skill = await take(desk, "use the skill");
    expect(skill.some((event) => event.type === "done")).toBe(true);
    expect(prompts.at(-1)).toContain("return JSON only");
    expect(readSubscriptionSession(data, "my-bot:claude:plan")).toBeNull();
  });

  it("keeps the planner off the resumed chat and skips its deltas", async () => {
    const { desk, calls, data } = deskWith(async (request) => {
      request.onStdout?.(`${JSON.stringify({
        type: "stream_event",
        event: { type: "content_block_delta", delta: { type: "text_delta", text: "planning" } },
      })}\n`);
      return { code: 0, stdout: stream("Four."), stderr: "" };
    });
    desk.updateSettings({ fastMyBot: false });
    const events = await take(desk, "what time is it");
    expect(events.some((event) => event.type === "delta")).toBe(false);
    expect(events.some((event) => event.type === "done" && event.text === "Four.")).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toContain("--no-session-persistence");
    expect(readSubscriptionSession(data, "my-bot:claude")).toBeNull();
  });
});

describe("trimmed memory", () => {
  it("keeps a short block byte-identical and caps a long one", () => {
    const short: SharedFact[] = [{ id: "1", text: "ship the readme", updatedAt: "t" }];
    const exact = "Shared memory, the same for every bot:\n- ship the readme";
    expect(sharedMemoryBlock(short)).toBe(exact);
    expect(sharedMemoryBlock(short, { all: true })).toBe(exact);
    expect(sharedMemoryBlock(short, { query: "readme" })).toBe(exact);

    const pad = (text: string) => text.padEnd(170, " x");
    const facts: SharedFact[] = [
      { id: "0", text: pad("elephants remember the water hole"), updatedAt: "t" },
      { id: "1", text: pad("unrelated office supplies list"), updatedAt: "t" },
      ...Array.from({ length: 10 }, (_, index) => ({
        id: String(index + 2),
        text: pad(`note ${index + 2} daily log`),
        updatedAt: "t",
      })),
    ];
    const all = sharedMemoryBlock(facts, { all: true });
    const trimmed = sharedMemoryBlock(facts, { query: "elephants water" });
    expect(all).toBe(`Shared memory, the same for every bot:\n${facts.map((fact) => `- ${fact.text}`).join("\n")}`);
    expect(trimmed.length).toBeLessThanOrEqual(2000);
    expect(trimmed).toContain("elephants remember the water hole");
    expect(trimmed).toContain("note 11 daily log");
    expect(trimmed).toContain("more facts not shown");
    expect(trimmed).not.toContain("unrelated office supplies");
    const lines = ["oldest fact", "newest fact"];
    expect(trimMemoryLines(lines, "newest", 2000)).toBe("oldest fact\nnewest fact");
  });
});

describe("warm Claude process", () => {
  function scripted(chunks: string[]): { child: WarmChild; writes: string[] } {
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const writes: string[] = [];
    const child = Object.assign(new EventEmitter(), {
      stdout,
      stderr,
      stdin: {
        write(line: string) {
          writes.push(line);
          if (!chunks.length) {
            queueMicrotask(() => child.emit("exit", 1));
            return;
          }
          for (const chunk of chunks) stdout.emit("data", chunk);
        },
      },
      kill() {
        child.killed = true;
      },
      killed: false,
    }) as WarmChild & { killed: boolean };
    return { child, writes };
  }

  it("reuses one process, returns the result, and falls back when the process exits", async () => {
    const transcript = [
      `${JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Warm hello" } } })}\n`,
      `${JSON.stringify({ type: "result", result: "Warm hello", session_id: "warm-session-1" })}\n`,
    ];
    let spawned = 0;
    const args: string[][] = [];
    const warm = createClaudeWarm({
      idleMs: 60_000,
      spawn: (spec) => {
        spawned += 1;
        args.push(spec.args);
        if (spawned === 1) return scripted(transcript).child;
        return scripted([]).child;
      },
    });
    const seen: string[] = [];
    const first = await warm.run({
      slug: "my-bot",
      model: "claude-opus-5-5",
      access: "full",
      prompt: "Hello",
      sessionId: null,
      onText: (text) => seen.push(text),
    });
    expect(first).toEqual({ ok: true, text: "Warm hello", sessionId: "warm-session-1" });
    expect(seen[0]).toBe("Warm hello");
    expect(spawned).toBe(1);
    expect(args[0]?.slice(0, 3)).toEqual(["-p", "--input-format", "stream-json"]);
    const second = await warm.run({
      slug: "my-bot",
      model: "claude-opus-5-5",
      access: "full",
      prompt: "Again",
      sessionId: "warm-session-1",
    });
    expect(second.ok).toBe(true);
    expect(spawned).toBe(1);
    warm.killSlug("my-bot");
    expect(warm.size()).toBe(0);
    const third = await warm.run({
      slug: "my-bot",
      model: "claude-opus-5-5",
      access: "full",
      prompt: "After",
      sessionId: null,
    });
    expect(third).toEqual({ ok: false, fallback: true });
  });
});
