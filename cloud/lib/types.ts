export type ChatEvent =
  | { type: "status"; text: string; notice?: boolean }
  | { type: "delta"; text: string }
  | { type: "approval"; id: string; text: string }
  | { type: "tool"; name: string }
  | { type: "step"; tool: string; input: string; result: string; state: "running" | "done" | "denied" }
  | { type: "done"; text: string }
  | { type: "error"; text: string };

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
};

export type Profile = {
  id: string;
  displayName: string;
  updatedAt: string;
  createdAt: string;
};

export type BotSource = "cloud" | "laptop";

export type Bot = {
  id: string;
  userId: string;
  slug: string;
  displayName: string;
  title: string;
  avatarUrl: string;
  systemPrompt: string;
  model: string | null;
  needsLaptop: boolean;
  pinned: boolean;
  protected: boolean;
  source: BotSource;
  updatedAt: string;
  createdAt: string;
};

export type LaptopBotInput = {
  slug: string;
  displayName: string;
  title: string;
  pinned: boolean;
  protected: boolean;
};

export type Chat = {
  id: string;
  userId: string;
  botId: string;
  title: string;
  updatedAt: string;
  createdAt: string;
};

export type MessageRole = "user" | "assistant" | "system" | "tool";
export type MessageStatus = "pending" | "streaming" | "done" | "error" | "stopped";

export type Message = {
  id: string;
  userId: string;
  chatId: string;
  role: MessageRole;
  text: string;
  status: MessageStatus;
  provider: string | null;
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  jobId: string | null;
  clientId: string | null;
  createdAt: string;
};

export type NewMessage = {
  userId: string;
  chatId: string;
  role: MessageRole;
  text: string;
  status: MessageStatus;
  provider?: string | null;
  model?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  jobId?: string | null;
  clientId?: string | null;
};

export type MessagePatch = {
  text?: string;
  status?: MessageStatus;
  provider?: string | null;
  model?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  jobId?: string | null;
};

export type Device = {
  id: string;
  userId: string;
  kind: "android" | "web";
  label: string;
  lastSeenAt: string;
  pushToken: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type Worker = {
  id: string;
  userId: string;
  label: string;
  tokenHash: string;
  capabilities: string[];
  version: string;
  lastSeenAt: string;
  revokedAt: string | null;
  createdAt: string;
};

export type JobStatus = "queued" | "claimed" | "running" | "done" | "error" | "cancelled" | "expired";

export type JobApproval = {
  id: string;
  approve: boolean;
  delivered: boolean;
};

export type Job = {
  id: string;
  userId: string;
  workerId: string | null;
  kind: string;
  payload: Record<string, unknown>;
  status: JobStatus;
  result: Record<string, unknown> | null;
  approval: JobApproval | null;
  claimedAt: string | null;
  finishedAt: string | null;
  expiresAt: string;
  createdAt: string;
};

export type StoredEvent = {
  id: string;
  userId: string;
  jobId: string;
  seq: number;
  event: ChatEvent;
  createdAt: string;
};

export type UsageEntry = {
  id: string;
  userId: string;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  estCostUsd: number;
  createdAt: string;
};

export type ConnectionState = "Connected" | "Not connected";

export type Connector = {
  id: string;
  name: string;
  state: ConnectionState;
};
