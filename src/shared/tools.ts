import { loopbackImagination } from "./imagination";

export type ToolSpec = {
  id: string;
  name: string;
  url: string;
  icon: string;
  iconData: string | null;
  hosts: string[];
  builtin: boolean;
  hidden: boolean;
  pinned: boolean;
  openAllHttps: boolean;
  /** Opens a desktop app. It is not a page and it is not sent to the phone. */
  desktopOnly?: boolean;
};

export type ToolDraft = {
  id?: string;
  name?: string;
  url?: string;
  icon?: string;
  iconData?: string | null;
  openAllHttps?: boolean;
  pinned?: boolean;
};

export type StoredCustomTool = {
  id: string;
  name: string;
  url: string;
  icon: string;
  iconData: string | null;
  openAllHttps: boolean;
  hidden: boolean;
  pinned: boolean;
};

export type ToolOverride = {
  name?: string;
  url?: string;
  icon?: string;
  iconData?: string | null;
  openAllHttps?: boolean;
  hidden?: boolean;
  pinned?: boolean;
};

export type ToolsDocument = {
  schema: 1;
  order: string[];
  overrides: Record<string, ToolOverride>;
  custom: StoredCustomTool[];
};

const TOOL_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const ICON_DATA = /^data:image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/]+={0,2}$/i;
const ORIGINAL_IDS = new Set(["cursor", "claude", "chatgpt", "grok"]);

export const RAIL_TOOL_IDS = ["cursor", "claude", "chatgpt", "grok", "your-imagination", "t3code"] as const;
export const DASHBOARD_TOOL_IDS = ["supabase", "vercel", "resend", "tailscale", "nous"] as const;

export function isDashboardTool(id: string): boolean {
  return (DASHBOARD_TOOL_IDS as readonly string[]).includes(id);
}

export function onSideRail(tool: { id: string; pinned?: boolean } | string): boolean {
  const id = typeof tool === "string" ? tool : tool.id;
  const pinned = typeof tool === "string" ? false : tool.pinned === true;
  if ((RAIL_TOOL_IDS as readonly string[]).includes(id)) return true;
  if (isDashboardTool(id)) return pinned;
  return !builtinTool(id);
}

export function toolSessionPartition(id: string): string {
  return `persist:mybot-${id}`;
}
export const MAX_CUSTOM_TOOLS = 24;

export const BUILTIN_TOOLS: ToolSpec[] = [
  spec("cursor", "Cursor", "https://cursor.com/agents", "⌘", ["cursor.com", "cursor.sh"]),
  spec("claude", "Claude", "https://claude.ai", "✶", ["claude.ai", "anthropic.com"]),
  spec("chatgpt", "ChatGPT", "https://chatgpt.com", "◎", ["chatgpt.com", "openai.com"]),
  spec("grok", "Grok", "https://grok.com", "✦", ["grok.com", "x.ai", "x.com", "twitter.com"]),
  spec("supabase", "Supabase", "https://supabase.com/dashboard", "S", ["supabase.com"]),
  spec("vercel", "Vercel", "https://vercel.com/dashboard", "V", ["vercel.com"]),
  spec("resend", "Resend", "https://resend.com/emails", "R", ["resend.com"]),
  spec("tailscale", "Tailscale", "https://login.tailscale.com/admin", "T", ["tailscale.com"]),
  spec("nous", "Nous", "https://portal.nousresearch.com", "N", ["nousresearch.com"]),
  spec("ollama", "Ollama", "https://ollama.com/download", "O", ["ollama.com"]),
  spec("your-imagination", "Your Imagination", "http://127.0.0.1:7860", "Y", ["127.0.0.1:7860"]),
  spec("t3code", "T3 Code", "http://127.0.0.1", "T3", [], true),
];

function spec(id: string, name: string, url: string, icon: string, hosts: string[], desktopOnly = false): ToolSpec {
  return {
    id,
    name,
    url,
    icon,
    iconData: null,
    hosts,
    builtin: true,
    hidden: false,
    pinned: (RAIL_TOOL_IDS as readonly string[]).includes(id),
    openAllHttps: false,
    ...(desktopOnly ? { desktopOnly: true } : {}),
  };
}

export function builtinTool(id: string): ToolSpec | undefined {
  return BUILTIN_TOOLS.find((tool) => tool.id === id);
}

export function defaultToolsDocument(): ToolsDocument {
  return { schema: 1, order: BUILTIN_TOOLS.map((tool) => tool.id), overrides: {}, custom: [] };
}

function hostMatches(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`);
}

function pathIs(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function githubAuthPath(pathname: string): boolean {
  if (
    pathIs(pathname, "/login")
    || pathIs(pathname, "/logout")
    || pathIs(pathname, "/session")
    || pathIs(pathname, "/sessions")
    || pathIs(pathname, "/oauth")
    || pathIs(pathname, "/signup")
    || pathIs(pathname, "/password_reset")
    || pathIs(pathname, "/u2f")
    || pathIs(pathname, "/webauthn")
  ) return true;
  return /^\/(orgs|enterprises)\/[^/]+\/sso(\/|$)/.test(pathname);
}

/** Host-wide identity, SSO, and challenge providers that stay inside a tile. */
function isAuthHost(host: string): boolean {
  if (
    host === "accounts.google.com"
    || host === "myaccount.google.com"
    || host === "accounts.youtube.com"
    || host === "oauth2.googleapis.com"
    || host === "appleid.apple.com"
    || host === "idmsa.apple.com"
    || host === "login.microsoftonline.com"
    || host === "login.live.com"
    || host === "account.live.com"
    || host === "login.windows.net"
    || host === "challenges.cloudflare.com"
  ) return true;
  const suffixes = [
    "x.ai",
    "x.com",
    "twitter.com",
    "spacexsi.com",
    "microsoftonline.com",
    "live.com",
    "msauth.net",
    "msftauth.net",
    "apple.com",
    "icloud.com",
    "auth0.com",
    "workos.com",
    "privy.io",
    "okta.com",
    "oktacdn.com",
    "oktapreview.com",
    "onelogin.com",
    "duosecurity.com",
    "hcaptcha.com",
    "recaptcha.net",
  ];
  if (suffixes.some((suffix) => hostMatches(host, suffix))) return true;
  if (host === "clerk.com" || host.endsWith(".clerk.com") || host === "clerk.accounts.dev" || host.endsWith(".clerk.accounts.dev")) return true;
  if (host.startsWith("clerk.")) return true;
  return false;
}

/** Sign-in hops that are limited to auth paths on a broader site. */
function isAuthUrl(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (isAuthHost(host)) return true;
  const pathname = parsed.pathname || "/";
  if (host === "github.com" || host === "www.github.com") return githubAuthPath(pathname);
  if (hostMatches(host, "supabase.co")) return pathIs(pathname, "/auth");
  if (host === "google.com" || host === "www.google.com") return pathIs(pathname, "/recaptcha");
  return false;
}

export function toolPopupAllowed(url: string, toolHosts: readonly string[], openAllHttps = false): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed === "about:blank" || trimmed.startsWith("about:blank#") || trimmed.startsWith("about:blank?")) return true;
  return navigationAllowed(trimmed, toolHosts, openAllHttps);
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (host.includes(":")) return true;
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export function hostAllowed(hostname: string, toolHosts: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (isPrivateHost(host)) return false;
  if (toolHosts.some((rule) => host === rule || host.endsWith(`.${rule}`))) return true;
  return isAuthHost(host);
}

export const SIGN_IN_REDIRECT_MESSAGE = "This sign-in step cannot leave this view. Use the email code, or enable “Open links from other domains in this view”.";

export function navigationAllowed(url: string, toolHosts: readonly string[], openAllHttps = false): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (loopbackImagination(url, toolHosts)) return true;
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
  if (isPrivateHost(parsed.hostname)) return false;
  if (openAllHttps) return true;
  if (hostAllowed(parsed.hostname, toolHosts)) return true;
  return isAuthUrl(parsed);
}

export function oauthRedirectPolicy(url: string, toolHosts: readonly string[], openAllHttps = false): "allow" | "hold" {
  return navigationAllowed(url, toolHosts, openAllHttps) ? "allow" : "hold";
}

export function iconDataAllowed(value: string): boolean {
  const compact = value.replace(/\s+/g, "");
  return compact.length <= 280_000 && ICON_DATA.test(compact);
}

function cleanIconData(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const compact = value.replace(/\s+/g, "");
  return iconDataAllowed(compact) ? compact : null;
}

function httpsUrl(value: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host.includes(".") || isPrivateHost(host)) return null;
  return parsed;
}

export function loopbackHttpUrl(value: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1" && host !== "[::1]") return null;
  return parsed;
}

export function toolAddress(value: string): URL | null {
  return httpsUrl(value) ?? loopbackHttpUrl(value);
}

function hostsFor(url: string, extra: readonly string[] = []): string[] {
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase();
  const bare = host.startsWith("www.") ? host.slice(4) : host;
  return [...new Set([...extra, host, bare].map((item) => item.toLowerCase()))];
}

function letterIcon(name: string, icon: string | undefined): string {
  const chosen = (icon ?? "").trim().slice(0, 8);
  if (chosen) return chosen;
  return name.trim().slice(0, 1).toUpperCase() || "•";
}

function slugId(name: string, taken: ReadonlySet<string>): string | null {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "tool";
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const id = `${base}-${Math.random().toString(36).slice(2, 8)}`;
    if (TOOL_ID.test(id) && !taken.has(id) && !builtinTool(id)) return id;
  }
  return null;
}

export function normalizeCustomTool(input: ToolDraft, taken: ReadonlySet<string> = new Set()): ToolSpec | null {
  const name = (input.name ?? "").trim().slice(0, 40);
  if (!name) return null;
  const parsed = toolAddress(input.url ?? "");
  if (!parsed) return null;
  const requested = input.id ?? "";
  const id = TOOL_ID.test(requested) && !builtinTool(requested) && !taken.has(requested)
    ? requested
    : slugId(name, taken);
  if (!id) return null;
  return {
    id,
    name,
    url: parsed.toString(),
    icon: letterIcon(name, input.icon),
    iconData: cleanIconData(input.iconData),
    hosts: hostsFor(parsed.toString()),
    builtin: false,
    hidden: false,
    pinned: input.pinned === true,
    openAllHttps: input.openAllHttps === true,
  };
}

export function normalizeToolList(value: unknown): ToolSpec[] {
  if (!Array.isArray(value)) return [];
  const tools: ToolSpec[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const tool = normalizeCustomTool(item as ToolDraft, new Set(tools.map((entry) => entry.id)));
    if (tool) tools.push(tool);
  }
  return tools.slice(0, MAX_CUSTOM_TOOLS);
}

function cleanOverride(value: unknown): ToolOverride | null {
  if (!value || typeof value !== "object") return null;
  const record = value as ToolOverride;
  const next: ToolOverride = {};
  if (typeof record.name === "string" && record.name.trim()) next.name = record.name.trim().slice(0, 40);
  if (typeof record.url === "string" && toolAddress(record.url)) next.url = toolAddress(record.url)?.toString();
  if (typeof record.icon === "string" && record.icon.trim()) next.icon = record.icon.trim().slice(0, 8);
  if (record.iconData === null) next.iconData = null;
  else if (typeof record.iconData === "string") next.iconData = cleanIconData(record.iconData);
  if (typeof record.openAllHttps === "boolean") next.openAllHttps = record.openAllHttps;
  if (typeof record.hidden === "boolean") next.hidden = record.hidden;
  if (typeof record.pinned === "boolean") next.pinned = record.pinned;
  return next;
}

function cleanCustom(value: unknown): StoredCustomTool | null {
  if (!value || typeof value !== "object") return null;
  const record = value as StoredCustomTool;
  const tool = normalizeCustomTool({
    id: record.id,
    name: record.name,
    url: record.url,
    icon: record.icon,
    iconData: record.iconData,
    openAllHttps: record.openAllHttps,
    pinned: record.pinned,
  });
  if (!tool || tool.id !== record.id) return null;
  return {
    id: tool.id,
    name: tool.name,
    url: tool.url,
    icon: tool.icon,
    iconData: tool.iconData,
    openAllHttps: tool.openAllHttps,
    hidden: record.hidden === true,
    pinned: record.pinned === true,
  };
}

export function normalizeToolsDocument(value: unknown): ToolsDocument {
  const base = defaultToolsDocument();
  if (!value || typeof value !== "object") return base;
  const record = value as Partial<ToolsDocument>;
  const overrides: Record<string, ToolOverride> = {};
  if (record.overrides && typeof record.overrides === "object") {
    for (const [id, override] of Object.entries(record.overrides)) {
      if (!builtinTool(id)) continue;
      const cleaned = cleanOverride(override);
      if (cleaned) overrides[id] = cleaned;
    }
  }
  const custom: StoredCustomTool[] = [];
  if (Array.isArray(record.custom)) {
    for (const item of record.custom) {
      const tool = cleanCustom(item);
      if (tool && !custom.some((entry) => entry.id === tool.id)) custom.push(tool);
      if (custom.length >= MAX_CUSTOM_TOOLS) break;
    }
  }
  const known = new Set([...BUILTIN_TOOLS.map((tool) => tool.id), ...custom.map((tool) => tool.id)]);
  const order = Array.isArray(record.order)
    ? record.order.map(String).filter((id) => known.has(id) && TOOL_ID.test(id))
    : [];
  return { schema: 1, order, overrides, custom };
}

function resolveBuiltin(base: ToolSpec, override: ToolOverride | undefined): ToolSpec {
  const requested = override?.url?.trim() ?? "";
  const accepted = requested ? toolAddress(requested) : null;
  const url = accepted ? accepted.toString() : base.url;
  return {
    ...base,
    name: override?.name || base.name,
    url,
    icon: override?.icon || base.icon,
    iconData: override?.iconData === undefined ? null : cleanIconData(override.iconData ?? ""),
    hosts: hostsFor(url, base.hosts),
    hidden: override?.hidden === true,
    pinned: override?.pinned ?? base.pinned,
    openAllHttps: override?.openAllHttps === true,
    ...(base.desktopOnly ? { desktopOnly: true } : {}),
  };
}

function resolveCustom(stored: StoredCustomTool): ToolSpec | null {
  const tool = normalizeCustomTool(stored);
  if (!tool) return null;
  return { ...tool, hidden: stored.hidden, pinned: stored.pinned };
}

export function resolveTools(doc: ToolsDocument): ToolSpec[] {
  const byId = new Map<string, ToolSpec>();
  for (const builtin of BUILTIN_TOOLS) byId.set(builtin.id, resolveBuiltin(builtin, doc.overrides[builtin.id]));
  for (const stored of doc.custom) {
    const tool = resolveCustom(stored);
    if (tool) byId.set(tool.id, tool);
  }
  const result: ToolSpec[] = [];
  const seen = new Set<string>();
  for (const id of doc.order) {
    const tool = byId.get(id);
    if (!tool || seen.has(id)) continue;
    seen.add(id);
    result.push(tool);
  }
  for (const tool of byId.values()) {
    if (!seen.has(tool.id)) result.push(tool);
  }
  return result;
}

export function importLegacyTools(customValue: unknown, pinnedTools: readonly string[]): ToolsDocument {
  const doc = defaultToolsDocument();
  const pinned = new Set(pinnedTools);
  for (const builtin of BUILTIN_TOOLS) {
    if (ORIGINAL_IDS.has(builtin.id) && !pinned.has(builtin.id)) {
      doc.overrides[builtin.id] = { pinned: false };
    }
  }
  for (const tool of normalizeToolList(customValue)) {
    doc.custom.push({
      id: tool.id,
      name: tool.name,
      url: tool.url,
      icon: tool.icon,
      iconData: tool.iconData,
      openAllHttps: false,
      hidden: false,
      pinned: pinned.has(tool.id),
    });
    doc.order.push(tool.id);
  }
  return doc;
}

export type ToolWrite = { doc: ToolsDocument; tool: ToolSpec } | { error: string };

function storedFrom(tool: ToolSpec, hidden: boolean): StoredCustomTool {
  return {
    id: tool.id,
    name: tool.name,
    url: tool.url,
    icon: tool.icon,
    iconData: tool.iconData,
    openAllHttps: tool.openAllHttps,
    hidden,
    pinned: tool.pinned,
  };
}

export function saveToolDraft(doc: ToolsDocument, draft: ToolDraft): ToolWrite {
  const current = draft.id ? resolveTools(doc).find((tool) => tool.id === draft.id) : undefined;
  if (draft.id && !current) return { error: "That tool is not in the list." };
  const name = (draft.name ?? current?.name ?? "").trim().slice(0, 40);
  const requestedUrl = (draft.url ?? "").trim();
  const keepCurrent = Boolean(current) && (requestedUrl === "" || requestedUrl === current?.url);
  const parsed = keepCurrent && current?.builtin
    ? new URL(current.url)
    : toolAddress(requestedUrl || current?.url || "");
  if (!name || !parsed) return { error: "A tool needs a name and an address. Use https for a site, or http://127.0.0.1 for a program on this computer." };
  const icon = letterIcon(name, draft.icon ?? current?.icon);
  const iconData = draft.iconData === undefined ? (current?.iconData ?? null) : cleanIconData(draft.iconData ?? "");
  const openAllHttps = (draft.openAllHttps ?? current?.openAllHttps) === true;
  const pinned = (draft.pinned ?? current?.pinned ?? true) === true;
  const fields = { name, url: parsed.toString(), icon, iconData, openAllHttps, pinned };
  if (current?.builtin) {
    const override: ToolOverride = { ...doc.overrides[current.id], ...fields };
    const next = { ...doc, overrides: { ...doc.overrides, [current.id]: override } };
    const tool = resolveTools(next).find((item) => item.id === current.id);
    if (!tool) return { error: "That tool is not in the list." };
    return { doc: next, tool };
  }
  if (!current && doc.custom.length >= MAX_CUSTOM_TOOLS) return { error: "You can add up to 24 tools of your own." };
  const taken = new Set(doc.custom.map((tool) => tool.id));
  if (current) taken.delete(current.id);
  const tool = normalizeCustomTool({ id: current?.id, ...fields }, taken);
  if (!tool) return { error: "A tool needs a name and an address. Use https for a site, or http://127.0.0.1 for a program on this computer." };
  const stored = storedFrom(tool, current?.hidden ?? false);
  const custom = current
    ? doc.custom.map((item) => item.id === current.id ? stored : item)
    : [...doc.custom, stored];
  const order = doc.order.includes(tool.id) ? doc.order : [...doc.order, tool.id];
  const next = { ...doc, custom, order };
  const saved = resolveTools(next).find((item) => item.id === tool.id);
  if (!saved) return { error: "A tool needs a name and an address. Use https for a site, or http://127.0.0.1 for a program on this computer." };
  return { doc: next, tool: saved };
}

export function hideOrRemoveTool(doc: ToolsDocument, id: string): ToolsDocument {
  if (builtinTool(id)) {
    return { ...doc, overrides: { ...doc.overrides, [id]: { ...doc.overrides[id], hidden: true } } };
  }
  return {
    ...doc,
    custom: doc.custom.filter((tool) => tool.id !== id),
    order: doc.order.filter((toolId) => toolId !== id),
  };
}

export function restoreHiddenTool(doc: ToolsDocument, id: string): ToolsDocument {
  if (!builtinTool(id)) return doc;
  return { ...doc, overrides: { ...doc.overrides, [id]: { ...doc.overrides[id], hidden: false } } };
}

export function moveTool(doc: ToolsDocument, id: string, direction: -1 | 1): ToolsDocument {
  const ids = resolveTools(doc).map((tool) => tool.id);
  const index = ids.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= ids.length) return doc;
  const next = [...ids];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return { ...doc, order: next };
}

export function reorderTools(doc: ToolsDocument, ids: readonly string[]): ToolsDocument {
  const known = new Set(resolveTools(doc).map((tool) => tool.id));
  const order: string[] = [];
  for (const id of ids) {
    if (known.has(id) && !order.includes(id)) order.push(id);
  }
  for (const id of known) {
    if (!order.includes(id)) order.push(id);
  }
  return { ...doc, order };
}

export function setPinnedIds(doc: ToolsDocument, ids: readonly string[]): ToolsDocument {
  const want = new Set(ids);
  const overrides = { ...doc.overrides };
  for (const builtin of BUILTIN_TOOLS) {
    const current = resolveBuiltin(builtin, overrides[builtin.id]);
    if (current.hidden) continue;
    if (current.pinned !== want.has(builtin.id)) {
      overrides[builtin.id] = { ...overrides[builtin.id], pinned: want.has(builtin.id) };
    }
  }
  const custom = doc.custom.map((tool) => tool.hidden ? tool : { ...tool, pinned: want.has(tool.id) });
  return { ...doc, overrides, custom };
}

export function setToolIcon(doc: ToolsDocument, id: string, iconData: string | null): ToolsDocument {
  const data = iconData ? cleanIconData(iconData) : null;
  if (iconData && !data) return doc;
  if (builtinTool(id)) {
    return { ...doc, overrides: { ...doc.overrides, [id]: { ...doc.overrides[id], iconData: data } } };
  }
  return {
    ...doc,
    custom: doc.custom.map((tool) => tool.id === id ? { ...tool, iconData: data } : tool),
  };
}

export function restoreDefaultTools(doc: ToolsDocument): ToolsDocument {
  return {
    schema: 1,
    order: [...BUILTIN_TOOLS.map((tool) => tool.id), ...doc.custom.map((tool) => tool.id)],
    overrides: {},
    custom: doc.custom,
  };
}
