import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runningWindowActions, secondLaunch } from "../src/shared/instance";

const installed = "C:\\Users\\chris\\AppData\\Local\\Programs\\My Bot\\My Bot.exe";

describe("same-version second launch", () => {
  it("quits immediately when the running instance is the same version", () => {
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.1", execPath: installed },
    )).toBe("quit");
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.1", execPath: "C:\\Apps\\My Bot.exe" },
    )).toBe("quit");
  });

  it("quits when the same install is not a newer build", () => {
    expect(secondLaunch(
      { version: "0.8.0", execPath: installed },
      { version: "0.8.1", execPath: installed },
    )).toBe("quit");
  });

  it("retries only while a newer installer waits for the old instance to exit", () => {
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.0", execPath: installed },
    )).toBe("retry");
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.0", execPath: "C:\\Old\\My Bot.exe" },
    )).toBe("retry");
    expect(secondLaunch({ version: "0.8.1", execPath: installed }, null)).toBe("retry");
  });

  it("restores a hidden or minimized window, then shows and focuses it", () => {
    expect(runningWindowActions({ minimized: true, visible: false })).toEqual(["restore", "show", "focus"]);
    expect(runningWindowActions({ minimized: false, visible: false })).toEqual(["restore", "show", "focus"]);
    expect(runningWindowActions({ minimized: false, visible: true })).toEqual(["show", "focus"]);
  });

  it("kills a running My Bot before a silent NSIS overwrite", () => {
    const builder = readFileSync("electron-builder.yml", "utf8");
    const installer = readFileSync("build/installer.nsh", "utf8");
    expect(builder).toContain("productName: My Bot");
    expect(builder).toContain("executableName: MyBot");
    expect(builder).toContain("shortcutName: My Bot");
    expect(builder).toContain("include: build/installer.nsh");
    expect(installer).toContain("taskkill /F /IM MyBot.exe");
    expect(installer).toContain('taskkill /F /IM "My Bot.exe"');
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("handoverDecision");
  });
});
