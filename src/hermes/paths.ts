import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const IDENTITY = ["config.yaml", ".env", "SOUL.md", "profile.yaml", "auth.json", "state.db"];

export function defaultHermesHome(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
  home = os.homedir(),
): string {
  if (env.HERMES_HOME && env.HERMES_HOME.trim()) return env.HERMES_HOME.trim();
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local");
    return path.win32.join(local, "hermes");
  }
  const localApp = env.LOCALAPPDATA;
  if (localApp && existsSync(path.join(localApp, "hermes", "profiles"))) {
    return path.join(localApp, "hermes");
  }
  return path.join(home, ".hermes");
}

export function defaultHermesBin(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
  home = os.homedir(),
): string {
  if (env.HERMES_BIN && env.HERMES_BIN.trim()) return env.HERMES_BIN.trim();
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local");
    return path.win32.join(local, "hermes", "bin", "hermes.exe");
  }
  return path.join(home, ".local", "bin", "hermes");
}

export function isProfileDirectory(dir: string): boolean {
  if (!existsSync(dir)) return false;
  try {
    if (!statSync(dir).isDirectory()) return false;
  } catch {
    return false;
  }
  return IDENTITY.some((name) => existsSync(path.join(dir, name)));
}

export type ProfileLocation = {
  slug: string;
  directory: string;
};

export function listProfileLocations(hermesHome: string): ProfileLocation[] {
  const home = path.resolve(hermesHome);
  const profilesDir = path.join(home, "profiles");
  const found: ProfileLocation[] = [];
  if (existsSync(profilesDir)) {
    let entries: string[];
    try {
      entries = readdirSync(profilesDir);
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (entry.startsWith(".")) continue;
      const directory = path.join(profilesDir, entry);
      if (!isProfileDirectory(directory)) continue;
      found.push({ slug: entry, directory });
    }
  }
  found.sort((a, b) => a.slug.localeCompare(b.slug));
  const hasDefault = found.some((profile) => profile.slug === "default");
  if (!hasDefault && isProfileDirectory(home)) {
    found.unshift({ slug: "default", directory: home });
  }
  return found;
}

export function profileDirectory(hermesHome: string, slug: string): string | null {
  return listProfileLocations(hermesHome).find((profile) => profile.slug === slug)?.directory ?? null;
}
