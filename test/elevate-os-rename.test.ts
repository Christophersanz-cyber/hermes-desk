import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assistantAvatar, assistantDisplayName, APP_DISPLAY_NAME, ASSISTANT_DEFAULT_AVATAR, USER_DATA_FOLDER_NAME, WEB_OS_DISPLAY_NAME } from "../src/shared/brand";
import { deskUserDataDir } from "../src/shared/user-data";
import { CURRENT_EXE_NAME, CURRENT_INSTALL_FOLDER } from "../src/shared/install-paths";
import { CREDENTIAL_TARGET, UPDATE_OWNER, UPDATE_REPO } from "../src/shared/updates";
import { ANTHROPIC_TARGET, CURSOR_TARGET, OPENAI_TARGET, T3_TARGET } from "../src/main/credentials";
import { saveMessages, loadMessages } from "../src/hermes/messages";
import { createDesk } from "../src/hermes/service";
import { ORCHESTRATOR_ID } from "../src/shared/registry";
import type { Runner } from "../src/hermes/runner";

const root = path.resolve(__dirname, "..");

function read(rel: string): string {
  return readFileSync(path.join(root, rel), "utf8");
}

const quiet: Runner = {
  async run() {
    return { code: 0, stdout: "", stderr: "" };
  },
};

describe("Elevate OS rename keeps install identity", () => {
  it("keeps Windows, Android, update, and storage identifiers", () => {
    const builder = read("electron-builder.yml");
    const gradle = read("android/app/build.gradle.kts");
    const manifest = read("android/app/src/main/AndroidManifest.xml");
    const main = read("src/main/index.ts");
    expect(builder).toContain("appId: com.christophersanz.hermesdesk");
    expect(builder).toContain("productName: My Bot");
    expect(builder).toContain("executableName: MyBot");
    expect(builder).toContain("artifactName: MyBot-${version}-win-x64-setup.exe");
    expect(builder).toContain("artifactName: MyBot-${version}-win-x64-portable.exe");
    expect(builder).toContain("repo: hermes-desk");
    expect(builder).toContain("owner: Christophersanz-cyber");
    expect(CURRENT_INSTALL_FOLDER).toBe("My Bot");
    expect(CURRENT_EXE_NAME).toBe("MyBot.exe");
    expect(USER_DATA_FOLDER_NAME).toBe("My Bot");
    expect(CREDENTIAL_TARGET).toBe("My Bot GitHub updates");
    expect(ANTHROPIC_TARGET).toBe("My Bot Anthropic");
    expect(CURSOR_TARGET).toBe("My Bot Cursor");
    expect(OPENAI_TARGET).toBe("My Bot OpenAI");
    expect(T3_TARGET).toBe("My Bot T3 Code");
    expect(UPDATE_OWNER).toBe("Christophersanz-cyber");
    expect(UPDATE_REPO).toBe("hermes-desk");
    expect(gradle).toContain('applicationId = "app.mybot.android"');
    expect(gradle).toContain('namespace = "app.mybot.android"');
    expect(manifest).toContain('android:name=".MyBotApp"');
    expect(main).toContain("deskUserDataDir(app.getPath(\"appData\"), process.env.HERMES_DESK_DATA)");
    expect(main).toContain('app.setPath("userData", dataDir)');
    expect(read("src/shared/registry.ts")).toContain('export const ORCHESTRATOR_ID = "my-bot"');
    expect(read("android/app/src/main/res/values/strings.xml")).toContain(">Elevate OS<");
    expect(read("android/app/src/main/java/app/mybot/android/ui/Screens.kt")).toContain('raw == "M" || raw.equals("halo"');
    expect(read("mobile/app.js")).toContain('avatar === "M" || avatar === "halo"');
    expect(APP_DISPLAY_NAME).toBe("Elevate OS");
    expect(WEB_OS_DISPLAY_NAME).toBe("Elevate Web OS");
    expect(APP_DISPLAY_NAME).not.toContain("Elevation OS");
    expect(APP_DISPLAY_NAME).not.toContain("-");
  });

  it("resolves userData to %APPDATA%\\My Bot even though the product display name is Elevate OS", () => {
    expect(deskUserDataDir("C:\\Users\\chris\\AppData\\Roaming")).toBe("C:\\Users\\chris\\AppData\\Roaming\\My Bot");
    expect(deskUserDataDir("/home/chris/.config")).toBe("/home/chris/.config/My Bot");
    expect(deskUserDataDir("C:\\Users\\chris\\AppData\\Roaming", "D:\\custom-desk")).toBe("D:\\custom-desk");
    expect(deskUserDataDir("C:\\Users\\chris\\AppData\\Roaming")).not.toContain("Elevate OS");
    const builder = read("electron-builder.yml");
    expect(builder).toContain("productName: My Bot");
    expect(builder).not.toContain("productName: Elevate OS");
  });
});

describe("existing assistant data survives the display-name change", () => {
  it("maps the stored My Bot label to Elevate OS and keeps chats on the my-bot slug", () => {
    expect(assistantDisplayName("My Bot")).toBe("Elevate OS");
    expect(assistantDisplayName("")).toBe("Elevate OS");
    expect(assistantDisplayName("Desk Lead")).toBe("Desk Lead");

    const data = mkdtempSync(path.join(tmpdir(), "elevate-os-migrate-"));
    const home = path.join(data, "hermes");
    mkdirSync(path.join(home, "profiles"), { recursive: true });
    mkdirSync(path.join(data, "messages"), { recursive: true });
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({
      schema: 3,
      bots: { "my-bot": { displayName: "My Bot", title: "Orchestrator", avatar: "M" } },
    }));
    saveMessages(data, ORCHESTRATOR_ID, [{
      id: "m1",
      role: "user",
      text: "Keep this chat.",
      createdAt: "2026-01-01T00:00:00.000Z",
      parentId: null,
      attachments: [],
      reactions: [],
    }]);

    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") },
      runner: quiet,
    });
    const bots = desk.listBots();
    const assistant = bots.filter((bot) => bot.slug === "my-bot");
    expect(assistant).toHaveLength(1);
    expect(assistant[0]?.displayName).toBe("Elevate OS");
    expect(assistant[0]?.avatar).toBe(ASSISTANT_DEFAULT_AVATAR);
    expect(bots.some((bot) => bot.displayName === "My Bot")).toBe(false);
    expect(loadMessages(data, "my-bot").map((row) => row.text)).toEqual(["Keep this chat."]);
    expect(loadMessages(data, "elevate-os")).toEqual([]);
  });

  it("keeps a custom assistant name the user already saved", () => {
    const data = mkdtempSync(path.join(tmpdir(), "elevate-os-custom-"));
    const home = path.join(data, "hermes");
    mkdirSync(path.join(home, "profiles"), { recursive: true });
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({
      schema: 3,
      bots: { "my-bot": { displayName: "Desk Lead", title: "Orchestrator", avatar: "M" } },
    }));
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") },
      runner: quiet,
    });
    expect(desk.listBots().find((bot) => bot.slug === "my-bot")?.displayName).toBe("Desk Lead");
  });

  it("shows the Halo mark for the old M default and keeps a user-set assistant avatar", () => {
    expect(assistantAvatar("M")).toBe("halo");
    expect(assistantAvatar("")).toBe("halo");
    expect(assistantAvatar("halo")).toBe("halo");
    expect(assistantAvatar("✦")).toBe("✦");
    expect(assistantAvatar("#116dd2")).toBe("#116dd2");
    expect(assistantAvatar("avatars/my-bot.png")).toBe("avatars/my-bot.png");

    const data = mkdtempSync(path.join(tmpdir(), "elevate-os-avatar-"));
    const home = path.join(data, "hermes");
    mkdirSync(path.join(home, "profiles"), { recursive: true });
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({
      schema: 3,
      bots: { "my-bot": { displayName: "Elevate OS", title: "Orchestrator", avatar: "✦" } },
    }));
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") },
      runner: quiet,
    });
    expect(desk.listBots().find((bot) => bot.slug === "my-bot")?.avatar).toBe("✦");
    desk.setAppearance("my-bot", { avatar: "#116dd2" });
    expect(desk.listBots().find((bot) => bot.slug === "my-bot")?.avatar).toBe("#116dd2");
    expect(readFileSync(path.join(data, "settings.json"), "utf8")).toContain("#116dd2");
  });

  it("lists the assistant once when a leftover profiles/my-bot folder is still on disk", async () => {
    const data = mkdtempSync(path.join(tmpdir(), "elevate-os-dup-"));
    const home = path.join(data, "hermes");
    mkdirSync(path.join(home, "profiles", "my-bot"), { recursive: true });
    mkdirSync(path.join(home, "profiles", "space"), { recursive: true });
    writeFileSync(path.join(home, "profiles", "my-bot", "SOUL.md"), " leftover assistant profile\n");
    writeFileSync(path.join(home, "profiles", "my-bot", "config.yaml"), "model:\n  provider: claude\n");
    writeFileSync(path.join(home, "profiles", "space", "SOUL.md"), "sample\n");
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({
      schema: 3,
      bots: { "my-bot": { displayName: "My Bot", title: "Orchestrator", avatar: "M" } },
    }));
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") },
      runner: quiet,
    });
    const bots = desk.listBots();
    expect(bots.filter((bot) => bot.slug === "my-bot")).toHaveLength(1);
    expect(bots.filter((bot) => bot.displayName === "Elevate OS")).toHaveLength(1);
    expect(bots.some((bot) => bot.slug === "space")).toBe(true);
    expect(existsSync(path.join(home, "profiles", "my-bot", "SOUL.md"))).toBe(true);
    const connections = await desk.connections();
    expect(connections.bots.filter((bot) => bot.displayName === "Elevate OS")).toHaveLength(1);
    expect(connections.bots.filter((bot) => bot.slug === "my-bot")).toHaveLength(1);
  });
});
