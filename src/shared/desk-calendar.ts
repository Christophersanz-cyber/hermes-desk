export type DeskCalendarConnectorId = "gcalendar" | "outlook-calendar";

export type DeskCalendarFailureKind = "sign-in" | "api-disabled" | "permission" | "offline" | "unknown";

export type DeskCalendarPrefs = {
  hidden: string[];
  main: string;
};

export type DeskCalendarAccount = {
  id: string;
  connectorId: DeskCalendarConnectorId;
  label: string;
  identity: string;
  status: "connected" | "needs-sign-in" | "error" | "not-connected";
};

export type DeskCalendarSourceView = {
  id: string;
  connectorId: DeskCalendarConnectorId;
  name: string;
  identity: string;
  visible: boolean;
  main: boolean;
};

export type DeskCalendarSourceFailure = {
  sourceId: string;
  connectorId: DeskCalendarConnectorId;
  name: string;
  kind: DeskCalendarFailureKind;
  message: string;
  nextStep: string;
};

export type DeskCalendarRailSnapshot = {
  events: import("./desk-brief").DeskCalendarEvent[];
  sources: DeskCalendarSourceView[];
  failures: DeskCalendarSourceFailure[];
  prefs: DeskCalendarPrefs;
};

export const DEFAULT_CALENDAR_PREFS: DeskCalendarPrefs = { hidden: [], main: "" };

const ACCOUNT_ID = /^[a-z][a-z0-9-]{0,40}$/;

export function cleanCalendarPrefs(value: unknown): DeskCalendarPrefs {
  if (!value || typeof value !== "object") return { ...DEFAULT_CALENDAR_PREFS };
  const row = value as { hidden?: unknown; main?: unknown };
  const hidden = Array.isArray(row.hidden)
    ? [...new Set(row.hidden.map(String).filter((id) => ACCOUNT_ID.test(id)))].slice(0, 24)
    : [];
  const main = typeof row.main === "string" && ACCOUNT_ID.test(row.main) ? row.main : "";
  return { hidden, main };
}

export function calendarConnectorName(connectorId: DeskCalendarConnectorId): string {
  return connectorId === "gcalendar" ? "Google Calendar" : "Outlook Calendar";
}

export function calendarSourceTitle(account: Pick<DeskCalendarAccount, "connectorId" | "label" | "identity">): string {
  const base = calendarConnectorName(account.connectorId);
  const who = account.label.trim() || account.identity.trim();
  return who ? `${base} · ${who}` : base;
}

export function defaultMainCalendarId(accounts: readonly Pick<DeskCalendarAccount, "id" | "connectorId">[]): string {
  const google = accounts.find((account) => account.connectorId === "gcalendar");
  if (google) return google.id;
  return accounts[0]?.id ?? "";
}

export function resolveCalendarPrefs(
  prefs: DeskCalendarPrefs,
  accounts: readonly Pick<DeskCalendarAccount, "id" | "connectorId">[],
): DeskCalendarPrefs {
  const ids = new Set(accounts.map((account) => account.id));
  const hidden = prefs.hidden.filter((id) => ids.has(id));
  const main = ids.has(prefs.main) ? prefs.main : defaultMainCalendarId(accounts);
  return { hidden, main };
}

export function calendarFailureCopy(
  kind: DeskCalendarFailureKind,
  connectorId: DeskCalendarConnectorId,
): { message: string; nextStep: string } {
  const name = calendarConnectorName(connectorId);
  if (kind === "sign-in") {
    return {
      message: `${name} needs you to sign in again.`,
      nextStep: "Open Settings → Connectors and sign in again.",
    };
  }
  if (kind === "api-disabled") {
    return {
      message: "Calendar access is not turned on for the Google project.",
      nextStep: "Turn on the Google Calendar API for this Google project, then retry.",
    };
  }
  if (kind === "permission") {
    return {
      message: `${name} is missing calendar permission.`,
      nextStep: "Open Settings → Connectors, sign in again, and allow calendar access.",
    };
  }
  if (kind === "offline") {
    return {
      message: `${name} could not be reached.`,
      nextStep: "Check the network, then retry. Other calendars still show.",
    };
  }
  return {
    message: `${name} could not load events.`,
    nextStep: "Retry in a moment. If it keeps failing, open Settings → Connectors.",
  };
}

function errorBlob(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const row = body as {
    error?: unknown;
    error_description?: unknown;
    message?: unknown;
    status?: unknown;
  };
  const parts: string[] = [];
  if (typeof row.error === "string") parts.push(row.error);
  if (typeof row.error_description === "string") parts.push(row.error_description);
  if (typeof row.message === "string") parts.push(row.message);
  if (typeof row.status === "string") parts.push(row.status);
  if (row.error && typeof row.error === "object") {
    const nested = row.error as {
      message?: unknown;
      status?: unknown;
      errors?: { reason?: unknown; message?: unknown }[];
      details?: { reason?: unknown }[];
    };
    if (typeof nested.message === "string") parts.push(nested.message);
    if (typeof nested.status === "string") parts.push(nested.status);
    for (const item of nested.errors ?? []) {
      if (typeof item.reason === "string") parts.push(item.reason);
      if (typeof item.message === "string") parts.push(item.message);
    }
    for (const item of nested.details ?? []) {
      if (typeof item.reason === "string") parts.push(item.reason);
    }
  }
  return parts.join(" ").toLowerCase();
}

export function classifyCalendarHttpFailure(
  connectorId: DeskCalendarConnectorId,
  status: number,
  body: unknown,
): DeskCalendarFailureKind {
  const blob = errorBlob(body);
  if (
    blob.includes("accessnotconfigured")
    || blob.includes("service_disabled")
    || blob.includes("has not been used in project")
    || blob.includes("api has not been used")
    || blob.includes("is disabled")
  ) {
    return "api-disabled";
  }
  if (
    status === 401
    || blob.includes("invalid_grant")
    || blob.includes("invalid credentials")
    || blob.includes("unauthenticated")
    || blob.includes("autherror")
  ) {
    return "sign-in";
  }
  if (
    status === 403
    || blob.includes("insufficientpermissions")
    || blob.includes("insufficient permission")
    || blob.includes("access_token_scope_insufficient")
    || blob.includes("forbidden")
  ) {
    return connectorId === "gcalendar" && (blob.includes("calendar") && blob.includes("disabled"))
      ? "api-disabled"
      : "permission";
  }
  if (status === 0 || status >= 500 || status === 429) return "offline";
  return "unknown";
}

export function classifyCalendarThrownFailure(error: unknown): DeskCalendarFailureKind {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error ?? "").toLowerCase();
  if (
    message.includes("fetch failed")
    || message.includes("network")
    || message.includes("enotfound")
    || message.includes("econnrefused")
    || message.includes("econnreset")
    || message.includes("timeout")
    || message.includes("offline")
    || message.includes("abort")
  ) {
    return "offline";
  }
  return "unknown";
}

export function isCalendarConnectorId(value: string): value is DeskCalendarConnectorId {
  return value === "gcalendar" || value === "outlook-calendar";
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateOnlyCalendarValue(value: string): boolean {
  return DATE_ONLY.test(value);
}

/** Google all-day events use YYYY-MM-DD. Parse those as a local calendar day, not UTC midnight. */
export function parseCalendarInstant(value: string): Date {
  const match = DATE_ONLY.exec(value);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(value);
}

export function formatCalendarInstant(value: string): string {
  const date = parseCalendarInstant(value);
  if (Number.isNaN(date.getTime())) return value;
  if (isDateOnlyCalendarValue(value)) return date.toLocaleDateString();
  return date.toLocaleString();
}
