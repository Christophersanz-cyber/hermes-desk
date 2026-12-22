import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assistantDisplayName, APP_DISPLAY_NAME, USER_DATA_FOLDER_NAME, WEB_OS_DISPLAY_NAME } from "../src/shared/brand";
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
});
