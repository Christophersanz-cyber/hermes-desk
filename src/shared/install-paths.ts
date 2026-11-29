/** Per-user install dirs. 0.9.4 lived in Programs\hermes-desk; current builds use Programs\My Bot. */
export const CURRENT_INSTALL_FOLDER = "My Bot";
export const CURRENT_EXE_NAME = "MyBot.exe";
/** electron-builder oneClick per-user APP_FILENAME is package.json name unless preInit overrides. */
export const ONECLICK_FALLBACK_FOLDER = "hermes-desk";
export const LEGACY_INSTALL_FOLDERS = ["hermes-desk", "Hermes Desk"] as const;
export const PROCESS_IMAGE_NAMES = ["MyBot.exe", "My Bot.exe", "Hermes Desk.exe", "hermes-desk.exe"] as const;
/** Known extra leftover: a portable/copy under the profile, not Programs. */
export const KNOWN_PROFILE_LEFTOVER = "My Bot .6";

export function programsRoot(localAppData: string): string {
  return `${localAppData.replace(/[\\/]+$/, "")}\\Programs`;
}

export function currentInstallDir(localAppData: string): string {
  return `${programsRoot(localAppData)}\\${CURRENT_INSTALL_FOLDER}`;
}

export function currentInstallExe(localAppData: string): string {
  return `${currentInstallDir(localAppData)}\\${CURRENT_EXE_NAME}`;
}

export function legacyInstallDirs(localAppData: string): string[] {
  const root = programsRoot(localAppData);
  return LEGACY_INSTALL_FOLDERS.map((name) => `${root}\\${name}`);
}

function normalize(value: string): string {
  return value.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

export function isUnderLegacyInstall(execPath: string, localAppData: string): boolean {
  const path = normalize(execPath);
  return legacyInstallDirs(localAppData).some((dir) => {
    const prefix = normalize(dir);
    return path === prefix || path.startsWith(`${prefix}\\`);
  });
}

/** Do not treat the git clone C:\\Project\\hermes-desk as the old install. */
export function isProjectClonePath(execPath: string): boolean {
  const path = execPath.replace(/\//g, "\\");
  return /\\project\\hermes-desk\\/i.test(path) || /\\project\\hermes-desk$/i.test(path);
}

export function isProfileLeftoverFolderName(name: string): boolean {
  const trimmed = name.trim();
  if (/^my bot/i.test(trimmed)) return true;
  return /^hermes-desk$/i.test(trimmed) || /^hermes desk$/i.test(trimmed);
}

/** Home leftovers such as %USERPROFILE%\My Bot .6 — not AppData, not the git clone. */
export function isLeftoverHomeProductPath(execPath: string, userProfile: string): boolean {
  if (isProjectClonePath(execPath)) return false;
  const path = normalize(execPath);
  const home = normalize(userProfile);
  if (path !== home && !path.startsWith(`${home}\\`)) return false;
  if (path.includes("\\appdata\\")) return false;
  const parts = path.slice(home.length + 1).split("\\");
  if (parts.length >= 2 && isProfileLeftoverFolderName(parts[0])) return true;
  if (parts.length >= 3 && /^(desktop|downloads)$/i.test(parts[0]) && isProfileLeftoverFolderName(parts[1])) return true;
  return false;
}

/** Current user profile from env. Never a named person; empty when none is provided. */
export function userProfileDir(env: { USERPROFILE?: string; HOME?: string } = {}): string {
  return (env.USERPROFILE || env.HOME || "").trim();
}

export function shortcutShouldRetarget(targetPath: string, localAppData: string, userProfile = userProfileDir()): boolean {
  if (isUnderLegacyInstall(targetPath, localAppData)) return true;
  if (userProfile && isLeftoverHomeProductPath(targetPath, userProfile)) return true;
  return /\\release\\win-unpacked\\mybot\.exe$/i.test(targetPath.replace(/\//g, "\\"));
}

export function looksLikeMyBotExe(execPath: string): boolean {
  const path = execPath.replace(/\//g, "\\");
  if (/mybot\.exe$/i.test(path) || /\\my bot\.exe$/i.test(path)) return true;
  if (/\\hermes desk\.exe$/i.test(path) || /\\hermes-desk\.exe$/i.test(path)) return true;
  return /\\programs\\hermes-desk\\/i.test(path) || /\\programs\\hermes desk\\/i.test(path);
}
