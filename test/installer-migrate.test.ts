import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  currentInstallExe,
  isProjectClonePath,
  isUnderLegacyInstall,
  looksLikeMyBotExe,
  shortcutShouldRetarget,
} from "../src/shared/install-paths";
import { shouldKillHolder } from "../src/shared/instance";

const local = "C:\\Users\\chris\\AppData\\Local";
const legacyExe = `${local}\\Programs\\hermes-desk\\hermes-desk.exe`;
const currentExe = `${local}\\Programs\\My Bot\\MyBot.exe`;
const cloneUnpacked = "C:\\Project\\hermes-desk\\release\\win-unpacked\\MyBot.exe";

describe("retire Programs\\hermes-desk on install", () => {
  it("treats Programs\\hermes-desk as the live 0.9.4 dir, not the git clone", () => {
    expect(currentInstallExe(local)).toBe(currentExe);
    expect(isUnderLegacyInstall(legacyExe, local)).toBe(true);
    expect(isUnderLegacyInstall(`${local}\\Programs\\hermes-desk\\MyBot.exe`, local)).toBe(true);
    expect(isUnderLegacyInstall(currentExe, local)).toBe(false);
    expect(isUnderLegacyInstall(cloneUnpacked, local)).toBe(false);
    expect(isProjectClonePath(cloneUnpacked)).toBe(true);
    expect(isProjectClonePath(legacyExe)).toBe(false);
    expect(looksLikeMyBotExe(legacyExe)).toBe(true);
    expect(looksLikeMyBotExe(`${local}\\Programs\\hermes-desk\\Uninstall hermes-desk.exe`)).toBe(true);
    expect(looksLikeMyBotExe(cloneUnpacked)).toBe(true);
  });

  it("rewrites Start Menu, Desktop, and Taskbar shortcuts that still target hermes-desk", () => {
    expect(shortcutShouldRetarget(legacyExe, local)).toBe(true);
    expect(shortcutShouldRetarget(`${local}\\Programs\\Hermes Desk\\Hermes Desk.exe`, local)).toBe(true);
    expect(shortcutShouldRetarget(cloneUnpacked, local)).toBe(true);
    expect(shortcutShouldRetarget(currentExe, local)).toBe(false);
  });

  it("lets a newer My Bot kill the tray-hidden hermes-desk 0.9.4", () => {
    expect(shouldKillHolder(
      { version: "0.9.7", execPath: currentExe, pid: 2 },
      { version: "0.9.4", execPath: legacyExe, pid: 1 },
    )).toBe(true);
  });

  it("embeds the retire script and hermes-desk kill/junction in NSIS", () => {
    const builder = readFileSync("electron-builder.yml", "utf8");
    const installer = readFileSync("build/installer.nsh", "utf8");
    const retire = readFileSync("build/retire-hermes-desk.ps1", "utf8");
    expect(builder).toContain("productName: My Bot");
    expect(builder).toContain("executableName: MyBot");
    expect(builder).toContain("shortcutName: My Bot");
    expect(builder).toContain("include: build/installer.nsh");
    expect(builder).toContain("artifactName: MyBot-${version}-win-x64-setup.exe");
    expect(installer).toContain("!macro customInit");
    expect(installer).toContain("!macro customCheckAppRunning");
    expect(installer).toContain("!macro customInstall");
    expect(installer).toContain("!macro customUnInstall");
    expect(installer).toContain("taskkill /F /IM hermes-desk.exe");
    expect(installer).toContain("retire-hermes-desk.ps1");
    expect(installer).toContain('-Mode Install');
    expect(installer).toContain("$INSTDIR\\MyBot.exe");
    expect(installer).not.toContain("Quit");
    expect(retire).toContain('Join-Path $localPrograms "hermes-desk"');
    expect(retire).toContain("hermes-desk.exe");
    expect(retire).toContain("mklink /J");
    expect(retire).toContain("User Pinned\\TaskBar");
    expect(retire).toContain("CreateShortcut");
    expect(retire).toContain("TargetPath");
    expect(retire).toContain("Do not touch C:\\Project\\hermes-desk");
    expect(retire).toContain("win-unpacked");
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("hermes-desk.exe");
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("\\\\Programs\\\\hermes-desk\\\\");
  });
});
