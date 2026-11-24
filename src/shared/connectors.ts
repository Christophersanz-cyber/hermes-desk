import type { RegistryTool, Risk, ToolKind } from "./registry";
import { endpointAllowed } from "./registry";

export type ConnectorAuth = "oauth" | "api-key" | "local";

export type ConnectorView = {
  id: string;
  connectorId: string;
  name: string;
  label: string;
  blurb: string;
  auth: ConnectorAuth;
  status: "connected" | "not-connected";
  multiple: boolean;
  needsTenant: boolean;
  tenant: string;
};
export type ConnectorTransport = "mcp" | "x-api" | "local";
export type LocalService = "ollama" | "docker" | "hermes" | "tailscale" | "";

export type ConnectorDef = {
  id: string;
  name: string;
  blurb: string;
  auth: ConnectorAuth;
  transport: ConnectorTransport;
  endpoint: string;
  risks: Risk[];
  multiple: boolean;
  needsTenant: boolean;
  local: LocalService;
};

export const CONNECTORS: ConnectorDef[] = [
  { id: "gmail", name: "Gmail", blurb: "Google’s Gmail MCP. Each account signs in on its own.", auth: "oauth", transport: "mcp", endpoint: "https://gmailmcp.googleapis.com/mcp/v1", risks: ["send", "delete"], multiple: true, needsTenant: false, local: "" },
  { id: "gcalendar", name: "Google Calendar", blurb: "Google’s Calendar MCP.", auth: "oauth", transport: "mcp", endpoint: "https://calendarmcp.googleapis.com/mcp/v1", risks: ["delete"], multiple: true, needsTenant: false, local: "" },
  { id: "gdrive", name: "Google Drive", blurb: "Google’s Drive MCP. Each account signs in on its own.", auth: "oauth", transport: "mcp", endpoint: "https://drivemcp.googleapis.com/mcp/v1", risks: ["delete"], multiple: true, needsTenant: false, local: "" },
  { id: "outlook", name: "Outlook", blurb: "Microsoft 365 Mail MCP. Paste the tenant id from your work or school account.", auth: "oauth", transport: "mcp", endpoint: "", risks: ["send", "delete"], multiple: true, needsTenant: true, local: "" },
  { id: "outlook-calendar", name: "Outlook Calendar", blurb: "Microsoft 365 Calendar MCP. Uses the same kind of tenant id as Outlook mail.", auth: "oauth", transport: "mcp", endpoint: "", risks: ["delete"], multiple: true, needsTenant: true, local: "" },
  { id: "onedrive", name: "OneDrive", blurb: "Microsoft’s OneDrive and SharePoint MCP. Uses your tenant id.", auth: "oauth", transport: "mcp", endpoint: "", risks: ["delete"], multiple: true, needsTenant: true, local: "" },
  { id: "github", name: "GitHub", blurb: "GitHub’s remote MCP. Sign in, or paste a personal access token.", auth: "oauth", transport: "mcp", endpoint: "https://api.githubcopilot.com/mcp/", risks: ["push", "delete"], multiple: false, needsTenant: false, local: "" },
  { id: "vercel", name: "Vercel", blurb: "Vercel’s remote MCP.", auth: "oauth", transport: "mcp", endpoint: "https://mcp.vercel.com", risks: ["deploy", "spend"], multiple: false, needsTenant: false, local: "" },
  { id: "supabase", name: "Supabase", blurb: "Supabase’s remote MCP.", auth: "oauth", transport: "mcp", endpoint: "https://mcp.supabase.com/mcp", risks: ["delete"], multiple: false, needsTenant: false, local: "" },
  { id: "resend", name: "Resend", blurb: "Resend’s remote MCP. Sign in, or paste an API key.", auth: "oauth", transport: "mcp", endpoint: "https://mcp.resend.com/mcp", risks: ["send"], multiple: false, needsTenant: false, local: "" },
  { id: "agentmail", name: "AgentMail", blurb: "AgentMail’s remote MCP.", auth: "oauth", transport: "mcp", endpoint: "https://mcp.agentmail.to/mcp", risks: ["send"], multiple: false, needsTenant: false, local: "" },
  { id: "wix", name: "Wix", blurb: "Wix’s remote MCP.", auth: "oauth", transport: "mcp", endpoint: "https://mcp.wix.com/mcp", risks: ["deploy"], multiple: false, needsTenant: false, local: "" },
  { id: "x", name: "X", blurb: "X API key from the X developer portal. My Bot does not use an xAI key.", auth: "api-key", transport: "x-api", endpoint: "https://api.x.com/2", risks: ["send"], multiple: false, needsTenant: false, local: "" },
  { id: "tailscale", name: "Tailscale", blurb: "Uses the Tailscale program on this computer.", auth: "local", transport: "local", endpoint: "", risks: [], multiple: false, needsTenant: false, local: "tailscale" },
  { id: "ollama", name: "Ollama", blurb: "Local models at 127.0.0.1:11434.", auth: "local", transport: "local", endpoint: "http://127.0.0.1:11434", risks: [], multiple: false, needsTenant: false, local: "ollama" },
  { id: "docker", name: "Docker", blurb: "Shows whether Docker is installed. My Bot does not run Docker commands.", auth: "local", transport: "local", endpoint: "", risks: ["delete"], multiple: false, needsTenant: false, local: "docker" },
  { id: "hermes", name: "Hermes", blurb: "The Hermes gateway already on this computer.", auth: "local", transport: "local", endpoint: "", risks: [], multiple: false, needsTenant: false, local: "hermes" },
];

const TENANT = /^[0-9a-fA-F-]{8,64}$/;

const MICROSOFT: Record<string, string> = {
  outlook: "mcp_MailTools",
  "outlook-calendar": "mcp_CalendarTools",
  onedrive: "mcp_ODSPRemoteServer",
};

export function connectorById(id: string): ConnectorDef | undefined {
  return CONNECTORS.find((item) => item.id === id);
}

export function microsoftEndpoint(connectorId: string, tenant: string): string {
  const server = MICROSOFT[connectorId];
  const clean = tenant.trim();
  if (!server || !TENANT.test(clean)) return "";
  return `https://agent365.svc.cloud.microsoft/agents/tenants/${clean}/servers/${server}`;
}

export function connectorEndpoint(def: ConnectorDef, tenant: string): string {
  if (def.transport === "local") return def.endpoint;
  if (def.needsTenant) return microsoftEndpoint(def.id, tenant);
  return endpointAllowed(def.endpoint) ? def.endpoint : "";
}

export function connectorKind(def: ConnectorDef): ToolKind {
  if (def.risks.includes("send")) return "mail";
  if (def.risks.includes("deploy")) return "deploy";
  return "task";
}

export function connectorCapability(def: ConnectorDef, account: { id: string; label: string; tenant: string }, connected: boolean): RegistryTool | null {
  if (def.transport === "local") return null;
  const endpoint = connectorEndpoint(def, account.tenant);
  if (!endpoint || !connected) return null;
  const label = account.label.trim();
  return {
    id: account.id,
    name: label ? `${def.name} (${label})` : def.name,
    kind: connectorKind(def),
    invoke: def.transport === "x-api" ? "http" : "mcp",
    command: "",
    endpoint,
    profile: "",
    risks: def.risks,
    runnable: true,
    enabled: true,
    custom: false,
  };
}
