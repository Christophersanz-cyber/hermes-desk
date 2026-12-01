export const ORCHESTRATOR_ID = "my-bot";

export const TOOL_KINDS = ["chat", "task", "code", "search", "deploy", "mail", "local-model"] as const;
export type ToolKind = (typeof TOOL_KINDS)[number];

export const INVOKE_KINDS = ["hermes", "cli", "http", "mcp", "ollama", "webview", "t3"] as const;
export type InvokeKind = (typeof INVOKE_KINDS)[number];

export const RISKS = ["spend", "send", "delete", "deploy", "push"] as const;
export type Risk = (typeof RISKS)[number];

export type Connection = "connected" | "not-connected" | "opens-in-view";

export type RegistryTool = {
  id: string;
  name: string;
  kind: ToolKind;
  invoke: InvokeKind;
  command: string;
  endpoint: string;
  profile: string;
  risks: Risk[];
  runnable: boolean;
  enabled: boolean;
  custom: boolean;
};

export type CustomCapabilityInput = {
  name?: string;
  kind?: string;
  invoke?: string;
  target?: string;
  risks?: string[];
};

export type HostProbe = {
  claudeCli: boolean;
  codexCli: boolean;
  grokCli: boolean;
  cursorAgentCli: boolean;
  dockerCli: boolean;
  tailscaleCli: boolean;
  ollama: boolean;
  hermes: boolean;
  anthropicKey: boolean;
  cursorKey: boolean;
  /** false when Hermes reports no Nous Portal sign-in. Undefined means not checked. */
  nousAuth?: boolean;
  /** Hermes profile slugs on this computer. Undefined means not checked. */
  profiles?: string[];
};

const ID = /^[a-z][a-z0-9-]{0,40}$/;

function tool(partial: Omit<RegistryTool, "command" | "endpoint" | "profile" | "enabled" | "custom"> & Partial<Pick<RegistryTool, "command" | "endpoint" | "profile">>): RegistryTool {
  return {
    command: "",
    endpoint: "",
    profile: "",
    enabled: true,
    custom: false,
    ...partial,
  };
}

export const BUILTIN_CAPABILITIES: RegistryTool[] = [
  tool({ id: "search", name: "Web search", kind: "search", invoke: "hermes", profile: "default", risks: [], runnable: true }),
  tool({ id: "hermes", name: "Hermes", kind: "chat", invoke: "hermes", profile: "default", risks: [], runnable: true }),
  tool({ id: "front-desk", name: "Front Desk", kind: "chat", invoke: "hermes", profile: "front-desk", risks: [], runnable: true }),
  tool({ id: "mail", name: "Mail", kind: "mail", invoke: "hermes", profile: "mail", risks: ["send"], runnable: true }),
  tool({ id: "cursor", name: "Cursor", kind: "code", invoke: "cli", command: "cursor-agent", risks: ["push"], runnable: true }),
  tool({ id: "claude", name: "Claude Code", kind: "code", invoke: "cli", command: "claude", risks: ["push"], runnable: true }),
  tool({ id: "codex", name: "Codex", kind: "code", invoke: "cli", command: "codex", risks: ["push"], runnable: true }),
  tool({ id: "chatgpt", name: "ChatGPT", kind: "chat", invoke: "webview", endpoint: "https://chatgpt.com", risks: [], runnable: true }),
  tool({ id: "grok", name: "Grok", kind: "chat", invoke: "webview", risks: [], runnable: true }),
  tool({ id: "supabase", name: "Supabase", kind: "task", invoke: "webview", risks: ["delete"], runnable: true }),
  tool({ id: "vercel", name: "Vercel", kind: "deploy", invoke: "webview", risks: ["deploy", "spend"], runnable: true }),
  tool({ id: "resend", name: "Resend", kind: "mail", invoke: "webview", risks: ["send"], runnable: true }),
  tool({ id: "tailscale", name: "Tailscale", kind: "task", invoke: "webview", risks: [], runnable: true }),
  tool({ id: "nous", name: "Nous", kind: "chat", invoke: "hermes", profile: "default", risks: [], runnable: true }),
  tool({ id: "ollama", name: "Ollama", kind: "local-model", invoke: "ollama", endpoint: "http://127.0.0.1:11434", risks: [], runnable: true }),
  tool({ id: "imagine", name: "Your Imagination", kind: "task", invoke: "http", endpoint: "http://127.0.0.1:7860", risks: ["delete"], runnable: true }),
  tool({ id: "docker", name: "Docker", kind: "task", invoke: "cli", command: "docker", risks: ["delete"], runnable: false }),
  tool({ id: "t3", name: "T3 Code", kind: "code", invoke: "t3", risks: ["push"], runnable: true }),
];

export function emptyProbe(): HostProbe {
  return {
    claudeCli: false,
    codexCli: false,
    grokCli: false,
    cursorAgentCli: false,
    dockerCli: false,
    tailscaleCli: false,
    ollama: false,
    hermes: false,
    anthropicKey: false,
    cursorKey: false,
  };
}

export type LiveLinks = {
  github: boolean;
  vercel: boolean;
  supabase: boolean;
  resend: boolean;
  imagination: boolean;
  cursor: boolean;
  t3: boolean;
};

export function emptyLive(): LiveLinks {
  return { github: false, vercel: false, supabase: false, resend: false, imagination: false, cursor: false, t3: false };
}

const LIVE_TOOL: Record<string, keyof LiveLinks> = {
  github: "github",
  vercel: "vercel",
  supabase: "supabase",
  resend: "resend",
  imagine: "imagination",
  "your-imagination": "imagination",
  cursor: "cursor",
  t3: "t3",
};

export function connectionFor(entry: RegistryTool, probe: HostProbe, live: LiveLinks = emptyLive()): Connection {
  const liveKey = LIVE_TOOL[entry.id];
  if (liveKey) return live[liveKey] ? "connected" : "not-connected";
  if (entry.invoke === "webview") return "opens-in-view";
  if (entry.invoke === "ollama") return probe.ollama ? "connected" : "not-connected";
  if (entry.invoke === "hermes") {
    if (!probe.hermes) return "not-connected";
    if (entry.id === "nous" && probe.nousAuth === false) return "not-connected";
    if (probe.profiles && entry.profile && entry.profile !== "default" && !probe.profiles.includes(entry.profile)) return "not-connected";
    return "connected";
  }
  if (entry.command === "claude") return probe.claudeCli || probe.anthropicKey ? "connected" : "not-connected";
  if (entry.command === "codex") return probe.codexCli ? "connected" : "not-connected";
  if (entry.command === "grok") return probe.grokCli ? "connected" : "not-connected";
  if (entry.command === "cursor-agent") return probe.cursorAgentCli || probe.cursorKey ? "connected" : "not-connected";
  if (entry.command === "docker") return probe.dockerCli ? "connected" : "not-connected";
  if (entry.invoke === "cli") return "not-connected";
  if (entry.invoke === "http" || entry.invoke === "mcp") return entry.endpoint ? "connected" : "not-connected";
  return "not-connected";
}

function blockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === "x.ai" || host.endsWith(".x.ai") || host === "api.x.ai" || host === "grok.com" || host.endsWith(".grok.com");
}

export function endpointAllowed(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return false;
  }
  if (parsed.username || parsed.password || blockedHost(parsed.hostname)) return false;
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol !== "http:") return false;
  return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
}

export function commandAllowed(value: string): boolean {
  const command = value.trim();
  if (!command || command.length > 240) return false;
  if (/[\0\r\n&|;<>`$]/.test(command)) return false;
  if (command.includes("..")) return false;
  return true;
}

function risksFrom(value: string[] | undefined): Risk[] {
  const found = new Set<Risk>();
  for (const item of value ?? []) {
    if ((RISKS as readonly string[]).includes(item)) found.add(item as Risk);
  }
  return [...found];
}

export function customCapability(input: CustomCapabilityInput, taken: ReadonlySet<string>): RegistryTool | null {
  const name = (input.name ?? "").trim().slice(0, 60);
  const invoke = input.invoke === "cli" || input.invoke === "http" || input.invoke === "mcp" ? input.invoke : "";
  const kind = (TOOL_KINDS as readonly string[]).includes(input.kind ?? "") ? input.kind as ToolKind : "";
  const target = (input.target ?? "").trim();
  if (!name || !invoke || !kind) return null;
  if (invoke === "cli" && !commandAllowed(target)) return null;
  if (invoke !== "cli" && !endpointAllowed(target)) return null;
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "tool";
  let id = base;
  let n = 2;
  while (taken.has(id) || !ID.test(id)) {
    id = `${base}-${n}`.slice(0, 41);
    n += 1;
    if (n > 20) return null;
  }
  return {
    id,
    name,
    kind,
    invoke,
    command: invoke === "cli" ? target : "",
    endpoint: invoke === "cli" ? "" : target,
    profile: "",
    risks: risksFrom(input.risks),
    runnable: true,
    enabled: true,
    custom: true,
  };
}

export function hermesProfileBots<T extends { slug: string }>(bots: readonly T[]): T[] {
  return bots.filter((bot) => bot.slug !== ORCHESTRATOR_ID);
}

export function profileCapability(slug: string, name: string): RegistryTool {
  return {
    id: slug,
    name,
    kind: slug === "mail" ? "mail" : "chat",
    invoke: "hermes",
    command: "",
    endpoint: "",
    profile: slug,
    risks: slug === "mail" ? ["send"] : [],
    runnable: true,
    enabled: true,
    custom: false,
  };
}

export function assembleRegistry(options: {
  disabled?: readonly string[];
  custom?: RegistryTool[];
  profiles?: { slug: string; name: string }[];
}): RegistryTool[] {
  const disabled = new Set(options.disabled ?? []);
  const seen = new Set(BUILTIN_CAPABILITIES.map((entry) => entry.id));
  const extras = (options.profiles ?? [])
    .filter((profile) => profile.slug !== ORCHESTRATOR_ID && !seen.has(profile.slug))
    .map((profile) => profileCapability(profile.slug, profile.name));
  return [...BUILTIN_CAPABILITIES, ...extras, ...(options.custom ?? [])].map((entry) => ({
    ...entry,
    enabled: entry.enabled && !disabled.has(entry.id),
  }));
}
