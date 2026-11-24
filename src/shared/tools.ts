export type ToolSpec = {
  id: string;
  name: string;
  url: string;
  icon: string;
  hosts: string[];
  builtin: boolean;
};

export const BUILTIN_TOOLS: ToolSpec[] = [
  { id: "cursor", name: "Cursor", url: "https://cursor.com/agents", icon: "⌘", hosts: ["cursor.com", "cursor.sh"], builtin: true },
  { id: "claude", name: "Claude", url: "https://claude.ai", icon: "✶", hosts: ["claude.ai", "anthropic.com"], builtin: true },
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com", icon: "◎", hosts: ["chatgpt.com", "openai.com"], builtin: true },
  { id: "grok", name: "Grok", url: "https://grok.com", icon: "✦", hosts: ["grok.com", "x.ai", "x.com", "twitter.com"], builtin: true },
];

const TOOL_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

export function builtinTool(id: string): ToolSpec | undefined {
  return BUILTIN_TOOLS.find((tool) => tool.id === id);
}

function isAuthHost(host: string): boolean {
  if (host === "accounts.google.com" || host === "myaccount.google.com" || host === "accounts.youtube.com") return true;
  const suffixes = [
    "microsoftonline.com",
    "live.com",
    "apple.com",
    "icloud.com",
    "github.com",
    "auth0.com",
    "workos.com",
    "okta.com",
    "oktacdn.com",
    "duosecurity.com",
  ];
  if (suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) return true;
  if (host === "clerk.com" || host.endsWith(".clerk.com") || host === "clerk.accounts.dev" || host.endsWith(".clerk.accounts.dev")) return true;
  return false;
}

export function hostAllowed(hostname: string, toolHosts: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
  if (toolHosts.some((rule) => host === rule || host.endsWith(`.${rule}`))) return true;
  return isAuthHost(host);
}

export function navigationAllowed(url: string, toolHosts: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  return hostAllowed(parsed.hostname, toolHosts);
}

export function normalizeCustomTool(input: { id?: string; name?: string; url?: string; icon?: string }): ToolSpec | null {
  const name = (input.name ?? "").trim().slice(0, 40);
  const icon = (input.icon ?? "").trim().slice(0, 8) || name.slice(0, 1).toUpperCase() || "•";
  if (!name) return null;
  let parsed: URL;
  try {
    parsed = new URL((input.url ?? "").trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host.includes(".") || host === "127.0.0.1" || host.endsWith(".local")) return null;
  const bare = host.startsWith("www.") ? host.slice(4) : host;
  const id = (input.id && TOOL_ID.test(input.id) && !builtinTool(input.id) ? input.id : slugId(name));
  if (!TOOL_ID.test(id) || builtinTool(id)) return null;
  return {
    id,
    name,
    url: parsed.toString(),
    icon,
    hosts: [...new Set([host, bare])],
    builtin: false,
  };
}

function slugId(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "tool";
  return `${base}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeToolList(value: unknown): ToolSpec[] {
  if (!Array.isArray(value)) return [];
  const tools: ToolSpec[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as { id?: string; name?: string; url?: string; icon?: string };
    const tool = normalizeCustomTool(record);
    if (tool && !tools.some((existing) => existing.id === tool.id)) tools.push(tool);
  }
  return tools.slice(0, 24);
}
