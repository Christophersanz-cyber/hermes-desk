import { describe, expect, it } from "vitest";
import { ANTHROPIC_VERSION, claudeMessages } from "../src/hermes/claude";
import { BRAIN_ORDER, DEFAULT_CLAUDE_MODEL, DEFAULT_SONNET_MODEL, fallbackOrder, pickClaudeModel } from "../src/shared/brain";
import { mayRun, needsPlanner, parsePlan, routeRequest, summarizeInput, wantsConnector } from "../src/shared/planner";
import { BUILTIN_CAPABILITIES, assembleRegistry, connectionFor, customCapability, emptyProbe } from "../src/shared/registry";
import { connectorById, connectorCapability } from "../src/shared/connectors";
import { orchestrate, stripToolPrefix, userFacingFacts } from "../src/hermes/orchestrator";

const tools = assembleRegistry({});

describe("tool registry", () => {
  it("lists each side-rail tool with a kind and a runner", () => {
    const ids = BUILTIN_CAPABILITIES.map((tool) => tool.id);
    expect(ids).toEqual(expect.arrayContaining(["cursor", "claude", "codex", "chatgpt", "grok", "supabase", "vercel", "resend", "tailscale", "nous", "ollama", "hermes", "front-desk", "mail", "search"]));
    expect(BUILTIN_CAPABILITIES.find((tool) => tool.id === "claude")?.command).toBe("claude");
    expect(BUILTIN_CAPABILITIES.find((tool) => tool.id === "codex")?.command).toBe("codex");
    expect(BUILTIN_CAPABILITIES.find((tool) => tool.id === "chatgpt")?.invoke).toBe("webview");
    expect(BUILTIN_CAPABILITIES.find((tool) => tool.id === "chatgpt")?.endpoint).toBe("https://chatgpt.com");
    expect(BUILTIN_CAPABILITIES.find((tool) => tool.id === "grok")?.invoke).toBe("webview");
    expect(BUILTIN_CAPABILITIES.every((tool) => !tool.endpoint.includes("x.ai"))).toBe(true);
    expect(BRAIN_ORDER.join(" ")).not.toMatch(/xai/i);
  });

  it("marks installed programs connected and web views as their own sign-in", () => {
    const probe = { ...emptyProbe(), claudeCli: false, anthropicKey: true, ollama: true, hermes: true, dockerCli: true };
    const listed = assembleRegistry({}).map((tool) => ({ ...tool, connection: connectionFor(tool, probe) }));
    expect(listed.find((tool) => tool.id === "claude")?.connection).toBe("connected");
    expect(listed.find((tool) => tool.id === "ollama")?.connection).toBe("connected");
    expect(listed.find((tool) => tool.id === "docker")?.connection).toBe("connected");
    expect(listed.find((tool) => tool.id === "grok")?.connection).toBe("opens-in-view");
    expect(connectionFor(listed.find((tool) => tool.id === "grok")!, { ...probe, grokCli: true })).toBe("opens-in-view");
    expect(listed.find((tool) => tool.id === "codex")?.connection).toBe("not-connected");
    expect(listed.find((tool) => tool.id === "cursor")?.connection).toBe("not-connected");
    const cursor = listed.find((tool) => tool.id === "cursor")!;
    expect(connectionFor(cursor, { ...probe, cursorKey: true, cursorAgentCli: true })).toBe("not-connected");
    expect(connectionFor(cursor, probe, { github: false, vercel: false, supabase: false, resend: false, imagination: false, cursor: true, t3: false })).toBe("connected");
    expect(listed.find((tool) => tool.id === "chatgpt")?.connection).toBe("opens-in-view");
  });

  it("rejects a custom tool pointed at xAI or a shell command", () => {
    const taken = new Set(tools.map((tool) => tool.id));
    expect(customCapability({ name: "Notes", kind: "task", invoke: "http", target: "https://api.x.ai/v1" }, taken)).toBeNull();
    expect(customCapability({ name: "Notes", kind: "task", invoke: "cli", target: "notes & rm -rf" }, taken)).toBeNull();
    expect(customCapability({ name: "Notes", kind: "task", invoke: "http", target: "https://notes.example/run" }, taken)?.invoke).toBe("http");
  });
});

describe("orchestrator brain", () => {
  it("defaults to Claude Opus 5.5 on the subscription CLI and falls through Nous, ChatGPT, Grok, then Ollama", () => {
    expect(fallbackOrder("claude")).toEqual(["claude", "nous", "chatgpt", "grok", "ollama"]);
    expect(fallbackOrder("nous")).toEqual(["nous", "chatgpt", "grok", "ollama"]);
    expect(fallbackOrder("grok")).toEqual(["grok", "ollama"]);
    expect(DEFAULT_CLAUDE_MODEL).toBe("claude-opus-5-5");
    expect(DEFAULT_SONNET_MODEL).toBe("claude-sonnet-5-5");
    expect(ANTHROPIC_VERSION).toBe("2023-06-01");
    expect(ANTHROPIC_VERSION).not.toBe("2026-10-21");
    expect(pickClaudeModel(DEFAULT_CLAUDE_MODEL, [])).toMatchObject({ id: "claude-opus-5-5", substituted: false });
    expect(pickClaudeModel("claude-opus-4-6", ["claude-opus-4-5", "claude-sonnet-4-6"])).toMatchObject({
      id: "claude-opus-4-5",
      substituted: true,
    });
    expect(pickClaudeModel("claude-opus-4-6", ["claude-opus-4-6", "claude-opus-4-5"])).toMatchObject({
      id: "claude-opus-4-6",
      substituted: false,
    });
  });

  it("sends the current Claude model without sampling parameters or output_config", async () => {
    const seen: { model?: string; temperature?: unknown; output_config?: unknown }[] = [];
    const reply = await claudeMessages({
      key: "test-key",
      model: "claude-opus-5-5",
      prompt: "Plan the steps.",
      fetchImpl: async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        expect(headers["anthropic-version"]).toBe("2023-06-01");
        expect(headers["anthropic-version"]).not.toBe("2026-10-21");
        const body = JSON.parse(String(init?.body)) as { model?: string; temperature?: unknown; output_config?: unknown };
        seen.push(body);
        expect(JSON.stringify(body)).not.toContain("output_config");
        return new Response(JSON.stringify({ model: body.model, content: [{ type: "text", text: "{\"steps\":[],\"direct\":\"Ready.\"}" }] }), { status: 200 });
      },
    });
    expect(reply.ok).toBe(true);
    expect(seen[0]?.model).toBe("claude-opus-4-6");
    expect(seen[0]?.model).not.toBe("claude-opus-5-5");
    expect(seen[0]?.model).not.toBe("claude-sonnet-5-5");
    expect(seen[0]).not.toHaveProperty("temperature");
    expect(seen[0]?.output_config).toBeUndefined();
    expect(JSON.stringify(seen[0])).not.toMatch(/xai/i);
  });
});

describe("planner routing", () => {
  it("chains web search into a Claude edit", () => {
    const plan = routeRequest("search the web for the release notes, summarize them, and ask Claude to edit the repo", tools);
    expect(plan.steps.map((step) => step.toolId)).toEqual(["search", "claude"]);
    expect(plan.steps[1]?.background).toBe(true);
    expect(plan.steps.every((step) => !step.risky)).toBe(true);
  });

  it("sends coding to Codex and chat to the ChatGPT view", () => {
    expect(routeRequest("ask codex to edit the tests", tools).steps.map((step) => step.toolId)).toEqual(["codex"]);
    expect(routeRequest("ask chatgpt what this file does", tools).steps.map((step) => step.toolId)).toEqual(["chatgpt"]);
    expect(tools.find((tool) => tool.id === "chatgpt")?.invoke).toBe("webview");
  });

  it("returns a planner direct answer without a second model roundtrip", async () => {
    const prompts: string[] = [];
    const result = await orchestrate({
      text: "hello there",
      memory: "",
      tools,
      order: ["claude"],
      ask: async (_brain, prompt) => {
        prompts.push(prompt);
        return { ok: true, text: JSON.stringify({ steps: [], direct: "Hello." }), model: "claude-opus-4-6" };
      },
      invoke: async () => "ran",
      approve: async () => false,
      onStep: () => undefined,
      onBackground: () => undefined,
    });
    expect(result.text).toBe("Hello.");
    expect(result.model).toBe("claude-opus-4-6");
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatch(/Use direct when you can answer with no tool/);
  });

  it("does not run a delete, deploy, send, or push until it is approved", async () => {
    const called: string[] = [];
    const plan = parsePlan(JSON.stringify({
      steps: [
        { tool: "supabase", action: "delete", input: "delete the old project" },
        { tool: "vercel", action: "deploy", input: "deploy the site" },
        { tool: "mail", action: "send", input: "send the customer an email" },
        { tool: "claude", action: "push", input: "git push the branch" },
      ],
      direct: "",
    }), tools);
    expect(plan?.steps.every((step) => step.risky && !mayRun(step, false))).toBe(true);
    await orchestrate({
      text: "delete, deploy, send, and git push",
      memory: "",
      tools,
      order: ["claude"],
      ask: async () => ({ ok: true, text: JSON.stringify({ steps: plan?.steps.map((step) => ({ tool: step.toolId, action: step.action, input: step.input })), direct: "" }), model: "claude-opus-5-5" }),
      invoke: async (step) => {
        called.push(step.toolId);
        return "ran";
      },
      approve: async () => false,
      onStep: () => undefined,
      onBackground: () => undefined,
    });
    expect(called).toEqual([]);
  });

  it("returns planner prose in one call when nothing can be parsed and no tool matches", async () => {
    const prompts: string[] = [];
    const result = await orchestrate({
      text: "what time is it",
      memory: "",
      tools,
      order: ["claude"],
      ask: async (_brain, prompt) => {
        prompts.push(prompt);
        return { ok: true, text: "It is noon.", model: "claude-opus-5-5" };
      },
      invoke: async () => "ran",
      approve: async () => false,
      onStep: () => undefined,
      onBackground: () => undefined,
    });
    expect(prompts).toHaveLength(1);
    expect(result.text).toBe("It is noon.");
    expect(result.model).toBe("claude-opus-5-5");
  });

  it("still runs a JSON plan and a direct answer the way it did", async () => {
    let calls = 0;
    const ran: string[] = [];
    const result = await orchestrate({
      text: "search the web for the notes",
      memory: "",
      tools,
      order: ["claude"],
      ask: async () => {
        calls += 1;
        if (calls === 1) {
          return { ok: true, text: JSON.stringify({ steps: [{ tool: "search", action: "search", input: "notes" }], direct: "" }), model: "claude" };
        }
        return { ok: true, text: "Found the notes.", model: "claude" };
      },
      invoke: async (step) => {
        ran.push(step.toolId);
        return "two pages";
      },
      approve: async () => false,
      onStep: () => undefined,
      onBackground: () => undefined,
    });
    expect(ran).toEqual(["search"]);
    expect(calls).toBe(2);
    expect(result.text).toBe("Found the notes.");
  });

  it("plans a custom tool, a routine phrase, and a skill, and skips a plain question", () => {
    const taken = new Set(tools.map((tool) => tool.id));
    const notes = customCapability({ name: "Notesbot", kind: "task", invoke: "cli", target: "notesbot" }, taken);
    const catalog = notes ? [...tools, notes] : tools;
    expect(needsPlanner("what time is it", catalog)).toBe(false);
    expect(needsPlanner("list files", catalog)).toBe(true);
    expect(needsPlanner("please list files", catalog)).toBe(true);
    expect(needsPlanner("use notesbot", catalog)).toBe(true);
    expect(needsPlanner("create a bot named Scout", catalog)).toBe(true);
    expect(needsPlanner("run the skill", catalog)).toBe(true);
    expect(needsPlanner("morning lamp", catalog, ["morning lamp"])).toBe(true);
    expect(needsPlanner("search the web for the notes", catalog)).toBe(true);
  });

  it("keeps secrets out of the timeline summary", () => {
    expect(summarizeInput("token sk-ant-api03-supersecretvalue")).not.toContain("supersecretvalue");
    expect(summarizeInput("token sk-ant-api03-supersecretvalue")).toContain("[redacted]");
  });

  it("answers calendar, mail, and Drive reads in the same turn", () => {
    const gcalendar = connectorCapability(connectorById("gcalendar")!, true)!;
    const gdrive = connectorCapability(connectorById("gdrive")!, true)!;
    const gmail = connectorCapability(connectorById("gmail")!, true)!;
    const catalog = [...tools, gcalendar, gdrive, gmail];
    expect(routeRequest("What's on my calendar for today", catalog).steps[0]).toMatchObject({ toolId: "gcalendar", action: "list", background: false });
    expect(routeRequest("What's in my inbox", catalog).steps[0]).toMatchObject({ toolId: "gmail", background: false });
    expect(routeRequest("Summarize my new mail", catalog).steps[0]).toMatchObject({ toolId: "gmail", background: false });
    expect(routeRequest("What's in my Google Drive", catalog).steps[0]).toMatchObject({ toolId: "gdrive", background: false });
    expect(needsPlanner("Summarize my new mail", catalog)).toBe(true);
  });

  it("answers with the tool result and does not prefix the tool name twice", async () => {
    const gcalendar = connectorCapability(connectorById("gcalendar")!, true)!;
    const catalog = [...tools, gcalendar];
    const agenda = "Google Calendar for today (Saturday, December 26): 2 events.\n- 9:00 AM – 10:00 AM  Site walk";
    const result = await orchestrate({
      text: "What's on my calendar for today",
      memory: "",
      tools: catalog,
      order: ["claude"],
      ask: async (_brain, prompt) => {
        if (prompt.includes("Choose tools") || prompt.includes("JSON only")) {
          return { ok: true, text: JSON.stringify({ steps: [{ tool: "gcalendar", action: "list", input: "today" }], direct: "" }), model: "claude" };
        }
        return { ok: true, text: "I've started fetching your Google Calendar information. The task is currently running.", model: "claude" };
      },
      invoke: async () => agenda,
      approve: async () => true,
      onStep: () => undefined,
      onBackground: () => undefined,
    });
    expect(result.text).toBe(agenda);
    expect(result.text).not.toMatch(/^Google Calendar:\s*Google Calendar/);
    expect(userFacingFacts([`Google Calendar: ${agenda}`])).toBe(agenda);
    expect(stripToolPrefix(`Google Calendar: ${agenda}`, [`Google Calendar: ${agenda}`])).toBe(agenda);
    expect(userFacingFacts(["Google Calendar: denied"])).toBe("Google Calendar: denied");
  });

  it("routes Gmail on any planner brain and waits for Approve before send", async () => {
    const gmail = connectorCapability(connectorById("gmail")!, true)!;
    const catalog = [...tools, gmail];
    const search = routeRequest("search gmail for invoices", catalog);
    expect(search.steps.map((step) => `${step.toolId}:${step.action}`)).toContain("gmail:search");
    expect(search.steps.find((step) => step.toolId === "gmail")?.risky).toBe(false);
    expect(wantsConnector("what's in my inbox", catalog)).toBe(true);
    const send = parsePlan(JSON.stringify({ steps: [{ tool: "gmail", action: "send", input: "to: ada@example.com" }], direct: "" }), catalog);
    expect(send?.steps[0]?.risky).toBe(true);
    expect(mayRun(send!.steps[0], false)).toBe(false);
    for (const brain of ["claude", "chatgpt", "nous"] as const) {
      const invoked: string[] = [];
      await orchestrate({
        text: "search gmail for invoices",
        memory: "",
        tools: catalog,
        order: [brain],
        ask: async () => ({ ok: true, text: JSON.stringify({ steps: [{ tool: "gmail", action: "search", input: "invoices" }], direct: "" }), model: brain }),
        invoke: async (step) => {
          invoked.push(`${step.toolId}:${step.action}`);
          return "Found 1 message.";
        },
        approve: async () => false,
        onStep: () => undefined,
        onBackground: () => undefined,
      });
      expect(invoked).toEqual(["gmail:search"]);
      const sent: string[] = [];
      await orchestrate({
        text: "send gmail to ada@example.com",
        memory: "",
        tools: catalog,
        order: [brain],
        ask: async () => ({ ok: true, text: JSON.stringify({ steps: [{ tool: "gmail", action: "send", input: "to: ada@example.com" }], direct: "" }), model: brain }),
        invoke: async (step) => {
          sent.push(step.toolId);
          return "Sent.";
        },
        approve: async () => false,
        onStep: () => undefined,
        onBackground: () => undefined,
      });
      expect(sent).toEqual([]);
    }
  });
});
