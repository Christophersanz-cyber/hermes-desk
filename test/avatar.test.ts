import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAvatarDataUrl, saveAvatarFile } from "../src/hermes/avatars";
import { AccountStore } from "../src/hermes/account-store";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";
import { AVATAR_DATA_LIMIT } from "../src/shared/profile";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function picture(bytes = PNG, mime: "image/png" | "image/webp" = "image/png") {
  return { mime, base64: bytes.toString("base64") };
}

describe("profile pictures", () => {
  it("stores a resized image under avatars and reloads the path", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-avatar-"));
    const relative = saveAvatarFile(dir, "account", picture());
    expect(relative).toBe("avatars/account.png");
    expect(readFileSync(path.join(dir, relative)).equals(PNG)).toBe(true);
    const store = new AccountStore(dir);
    const saved = store.save({ displayName: "Christopher", avatar: relative }, "windows");
    expect(saved.avatar).toBe(relative);
    expect(new AccountStore(dir).publicProfile("windows").avatar).toBe(relative);
    expect(readFileSync(path.join(dir, "profile.json"), "utf8")).toContain(relative);
    expect(readFileSync(path.join(dir, "profile.json"), "utf8")).not.toContain("base64");
    expect(await readAvatarDataUrl(dir, relative)).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
  });

  it("stores a bot picture the same way and rejects a data URL that is too large", () => {
    const root = mkdtempSync(path.join(tmpdir(), "mybot-bot-avatar-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    mkdirSync(path.join(home, "profiles", "front-desk"), { recursive: true });
    writeFileSync(path.join(home, "profiles", "front-desk", "SOUL.md"), "desk\n");
    const runner: Runner = { async run() { return { code: 0, stdout: "", stderr: "" }; } };
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner });
    const relative = saveAvatarFile(data, "front-desk", picture());
    desk.setAppearance("front-desk", { avatar: relative });
    expect(desk.listBots().find((bot) => bot.slug === "front-desk")?.avatar).toBe(relative);
    const settings = readFileSync(path.join(data, "settings.json"), "utf8");
    expect(settings).toContain(relative);
    const huge = `data:image/png;base64,${"A".repeat(AVATAR_DATA_LIMIT)}`;
    expect(() => desk.setAppearance("front-desk", { avatar: huge })).toThrow(/too large/);
    expect(readFileSync(path.join(data, "settings.json"), "utf8")).not.toContain(huge);
    expect(desk.listBots().find((bot) => bot.slug === "front-desk")?.avatar).toBe(relative);
  });

  it("refuses a picture path that leaves the avatars folder", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-avatar-escape-"));
    writeFileSync(path.join(dir, "profile.json"), "{}\n");
    expect(() => saveAvatarFile(dir, "../profile", picture())).toThrow(/could not be saved/);
    await expect(readAvatarDataUrl(dir, "avatars/../profile.json")).rejects.toThrow(/could not be read/);
    expect(readFileSync(path.join(dir, "profile.json"), "utf8")).toBe("{}\n");
  });
});
