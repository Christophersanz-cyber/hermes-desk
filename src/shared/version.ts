/** Prefer the version Electron stamped on this binary. Never read settings JSON. */
export function displayVersion(fromApp: string | undefined, fallback: string): string {
  const value = fromApp?.trim() ?? "";
  return value && value !== "0.0.0" ? value : fallback;
}
