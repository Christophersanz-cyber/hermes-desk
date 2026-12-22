import type { RegistryTool, Risk, ToolKind } from "./registry";
import { endpointAllowed } from "./registry";

export type ConnectorAuth = "oauth" | "api-key" | "local";
export type ConnectorProvider = "google" | "microsoft" | "api-key" | "local";

export type ConnectorToolInfo = {
  id: string;
  name: string;
  readOnly: boolean;
};

export type ConnectorConsent = {
  accountType: string;
  allows: string[];
  denies: string[];
  scopes: string[];
};

export type ConnectorView = {
  id: string;
  connectorId: string;
  name: string;
  label: string;
  blurb: string;
  auth: ConnectorAuth;
  status: "connected" | "needs-sign-in" | "error" | "not-connected";
  multiple: boolean;
  needsTenant: boolean;
  tenant: string;
  identity: string;
  preferred: boolean;
  lastError: string;
  tools: ConnectorToolInfo[];
};

export type ConnectorTransport = "api" | "mcp" | "x-api" | "local";
export type LocalService = "ollama" | "docker" | "hermes" | "tailscale" | "";

export type ConnectorDef = {
  id: string;
  name: string;
  blurb: string;
  auth: ConnectorAuth;
  provider: ConnectorProvider;
  transport: ConnectorTransport;
  endpoint: string;
  risks: Risk[];
  multiple: boolean;
  needsTenant: boolean;
  local: LocalService;
  consent: ConnectorConsent;
  tools: ConnectorToolInfo[];
};

const STORAGE = "On Windows the token is stored in Windows Credential Manager for that account. A second encrypted copy stays in Elevate OS’s connector file so a refresh can run. Disconnect deletes both.";
const REVOKE_GOOGLE = "Disconnect asks Google to revoke the token, then deletes the copy on this computer.";
const REVOKE_LOCAL = "Disconnect deletes the saved key on this computer. Remove it in the service too if you want that service to forget it.";

function tool(id: string, name: string, readOnly: boolean): ConnectorToolInfo {
  return { id, name, readOnly };
}

export const CONNECTORS: ConnectorDef[] = [
  {
    id: "gmail",
    name: "Gmail",
    blurb: "Search and read mail, file it with labels, and make drafts. Sending waits for Approve.",
    auth: "oauth",
    provider: "google",
    transport: "api",
    endpoint: "https://gmail.googleapis.com/gmail/v1",
    risks: ["send"],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("search", "Search mail", true),
      tool("read", "Read a thread", true),
      tool("labels", "List and change labels", false),
      tool("draft", "Create a draft", false),
      tool("send", "Send mail after Approve", false),
    ],
    consent: {
      accountType: "Google account",
      allows: [
        "Read and search mail",
        "List labels",
        "Create drafts",
        "Change labels on a message",
        "Send mail only after you tap Approve",
      ],
      denies: [
        "Permanently delete mail",
        "Read Google Drive or Calendar from this connection",
      ],
      scopes: [
        "openid",
        "email",
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.compose",
        "https://www.googleapis.com/auth/gmail.modify",
        "https://www.googleapis.com/auth/gmail.send",
      ],
    },
  },
  {
    id: "gcalendar",
    name: "Google Calendar",
    blurb: "List events and find free time. Creating an event waits for Approve.",
    auth: "oauth",
    provider: "google",
    transport: "api",
    endpoint: "https://www.googleapis.com/calendar/v3",
    risks: ["send"],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("list", "List events", true),
      tool("free", "Find free time", true),
      tool("create", "Create an event after Approve", false),
    ],
    consent: {
      accountType: "Google account",
      allows: [
        "See events on the primary calendar",
        "Find free time",
        "Create an event only after you tap Approve",
      ],
      denies: ["Delete the calendar", "Read Gmail from this connection"],
      scopes: [
        "openid",
        "email",
        "https://www.googleapis.com/auth/calendar.readonly",
        "https://www.googleapis.com/auth/calendar.events",
      ],
    },
  },
  {
    id: "gdrive",
    name: "Google Drive",
    blurb: "Search files, download a file, and upload into a folder.",
    auth: "oauth",
    provider: "google",
    transport: "api",
    endpoint: "https://www.googleapis.com/drive/v3",
    risks: [],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("search", "Search files", true),
      tool("download", "Download a file", true),
      tool("upload", "Upload into a folder", false),
    ],
    consent: {
      accountType: "Google account",
      allows: [
        "Search and read files you can open",
        "Download a file",
        "Upload a file into a folder",
      ],
      denies: ["Delete files", "Change sharing on your whole Drive"],
      scopes: [
        "openid",
        "email",
        "https://www.googleapis.com/auth/drive.readonly",
        "https://www.googleapis.com/auth/drive.file",
      ],
    },
  },
  {
    id: "outlook",
    name: "Outlook",
    blurb: "Search and read mail, list folders, and make drafts. Sending waits for Approve.",
    auth: "oauth",
    provider: "microsoft",
    transport: "api",
    endpoint: "https://graph.microsoft.com/v1.0",
    risks: ["send"],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("search", "Search mail", true),
      tool("read", "Read a message", true),
      tool("labels", "List folders", true),
      tool("draft", "Create a draft", false),
      tool("send", "Send mail after Approve", false),
    ],
    consent: {
      accountType: "Microsoft account",
      allows: [
        "Read and search mail",
        "List mail folders",
        "Create drafts",
        "Send mail only after you tap Approve",
      ],
      denies: ["Read OneDrive from this connection", "Permanently delete a mailbox"],
      scopes: ["openid", "email", "offline_access", "Mail.Read", "Mail.ReadWrite", "Mail.Send"],
    },
  },
  {
    id: "outlook-calendar",
    name: "Outlook Calendar",
    blurb: "List events and find free time. Creating an event waits for Approve.",
    auth: "oauth",
    provider: "microsoft",
    transport: "api",
    endpoint: "https://graph.microsoft.com/v1.0",
    risks: ["send"],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("list", "List events", true),
      tool("free", "Find free time", true),
      tool("create", "Create an event after Approve", false),
    ],
    consent: {
      accountType: "Microsoft account",
      allows: [
        "See calendar events",
        "Find free time",
        "Create an event only after you tap Approve",
      ],
      denies: ["Delete the calendar", "Read Outlook mail from this connection"],
      scopes: ["openid", "email", "offline_access", "Calendars.Read", "Calendars.ReadWrite"],
    },
  },
  {
    id: "onedrive",
    name: "OneDrive",
    blurb: "Search files, download a file, and upload into a folder.",
    auth: "oauth",
    provider: "microsoft",
    transport: "api",
    endpoint: "https://graph.microsoft.com/v1.0",
    risks: [],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("search", "Search files", true),
      tool("download", "Download a file", true),
      tool("upload", "Upload into a folder", false),
    ],
    consent: {
      accountType: "Microsoft account",
      allows: ["Search files", "Download a file", "Upload a file into a folder"],
      denies: ["Delete files", "Read Outlook mail from this connection"],
      scopes: ["openid", "email", "offline_access", "Files.Read", "Files.ReadWrite"],
    },
  },
  {
    id: "github",
    name: "GitHub",
    blurb: "List repositories, issues, and pull requests with a personal access token.",
    auth: "api-key",
    provider: "api-key",
    transport: "api",
    endpoint: "https://api.github.com",
    risks: [],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("repos", "List repositories", true),
      tool("issues", "List issues", true),
      tool("pulls", "List pull requests", true),
    ],
    consent: {
      accountType: "GitHub personal access token",
      allows: ["List your repositories", "List issues", "List pull requests"],
      denies: ["Merge or delete a repository from this connection"],
      scopes: [],
    },
  },
  {
    id: "vercel",
    name: "Vercel",
    blurb: "List projects and recent deployments with a Vercel token.",
    auth: "api-key",
    provider: "api-key",
    transport: "api",
    endpoint: "https://api.vercel.com",
    risks: [],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("projects", "List projects", true),
      tool("deployments", "List deployments", true),
    ],
    consent: {
      accountType: "Vercel API token",
      allows: ["See your account", "List projects", "List recent deployments"],
      denies: ["Deploy or delete a project from this connection"],
      scopes: [],
    },
  },
  {
    id: "supabase",
    name: "Supabase",
    blurb: "List projects with a Supabase personal access token.",
    auth: "api-key",
    provider: "api-key",
    transport: "api",
    endpoint: "https://api.supabase.com",
    risks: [],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [tool("projects", "List projects", true)],
    consent: {
      accountType: "Supabase access token",
      allows: ["List projects on your account"],
      denies: ["Delete a project or change a database from this connection"],
      scopes: [],
    },
  },
  {
    id: "resend",
    name: "Resend",
    blurb: "List domains. Sending a message waits for Approve.",
    auth: "api-key",
    provider: "api-key",
    transport: "api",
    endpoint: "https://api.resend.com",
    risks: ["send"],
    multiple: true,
    needsTenant: false,
    local: "",
    tools: [
      tool("domains", "List domains", true),
      tool("send", "Send mail after Approve", false),
    ],
    consent: {
      accountType: "Resend API key",
      allows: ["List sending domains", "Send a message only after you tap Approve"],
      denies: ["Delete a domain"],
      scopes: [],
    },
  },
];

export function connectorStorage(): string {
  return STORAGE;
}

export function parseOAuthClientId(value: string): string {
  const text = value.trim();
  if (!text) return "";
  const fromJson = /"client_id"\s*:\s*"([^"]+)"/.exec(text);
  const candidate = (fromJson?.[1] || text).trim();
  if (!/^[A-Za-z0-9._~-]{8,200}$/.test(candidate)) return "";
  return candidate;
}

export function parseGoogleClientId(value: string): string {
  const id = parseOAuthClientId(value);
  return id.includes(".apps.googleusercontent.com") ? id : "";
}

export function parseMicrosoftClientId(value: string): string {
  const id = parseOAuthClientId(value);
  if (!id || id.includes(".apps.googleusercontent.com")) return "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : "";
}

export function oauthClientWrongProvider(provider: ConnectorProvider, clientId: string): string {
  const id = clientId.trim();
  if (!id) return "";
  if (provider === "microsoft" && (parseGoogleClientId(id) || id.includes(".apps.googleusercontent.com"))) {
    return "That ID is a Google OAuth client. Outlook, OneDrive, and Outlook Calendar need the Azure Application (client) ID under Microsoft client ID. A Google Desktop client ID will not sign in to Microsoft.";
  }
  if (provider === "google" && parseMicrosoftClientId(id)) {
    return "That ID looks like an Azure Application (client) ID. Gmail, Drive, and Calendar need a Google Desktop client ID ending in .apps.googleusercontent.com.";
  }
  return "";
}

export function parseOAuthClientSecret(value: string): string {
  const text = value.trim();
  if (!text) return "";
  const fromJson = /"client_secret"\s*:\s*"([^"]+)"/.exec(text);
  const candidate = (fromJson?.[1] || text).trim();
  if (!/^[A-Za-z0-9._~-]{8,400}$/.test(candidate)) return "";
  if (candidate.includes(".apps.googleusercontent.com")) return "";
  return candidate;
}

export function oauthClientConfigured(def: ConnectorDef, googleClientId = "", microsoftClientId = ""): boolean {
  if (def.auth !== "oauth") return true;
  if (def.provider === "google") return Boolean(googleClientId.trim());
  if (def.provider === "microsoft") return Boolean(microsoftClientId.trim());
  return true;
}

export const MICROSOFT_REDIRECT_URIS = [
  "http://localhost",
  "http://localhost/callback",
  "http://127.0.0.1",
  "http://127.0.0.1/callback",
] as const;

export function oauthClientHelp(provider: ConnectorProvider): string {
  if (provider === "google") {
    return "Add a Google client ID in Settings → Connectors → Sign-in apps. Create an OAuth client ID of type Desktop app (not Web, not an AI agent). Enable the Gmail API and the Google Calendar API. A second Gmail uses the same Client ID — do not replace it. If the consent screen is in Testing, add every Gmail as a Test user on the OAuth consent Audience page. Desktop JSON also has a client secret (GOCSPX-…); paste that too if Google signed you in but returned no token. Elevate OS uses http://127.0.0.1 on a loopback port with PKCE.";
  }
  if (provider === "microsoft") {
    return "Add a Microsoft client ID in Settings → Connectors → Sign-in apps. In Azure register a public client (Mobile and desktop applications) and paste the Application (client) ID — a GUID, not a Google client ID. Under Authentication add http://localhost and http://localhost/callback (no trailing slash). Turn on Allow public client flows. Elevate OS sends http://localhost:<random-port>/callback. Azure matches any port on http://localhost for public clients; http://127.0.0.1 does not. Continue does not open Microsoft until that ID is saved.";
  }
  return "Add the client ID in Settings → Connectors → Sign-in apps before connecting.";
}

export function connectorDisconnect(def: ConnectorDef): string {
  return def.provider === "google" ? REVOKE_GOOGLE : REVOKE_LOCAL;
}

export function connectorById(id: string): ConnectorDef | undefined {
  return CONNECTORS.find((item) => item.id === id);
}

export function microsoftEndpoint(connectorId: string, tenant: string): string {
  const def = connectorById(connectorId);
  if (!def || def.provider !== "microsoft") return "";
  const clean = tenant.trim() || "common";
  if (!/^[A-Za-z0-9-]{1,64}$/.test(clean)) return "";
  return `https://login.microsoftonline.com/${clean}/oauth2/v2.0`;
}

export function connectorEndpoint(def: ConnectorDef): string {
  return endpointAllowed(def.endpoint) ? def.endpoint : "";
}

export function connectorKind(def: ConnectorDef): ToolKind {
  if (def.risks.includes("send") && def.id !== "gcalendar" && def.id !== "outlook-calendar") return "mail";
  return "task";
}

export function connectorCapability(def: ConnectorDef, connected: boolean): RegistryTool | null {
  const endpoint = connectorEndpoint(def);
  if (!endpoint || !connected) return null;
  return {
    id: def.id,
    name: def.name,
    kind: connectorKind(def),
    invoke: "http",
    command: "",
    endpoint,
    profile: "",
    risks: def.risks,
    runnable: true,
    enabled: true,
    custom: false,
  };
}

export type AccountPick = { id: string; label: string; identity: string; preferred: boolean };

export function accountFromInput(input: string): { account: string; text: string } {
  const match = input.match(/(?:^|\n)\s*account\s*[:=]\s*([^\n]+)/i);
  if (!match) return { account: "", text: input };
  return { account: match[1].trim(), text: input.replace(match[0], "").trim() };
}

export function pickConnectorAccount(accounts: AccountPick[], requested: string): { id: string } | { ask: string } {
  const named = requested.trim().toLowerCase();
  if (named) {
    const found = accounts.find((item) =>
      item.id.toLowerCase() === named
      || item.label.toLowerCase() === named
      || item.identity.toLowerCase() === named);
    if (!found) {
      const names = accounts.map((item) => item.label || item.identity || item.id).join(", ");
      return { ask: names ? `Elevate OS does not have that account. Connected accounts: ${names}.` : "Connect an account in Settings, on the Connectors page." };
    }
    return { id: found.id };
  }
  if (accounts.length === 1) return { id: accounts[0].id };
  const preferred = accounts.find((item) => item.preferred);
  if (preferred) return { id: preferred.id };
  const names = accounts.map((item) => item.label || item.identity || item.id).join(", ");
  return { ask: `Which account should Elevate OS use? ${names}. Set a default on the Connectors page, or name one.` };
}

export function connectorCredentialTarget(accountId: string): string {
  const id = accountId.replace(/[^a-z0-9-]/gi, "").slice(0, 40);
  return `Elevate OS connector ${id}`;
}
