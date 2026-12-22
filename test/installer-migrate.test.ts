import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  currentInstallExe,
  KNOWN_PROFILE_LEFTOVER,
  ONECLICK_FALLBACK_FOLDER,
  isLeftoverHomeProductPath,
  isProfileLeftoverFolderName,
  isProjectClonePath,
  isUnderLegacyInstall,
  looksLikeMyBotExe,
  shortcutShouldRetarget,
  shouldRemoveLegacyShortcut,
  userProfileDir,
} from "../src/shared/install-paths";
import { shouldKillHolder } from "../src/shared/instance";

const local = "C:\\Users\\chris\\AppData\\Local";
const home = "C:\\Users\\chris";
const legacyExe = `${local}\\Programs\\hermes-desk\\hermes-desk.exe`;
const currentExe = `${local}\\Programs\\My Bot\\MyBot.exe`;
const cloneUnpacked = "C:\\Project\\hermes-desk\\release\\win-unpacked\\MyBot.exe";
const profileLeftover = `${home}\\My Bot .6\\MyBot.exe`;

describe("retire Programs\\hermes-desk on install", () => {
  it("treats Programs\\hermes-desk as the live 0.9.4 dir, not the git clone", () => {
    expect(currentInstallExe(local)).toBe(currentExe);
    expect(ONECLICK_FALLBACK_FOLDER).toBe("hermes-desk");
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
    expect(shortcutShouldRetarget(legacyExe, local, home)).toBe(true);
    expect(shortcutShouldRetarget(`${local}\\Programs\\Hermes Desk\\Hermes Desk.exe`, local, home)).toBe(true);
    expect(shortcutShouldRetarget(cloneUnpacked, local, home)).toBe(true);
    expect(shortcutShouldRetarget(currentExe, local, home)).toBe(false);
  });

  it("derives the profile from the environment, not a named user", () => {
    expect(userProfileDir({ USERPROFILE: "D:\\Pat" })).toBe("D:\\Pat");
    expect(userProfileDir({ HOME: "/home/pat" })).toBe("/home/pat");
    expect(userProfileDir({ USERPROFILE: "D:\\Pat", HOME: "/home/other" })).toBe("D:\\Pat");
    expect(userProfileDir({})).toBe("");
    expect(readFileSync("src/shared/install-paths.ts", "utf8")).not.toContain("C:\\\\Users\\\\chris");
    expect(shortcutShouldRetarget(`${home}\\My Bot .6\\MyBot.exe`, local, "D:\\Pat")).toBe(false);
    expect(shortcutShouldRetarget("D:\\Pat\\My Bot .6\\MyBot.exe", local, "D:\\Pat")).toBe(true);
    for (const file of ["src/shared/install-paths.ts", "src/hermes/mail-recap.ts", "src/hermes/paths.ts", "src/main/mobile-server.ts"]) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toContain("C:\\\\Users\\\\chris");
      expect(text).not.toContain("C:/Users/chris");
    }
  });

  it("neutralizes leftover home product dirs such as My Bot .6, not the git clone", () => {
    expect(KNOWN_PROFILE_LEFTOVER).toBe("My Bot .6");
    expect(isProfileLeftoverFolderName("My Bot .6")).toBe(true);
    expect(isProfileLeftoverFolderName("My Bot")).toBe(true);
    expect(isProfileLeftoverFolderName("hermes-desk")).toBe(true);
    expect(isLeftoverHomeProductPath(profileLeftover, home)).toBe(true);
    expect(isLeftoverHomeProductPath(`${home}\\Desktop\\My Bot .6\\hermes-desk.exe`, home)).toBe(true);
    expect(isLeftoverHomeProductPath(currentExe, home)).toBe(false);
    expect(isLeftoverHomeProductPath(cloneUnpacked, home)).toBe(false);
    expect(isProjectClonePath("C:\\Project\\hermes-desk")).toBe(true);
    expect(shortcutShouldRetarget(profileLeftover, local, home)).toBe(true);
  });

  it("lets a newer Elevate OS kill the tray-hidden hermes-desk 0.9.4", () => {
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
    expect(builder).toContain("shortcutName: Elevate OS");
    expect(builder).toContain("include: build/installer.nsh");
    expect(builder).toContain("artifactName: MyBot-${version}-win-x64-setup.exe");
    expect(installer).toContain("!macro preInit");
    expect(installer).toContain('InstallLocation "$LOCALAPPDATA\\Programs\\My Bot"');
    expect(installer).toContain('StrCpy $R9 "$LOCALAPPDATA\\Programs\\My Bot"');
    expect(installer).toContain("CopyFiles /SILENT");
    expect(installer).toContain('CreateShortCut "$SMPROGRAMS\\Elevate OS.lnk"');
    expect(installer).toContain('CreateShortCut "$DESKTOP\\Elevate OS.lnk"');
    expect(installer).toContain("-Mode CleanupShortcuts");
    expect(installer).not.toContain('Delete "$SMPROGRAMS\\My Bot.lnk"');
    expect(installer).not.toContain('Delete "$DESKTOP\\My Bot.lnk"');
    expect(installer.indexOf('CreateShortCut "$DESKTOP\\Elevate OS.lnk"')).toBeLessThan(installer.indexOf("-Mode CleanupShortcuts"));
    expect(builder).toContain("uninstallDisplayName: Elevate OS");
    expect(installer).toContain("!macro customInit");
    expect(installer).toContain("!macro customCheckAppRunning");
    expect(installer).toContain("!macro customInstall");
    expect(installer).toContain("!macro customUnInstall");
    expect(installer).toContain("taskkill /F /IM hermes-desk.exe");
    expect(installer).toContain("retire-hermes-desk.ps1");
    expect(installer).toContain('-Mode Install');
    expect(installer).toContain("$INSTDIR\\MyBot.exe");
    expect(installer).not.toContain("Quit");
    expect(retire).toContain('Join-Path $localPrograms "My Bot"');
    expect(retire).toContain("Test-CanonicalDir");
    expect(retire).toContain("Ensure-CanonicalInstall");
    expect(retire).toContain("if (Test-CanonicalDir $path) { return }");
    expect(retire).toContain('Join-Path $localPrograms "hermes-desk"');
    expect(retire).toContain("hermes-desk.exe");
    expect(retire).toContain("mklink /J");
    expect(retire).toContain("User Pinned\\TaskBar");
    expect(retire).toContain("CreateShortcut");
    expect(retire).toContain("TargetPath");
    expect(retire).toContain("CleanupShortcuts");
    expect(retire).toContain("Remove-OwnedLegacyShortcut");
    expect(retire).toContain("Elevate OS.lnk");
    expect(retire).toContain("Test-ThisAppTarget");
    expect(retire).not.toContain("Desktop\\Bots");
    expect(retire).not.toMatch(/Get-ChildItem[^\n]*My Bot\.lnk/);
    expect(retire).toContain("Do not touch C:\\Project\\hermes-desk");
    expect(retire).toContain("My Bot .6");
    expect(retire).toContain("My Bot*");
    expect(retire).toContain("win-unpacked");
    expect(installer).toContain("My Bot .6");
    expect(installer).toContain("C:\\Project\\hermes-desk");
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("hermes-desk.exe");
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("\\\\Programs\\\\hermes-desk\\\\");
  });

  it("removes a leftover My Bot.lnk only at the installer Desktop and Start Menu paths", () => {
    const desktop = "C:\\Users\\chris\\Desktop";
    const programs = "C:\\Users\\chris\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs";
    const owned = {
      desktop,
      startMenuPrograms: programs,
      appExe: currentExe,
      newShortcutExists: true,
    };
    expect(shouldRemoveLegacyShortcut({ ...owned, linkPath: `${desktop}\\My Bot.lnk`, targetPath: currentExe })).toBe(true);
    expect(shouldRemoveLegacyShortcut({ ...owned, linkPath: `${programs}\\My Bot.lnk`, targetPath: currentExe })).toBe(true);
    expect(shouldRemoveLegacyShortcut({ ...owned, newShortcutExists: false, linkPath: `${desktop}\\My Bot.lnk`, targetPath: currentExe })).toBe(false);
    expect(shouldRemoveLegacyShortcut({ ...owned, linkPath: `${desktop}\\Bots\\My Bot.lnk`, targetPath: currentExe })).toBe(false);
    expect(shouldRemoveLegacyShortcut({
      ...owned,
      linkPath: "C:\\Users\\chris\\AppData\\Roaming\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar\\My Bot.lnk",
      targetPath: currentExe,
    })).toBe(false);
    expect(shouldRemoveLegacyShortcut({ ...owned, linkPath: `${desktop}\\My Bot.lnk`, targetPath: "C:\\Windows\\notepad.exe" })).toBe(false);
    expect(shouldRemoveLegacyShortcut({ ...owned, linkPath: `${desktop}\\My Bot.lnk`, targetPath: legacyExe })).toBe(false);
  });
});
