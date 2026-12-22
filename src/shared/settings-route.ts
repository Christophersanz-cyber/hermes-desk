export const SETTINGS_PATH = "#/settings";

const TAB_TO_PAGE: Record<string, string> = {
  general: "General",
  computer: "Computer",
  permissions: "Permissions",
  tools: "Tools",
  imagination: "Imagination",
  drives: "Drives",
  connectors: "Connectors",
  connector: "Connectors",
  "connected-apps": "Connectors",
  memory: "Memory",
  skills: "Skills",
  mobile: "Mobile",
  usage: "Usage",
  updates: "Updates",
  update: "Updates",
  "elevation-hfc": "Elevation HFC",
  elevation: "Elevation HFC",
};

const PAGE_TO_TAB: Record<string, string> = {
  General: "general",
  Computer: "computer",
  Permissions: "permissions",
  Tools: "tools",
  Imagination: "imagination",
  Drives: "drives",
  Connectors: "connectors",
  Memory: "memory",
  Skills: "skills",
  Mobile: "mobile",
  Usage: "usage",
  Updates: "updates",
  "Elevation HFC": "elevation-hfc",
};

export function settingsTabFromHash(hash: string): string | null {
  const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
  if (!query) return null;
  const tab = new URLSearchParams(query).get("tab");
  return tab?.trim().toLowerCase() || null;
}

export function settingsPageFromHash(hash: string): string | null {
  if (!hash.startsWith("#/settings")) return null;
  const tab = settingsTabFromHash(hash);
  if (!tab) return "General";
  return TAB_TO_PAGE[tab] ?? null;
}

export function settingsHashForPage(page: string): string {
  const tab = PAGE_TO_TAB[page];
  if (!tab || tab === "general") return SETTINGS_PATH;
  return `${SETTINGS_PATH}?tab=${tab}`;
}

export function settingsConnectorsHash(): string {
  return `${SETTINGS_PATH}?tab=connectors`;
}

export function settingsHashForTab(tab: string): string {
  const page = TAB_TO_PAGE[tab.trim().toLowerCase()];
  if (!page) return SETTINGS_PATH;
  return settingsHashForPage(page);
}

export function settingsUpdatesHash(): string {
  return `${SETTINGS_PATH}?tab=updates`;
}