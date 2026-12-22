import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runningWindowActions, secondLaunch, shouldKillHolder } from "../src/shared/instance";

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

  it("kills a running Elevate OS before a silent NSIS overwrite", () => {
    const builder = readFileSync("electron-builder.yml", "utf8");
    const installer = readFileSync("build/installer.nsh", "utf8");
    expect(builder).toContain("productName: My Bot");
    expect(builder).toContain("executableName: MyBot");
    expect(builder).toContain("shortcutName: Elevate OS");
    expect(builder).toContain("include: build/installer.nsh");
    expect(installer).toContain("!macro customInit");
    expect(installer).toContain("!macro customCheckAppRunning");
    expect(installer).toContain("!macro customInstall");
    expect(installer).toContain("!macro StopMyBotProcesses");
    expect(installer).toContain('taskkill.exe" /F /IM MyBot.exe');
    expect(installer).toContain('taskkill /F /IM "My Bot.exe"');
    expect(installer).toContain('taskkill /F /IM "Hermes Desk.exe"');
    expect(installer).toContain("taskkill /F /IM hermes-desk.exe");
    expect(installer).toContain("ExecutionPolicy Bypass");
    expect(installer).toContain("retire-hermes-desk.ps1");
    expect(installer).not.toContain("Quit");
    const main = readFileSync("src/main/index.ts", "utf8");
    expect(main).toContain("handoverDecision");
    expect(main).toContain("shouldKillHolder");
    expect(main).toContain("runningVersion()");
    expect(main).toContain("killOtherMyBotProcesses");
    expect(main).toContain("ProcessId -ne ${process.pid}");
    expect(main).toContain("Hermes Desk.exe");
  });

  it("lets a newer install kill the tray-hidden older pid", () => {
    expect(shouldKillHolder(
      { version: "0.9.7", execPath: installed, pid: 2 },
      { version: "0.9.4", execPath: installed, pid: 1 },
    )).toBe(true);
    expect(shouldKillHolder(
      { version: "0.9.7", execPath: installed, pid: 2 },
      { version: "0.9.7", execPath: installed, pid: 1 },
    )).toBe(false);
    expect(shouldKillHolder(
      { version: "0.9.7", execPath: installed, pid: 2 },
      { version: "0.9.4", execPath: "C:\\Old\\Hermes Desk.exe", pid: 8 },
    )).toBe(true);
    expect(shouldKillHolder(
      { version: "0.9.7", execPath: installed, pid: 2 },
      { version: "0.9.4", execPath: "C:\\Users\\chris\\AppData\\Local\\Programs\\hermes-desk\\hermes-desk.exe", pid: 9 },
    )).toBe(true);
  });
});
