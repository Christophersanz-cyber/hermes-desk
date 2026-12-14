import { mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import { defaultSettings, loadSettings, patchSettings, SETTINGS_SCHEMA } from "../src/hermes/settings";
import type { Runner } from "../src/hermes/runner";
import { BOT_COLOR_PALETTE, botColor, botColorHash, cleanBotColor, defaultBotColor, MAIN_BOT_COLOR } from "../src/shared/bot-color";

const runner: Runner = { async run() { return { code: 0, stdout: "", stderr: "" }; } };

function fixture(settings?: (home: string) => Record<string, unknown>) {
  const root = mkdtempSync(path.join(tmpdir(), "mybot-color-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  for (const slug of ["mail", "scout"]) {
    mkdirSync(path.join(home, "profiles", slug, "memories"), { recursive: true });
    writeFileSync(path.join(home, "profiles", slug, "SOUL.md"), `${slug}\n`);
    writeFileSync(path.join(home, "profiles", slug, "memories", "MEMORY.md"), `Remember ${slug}.\n`);
  }
  mkdirSync(path.join(data, "messages"), { recursive: true });
  const chat = JSON.stringify([{ id: "1", role: "assistant", text: "Hello from Scout", createdAt: "2026-01-01T00:00:00.000Z", parentId: null, attachments: [], reactions: [] }]);
  writeFileSync(path.join(data, "messages", "scout.json"), chat);
  if (settings) writeFileSync(path.join(data, "settings.json"), JSON.stringify(settings(home), null, 2));
  return { root, home, data };
}

function snapshot(file: string) {
  return { text: readFileSync(file, "utf8"), mtime: statSync(file).mtimeMs };
}

describe("bot colours", () => {
  it("cleans colours and picks a stable default per bot", () => {
    expect(cleanBotColor("#3da5ff")).toBe("#3DA5FF");
    expect(cleanBotColor("3DA5FF")).toBe("#3DA5FF");
    for (const bad of ["#3da5f", "#GGGGGG", "red", "", null, 12, "#3da5ff00", "javascript:alert(1)"]) expect(cleanBotColor(bad)).toBeNull();
    expect(defaultBotColor("my-bot")).toBe(MAIN_BOT_COLOR);
    expect(defaultBotColor("hermes")).toBe(MAIN_BOT_COLOR);
    expect(defaultBotColor("mail")).toBe(defaultBotColor("MAIL"));
    // Pinned values: the Android app (BotColorsTest.kt) and mobile/app.js use the same rule.
    expect(botColorHash("hermes")).toBe(202272);
    expect(botColorHash("mail")).toBe(343790);
    expect(defaultBotColor("mail")).toBe("#FBBF24");
    expect(defaultBotColor("scout")).toBe("#FB923C");
    expect(defaultBotColor("builder")).toBe("#A78BFA");
    expect(BOT_COLOR_PALETTE).toContain(defaultBotColor("anything-else"));
    expect(botColor("mail", "#123456")).toBe("#123456");
    expect(botColor("mail", "nope")).toBe("#FBBF24");
  });

  it("only writes a colour that is valid, and null goes back to the default", () => {
    const base = defaultSettings();
    const saved = patchSettings(base, { bots: { mail: { color: "#a78bfa" } } });
    expect(saved.bots.mail.color).toBe("#A78BFA");
    expect(patchSettings(saved, { bots: { mail: { color: "nonsense" } } }).bots.mail.color).toBe("#A78BFA");
    expect(patchSettings(saved, { bots: { mail: { color: null } } }).bots.mail).not.toHaveProperty("color");
    // A patch about something else keeps the colour (and an older client's merge keeps unknown fields).
    expect(patchSettings(saved, { bots: { mail: { notifications: false } } }).bots.mail.color).toBe("#A78BFA");
  });

  it("saves a picked colour through setAppearance and shows it in the bot list", () => {
    const { home, data } = fixture();
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner });
    expect(desk.listBots().find((bot) => bot.slug === "mail")?.color).toBe("#FBBF24");
    expect(desk.listBots().find((bot) => bot.slug === "my-bot")?.color).toBe(MAIN_BOT_COLOR);
    desk.setAppearance("mail", { color: "#2dd4bf" });
    expect(desk.listBots().find((bot) => bot.slug === "mail")?.color).toBe("#2DD4BF");
    expect(JSON.parse(readFileSync(path.join(data, "settings.json"), "utf8")).bots.mail.color).toBe("#2DD4BF");
    expect(() => desk.setAppearance("mail", { color: "#12345" })).toThrow(/#3DA5FF/);
    expect(desk.listBots().find((bot) => bot.slug === "mail")?.color).toBe("#2DD4BF");
    // It survives a restart.
    const again = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner });
    expect(again.listBots().find((bot) => bot.slug === "mail")?.color).toBe("#2DD4BF");
    again.setAppearance("mail", { color: null });
    expect(again.listBots().find((bot) => bot.slug === "mail")?.color).toBe("#FBBF24");
    expect(JSON.parse(readFileSync(path.join(data, "settings.json"), "utf8")).bots.mail).not.toHaveProperty("color");
  });

  it("loads older settings, chats and memory without the field and never rewrites them", async () => {
    const legacy = (home: string) => ({
      hermesHome: home,
      schema: SETTINGS_SCHEMA,
      theme: "dark",
      themeColors: "mybot",
      // Already through the 0.14 colour-set step, so loading has nothing to write.
      themeColorsMigrated014: true,
      themeColorsChosen: true,
      bots: { scout: { displayName: "Scout", title: "Research", notifications: true } },
    });
    const { home, data } = fixture(legacy);
    const settingsFile = path.join(data, "settings.json");
    const chatFile = path.join(data, "messages", "scout.json");
    const memoryFile = path.join(home, "profiles", "scout", "memories", "MEMORY.md");
    const before = [snapshot(settingsFile), snapshot(chatFile), snapshot(memoryFile)];
    await new Promise((resolve) => setTimeout(resolve, 20));
    const loaded = loadSettings(data, { HERMES_HOME: home });
    expect(loaded.bots.scout).toEqual({ displayName: "Scout", title: "Research", notifications: true });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner });
    const scout = desk.listBots().find((bot) => bot.slug === "scout");
    expect(scout?.color).toBe("#FB923C");
    expect(desk.messages("scout").map((message) => message.text)).toEqual(["Hello from Scout"]);
    const after = [snapshot(settingsFile), snapshot(chatFile), snapshot(memoryFile)];
    expect(after).toEqual(before);
    // Saving a colour touches settings.json only, and keeps every other field of that bot.
    desk.setAppearance("scout", { color: "#F472B6" });
    const stored = JSON.parse(readFileSync(settingsFile, "utf8"));
    expect(stored.bots.scout).toEqual({ displayName: "Scout", title: "Research", notifications: true, color: "#F472B6" });
    expect(snapshot(chatFile)).toEqual(before[1]);
    expect(snapshot(memoryFile)).toEqual(before[2]);
  });
});
