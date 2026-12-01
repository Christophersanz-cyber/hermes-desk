import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import { Companion, type CompanionDesk } from "../src/main/mobile-server";
import { loadSettings, patchSettings } from "../src/hermes/settings";
import { listSkills } from "../src/hermes/skills";
import { matchingRoutines } from "../src/hermes/routines";
import type { CliResult } from "../src/hermes/subscription-cli";
import { DEFAULT_T3, T3_ONLY_ON_ELEVATION } from "../src/shared/t3";
import type { ModelAvailability } from "../src/shared/models";

const models: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-4-6"],
  chatgpt: false,
  chatgptModels: [],
  grok: false,
  grokModels: [],
  nous: false,
  ollama: false,
  ollamaModels: [],
};

const failed: CliResult = { code: 1, stdout: "", stderr: "missing", missing: true };

function stream(text: string): string {
  return [
    JSON.stringify({ type: "system", subtype: "init", session_id: "session-1234" }),
    JSON.stringify({ type: "result", subtype: "success", result: text, session_id: "session-1234", is_error: false }),
  ].join("\n");
}

function deskDir(): string {
  return mkdtempSync(path.join(tmpdir(), "t3-desk-"));
}

describe("T3 on the Oracle node and beside the old routes", () => {
  it("omits T3 and answers a direct step without spawning it", async () => {
    const source = readFileSync("src/main/headless.ts", "utf8");
    expect(source.includes("t3-client")).toBe(false);
    expect(source.includes("t3-host")).toBe(false);
    expect(source.includes("options.t3")).toBe(false);
    const data = deskDir();
    const spawned: string[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: async () => models,
      runCli: async (request) => {
        spawned.push(request.file);
        return failed;
      },
    });
    const listed = desk.capabilities().find((tool) => tool.id === "t3");
    expect(listed?.enabled).toBe(false);
    expect(await desk.externalCall("t3", "edit the repo")).toBe(T3_ONLY_ON_ELEVATION);
    expect(spawned.some((file) => file.toLowerCase().includes("t3"))).toBe(false);
  });

  it("plans one T3 task when connected and the old Claude task when it is not", async () => {
    const connected = deskDir();
    const runs: string[] = [];
    const withT3 = createDesk({
      dataDir: connected,
      env: { HERMES_HOME: path.join(connected, "missing-hermes") },
      modelAvailability: async () => models,
      runCli: async () => failed,
      t3: {
        status: async () => ({
          state: "connected",
          reason: "ok",
          detail: "T3 Code 0.1.13 on this computer",
          origin: "http://127.0.0.1:3773",
          serverVersion: "0.1.13",
          appRunning: true,
          cliFound: true,
          tokenSaved: true,
          projects: [],
          models: [],
        }),
        run: async () => {
          runs.push("t3");
          return "Added the comment.";
        },
      },
    });
    withT3.updateSettings({ fallback: { enabled: false, order: ["claude"] } });
    const first: string[] = [];
    for await (const event of withT3.streamChat("my-bot", "edit the repo", [])) first.push(event.type);
    const t3Tasks = withT3.tasks().filter((task) => task.tool === "T3 Code");
    expect(t3Tasks).toHaveLength(1);
    expect(withT3.tasks().some((task) => task.tool === "Claude Code")).toBe(false);
    expect(first).toContain("done");

    const plain = deskDir();
    const without = createDesk({
      dataDir: plain,
      env: { HERMES_HOME: path.join(plain, "missing-hermes") },
      modelAvailability: async () => models,
      runCli: async () => failed,
    });
    without.updateSettings({ fallback: { enabled: false, order: ["claude"] } });
    for await (const event of without.streamChat("my-bot", "edit the repo", [])) void event;
    const claude = without.tasks().filter((task) => task.tool === "Claude Code");
    expect(claude).toHaveLength(1);
    expect(without.tasks().some((task) => task.tool === "T3 Code")).toBe(false);
    for (let n = 0; n < 20 && without.tasks().some((task) => task.tool === "Claude Code" && task.status === "running"); n += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  });

  it("loads a 0.11 settings file, leaves message files alone, and still runs a custom tool, a routine and a skill", async () => {
    const data = deskDir();
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({ schema: 1, brain: "claude" }));
    const loaded = loadSettings(data, { HERMES_HOME: path.join(data, "missing-hermes") });
    expect(loaded.t3).toEqual(DEFAULT_T3);
    const patched = patchSettings(loaded, { t3: { ...DEFAULT_T3, autoHandoff: false } });
    expect(patched.t3?.autoHandoff).toBe(false);

    const messagesDir = path.join(data, "messages");
    mkdirSync(messagesDir);
    const messageFile = path.join(messagesDir, "my-bot.json");
    const original = "[\n  {\"id\":\"m1\",\"role\":\"user\",\"text\":\"leave this file\",\"createdAt\":\"2026-11-01T00:00:00.000Z\",\"parentId\":null,\"attachments\":[],\"reactions\":[]}\n]\n";
    writeFileSync(messageFile, original);
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: async () => models,
      runCli: async (request) => {
        const prompt = request.input;
        if (prompt.includes("return JSON only")) {
          return { code: 0, stdout: stream("{\"steps\":[{\"tool\":\"lamp\",\"action\":\"ask\",\"input\":\"glow\"}],\"direct\":\"\"}"), stderr: "" };
        }
        return { code: 0, stdout: stream("Lamp ran."), stderr: "" };
      },
    });
    expect(readFileSync(messageFile, "utf8")).toBe(original);
    desk.updateSettings({
      fallback: { enabled: false, order: ["claude"] },
      customCapabilities: [{ id: "lamp", name: "Lamp", kind: "task", invoke: "cli", command: "echo", endpoint: "", risks: [] }],
    });
    const routine = desk.saveRoutine("my-bot", { name: "Lamp check", match: "lamp glow", prompt: "Look at the lamp." });
    expect(matchingRoutines([routine], "lamp glow").map((item) => item.name)).toEqual(["Lamp check"]);
    const profile = mkdtempSync(path.join(tmpdir(), "t3-skill-"));
    const skillDir = path.join(profile, "skills", "lamp-notes");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: lamp-notes\ndescription: Notes for the lamp.\n---\n\n# Lamp\n");
    expect(listSkills(profile).skills.map((skill) => skill.name)).toContain("lamp-notes");
    const events: string[] = [];
    for await (const event of desk.streamChat("my-bot", "lamp glow", [])) events.push(event.type);
    expect(events).toContain("done");
    const task = desk.tasks().find((item) => item.tool === "Lamp");
    expect(task).toBeTruthy();
    for (let n = 0; n < 20 && desk.tasks().find((item) => item.tool === "Lamp")?.status === "running"; n += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const finished = desk.tasks().find((item) => item.tool === "Lamp");
    expect(finished?.logs.join("\n")).toContain("glow");
    const kept = JSON.parse(readFileSync(messageFile, "utf8")) as { id?: string; text?: string }[];
    expect(kept.some((message) => message.id === "m1" && message.text === "leave this file")).toBe(true);
  });

  it("keeps the desktop tile off the phone tool list", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "t3-phone-"));
    const companion = new Companion({
      dataDir: dir,
      staticDir: path.resolve("mobile"),
      version: "0.12.0",
      accountName: () => "Christopher",
      tools: () => [
        { id: "notes", name: "Notes", url: "https://notes.example.com", icon: "N", iconData: null },
        { id: "t3code", name: "T3 Code", url: "https://t3.example.com", icon: "T3", iconData: null, desktopOnly: true },
        { id: "local", name: "Local", url: "http://127.0.0.1", icon: "L", iconData: null },
      ],
      desk: {
        listBots: () => [],
        messages: () => [],
        markRead: () => undefined,
        streamChat: async function* () { yield { type: "done" as const, text: "ok" }; },
        stop: () => undefined,
        answerApproval: () => false,
        skills: () => ({ skills: [], configError: null, protected: false }),
        readSkill: () => ({ text: "", binary: false }),
        saveSkill: () => ({ ok: true, errors: [], backups: [] }),
        saveHelper: () => ({ ok: true, errors: [], backups: [] }),
        chatModel: () => ({ mode: "auto", provider: null, model: null }),
        setChatModel: (_slug, choice) => choice,
        modelCatalog: () => [],
      } as CompanionDesk,
    });
    await companion.setEnabled(true);
    try {
      const port = companion.status().port;
      await companion.openPairing(`http://127.0.0.1:${port}/`);
      const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
      const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const token = String((await pair.json() as { token?: string }).token ?? "");
      const listed = await fetch(`http://127.0.0.1:${port}/api/tools`, { headers: { authorization: `Bearer ${token}` } });
      const body = await listed.json() as { tools: { id: string; name: string; url: string; icon: string; iconData: string | null }[] };
      expect(listed.status).toBe(200);
      expect(body.tools.map((tool) => tool.id)).toEqual(["notes"]);
      expect(Object.keys(body.tools[0]).sort()).toEqual(["icon", "iconData", "id", "name", "url"]);
      expect(JSON.stringify(body)).not.toContain("t3code");
    } finally {
      await companion.setEnabled(false);
    }
  });

  it("does not mention the phone-app command word anywhere in src", () => {
    const needle = ["gar", "age"].join("");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === "node_modules" || name === "dist" || name === "release") continue;
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx|js|md|kts|json)$/.test(name)) continue;
        if (readFileSync(full, "utf8").toLowerCase().includes(needle)) hits.push(full);
      }
    };
    walk("src");
    expect(hits).toEqual([]);
  });
});
