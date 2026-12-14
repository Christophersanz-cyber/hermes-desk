import type { PhoneBridge } from "./phone-bridge";
import { PHONE_TOOLS, PHONE_TOOL_RULES, phoneMcpName } from "../shared/phone-tools";
import {
  unwrapUntrusted,
  type BotSees,
  type ContactSearch,
  type Conversation,
  type LegacyDraft,
  type PendingText,
  type PhoneTextsApi,
  type PhoneTextsList,
  type TextActionResult,
  type TextActionStatus,
  type TextContact,
  type TextMessage,
} from "../shared/phone-texts";

/**
 * Desktop side of the Texts panel. Every method here is reached only from the desktop UI (IPC) after the owner's click.
 * The brain never gets these: bridge.call/callText refuse desk tools and MCP never lists them.
 */

export const OLD_PHONE_NOTE = "Your phone app is older than 1.3.0, so approve the text on the phone. Update the Android app to approve here.";
export const NOT_CONNECTED_NOTE = "The phone is not connected.";
const CALL_CUT = 600;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function cut(text: string, limit = CALL_CUT): string {
  return text.length > limit ? text.slice(0, limit) + "…" : text;
}

export function parsePending(value: unknown): PendingText | null {
  const row = record(value);
  if (!row || typeof row.id !== "string" || !row.id || typeof row.number !== "string" || typeof row.body !== "string") return null;
  const ms = Number(row.expiresInMs);
  return {
    id: row.id,
    name: typeof row.name === "string" && row.name ? row.name : null,
    number: row.number,
    body: row.body,
    expiresInMs: Number.isFinite(ms) ? Math.max(0, ms) : 0,
  };
}

export function parsePendingList(value: unknown): PendingText[] {
  const rows = record(value)?.pending;
  if (!Array.isArray(rows)) return [];
  return rows.map(parsePending).filter((item): item is PendingText => item !== null);
}

export function parseContacts(value: unknown): TextContact[] {
  const rows = record(value)?.contacts;
  if (!Array.isArray(rows)) return [];
  const out: TextContact[] = [];
  for (const row of rows) {
    const item = record(row);
    if (!item || typeof item.number !== "string") continue;
    out.push({
      name: typeof item.name === "string" ? unwrapUntrusted(item.name) : "",
      number: item.number,
      label: typeof item.label === "string" ? item.label : "",
    });
  }
  return out;
}

/** Received texts, oldest first. The phone answers newest first. */
export function parseMessages(value: unknown): { messages: TextMessage[]; name: string } {
  const rows = record(value)?.messages;
  if (!Array.isArray(rows)) return { messages: [], name: "" };
  const items: TextMessage[] = [];
  for (const row of rows) {
    const item = record(row);
    if (!item) continue;
    const date = Number(item.date ?? item.postedAt);
    items.push({
      sender: typeof item.sender === "string" ? unwrapUntrusted(item.sender) : "",
      text: typeof item.text === "string" ? unwrapUntrusted(item.text) : "",
      at: Number.isFinite(date) && date > 0 ? date : null,
    });
  }
  const messages = items.reverse();
  messages.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  const name = messages.find((item) => item.sender)?.sender ?? "";
  return { messages, name };
}

function errorOf(value: unknown): string {
  const row = record(value);
  return row && typeof row.error === "string" ? row.error : "";
}

function failure(status: TextActionStatus, message: string, pending?: PendingText): TextActionResult {
  return pending ? { ok: false, status, message, pending } : { ok: false, status, message };
}

/** Errors every action shares. Null when the answer is not one of them. */
function commonError(error: string): TextActionResult | null {
  if (error === "unknown_tool") return failure("unsupported", OLD_PHONE_NOTE);
  if (error === "phone_not_connected") return failure("phone_not_connected", NOT_CONNECTED_NOTE);
  if (error === "phone_timeout") return failure("error", "The phone did not answer in time. Check the phone and try again.");
  if (error === "not_allowed") return failure("error", "That is not allowed here.");
  if (error.startsWith("permission_missing")) return failure("error", "The phone needs permission to send texts. Turn Texts on in the phone app.");
  return null;
}

export function mapEditResult(value: unknown): TextActionResult {
  const row = record(value);
  if (row?.ok === true) {
    const pending = parsePending(row.pending);
    return { ok: true, status: "edited", message: "Saved. Press Send when it reads right.", ...(pending ? { pending } : {}) };
  }
  const error = errorOf(value);
  const shared = commonError(error);
  if (shared) return shared;
  if (error === "not_waiting") return failure("not_waiting", "That text is no longer waiting.");
  if (error === "empty_body") return failure("error", "The text cannot be empty.");
  if (error === "body_too_long") return failure("error", "That text is too long.");
  return failure("error", "The phone could not change that text.");
}

export function mapConfirmResult(value: unknown): TextActionResult {
  const row = record(value);
  if (row?.ok === true) return { ok: true, status: "sent", message: "Sent." };
  const error = errorOf(value);
  const shared = commonError(error);
  if (shared) return shared;
  if (error === "body_changed") return failure("changed", "The text changed on the phone. Review it again.", parsePending(row?.pending) ?? undefined);
  if (error === "not_waiting") return failure("not_waiting", "That text is no longer waiting.");
  if (error === "body_required") return failure("error", "The text cannot be empty.");
  const status = row && typeof row.status === "string" ? row.status : "";
  if (status === "expired") return failure("expired", "It expired before it was sent.");
  if (status === "cancelled") return failure("cancelled", "It was cancelled.");
  if (status === "failed") return failure("failed", "The phone could not send it.");
  return failure("error", "The phone could not send that text.");
}

export function mapCancelResult(value: unknown): TextActionResult {
  const row = record(value);
  if (row?.ok === true) return { ok: true, status: "cancelled", message: "Cancelled. Nothing was sent." };
  const error = errorOf(value);
  const shared = commonError(error);
  if (shared) return shared;
  if (error === "not_waiting") return failure("not_waiting", "That text is no longer waiting.");
  return failure("error", "The phone could not cancel that text.");
}

export class PhoneTexts implements PhoneTextsApi {
  constructor(private readonly bridge: PhoneBridge, private readonly now: () => number = Date.now) {}

  list = async (): Promise<PhoneTextsList> => {
    const phoneConnected = this.bridge.connected();
    if (!phoneConnected) return { phoneConnected, supported: true, pending: [], legacyDrafts: [], note: NOT_CONNECTED_NOTE };
    const answer = await this.bridge.callDesk("listPendingTexts", {});
    const error = errorOf(answer);
    if (error === "unknown_tool") {
      const at = this.now();
      const legacyDrafts: LegacyDraft[] = this.bridge.inflightDrafts().map((draft) => ({ number: draft.number, body: draft.body, askedAgoMs: Math.max(0, at - draft.startedAt) }));
      return { phoneConnected, supported: false, pending: [], legacyDrafts, note: OLD_PHONE_NOTE };
    }
    if (record(answer)?.ok === true) return { phoneConnected, supported: true, pending: parsePendingList(answer), legacyDrafts: [], note: "" };
    const note = error === "phone_not_connected" ? NOT_CONNECTED_NOTE : commonError(error)?.message ?? "The phone could not list the waiting texts.";
    return { phoneConnected: error === "phone_not_connected" ? false : phoneConnected, supported: true, pending: [], legacyDrafts: [], note };
  };

  searchContacts = async (query: string): Promise<ContactSearch> => {
    const q = query.trim();
    if (!q) return { ok: false, contacts: [], error: "Type a name to search." };
    const answer = await this.bridge.call("searchContacts", { query: q });
    if (record(answer)?.ok === true) return { ok: true, contacts: parseContacts(answer), error: "" };
    return { ok: false, contacts: [], error: this.readError(answer, "contacts") };
  };

  conversation = async (number: string): Promise<Conversation> => {
    const given = number.trim();
    if (!given) return { ok: false, number: "", name: "", messages: [], error: "Pick a contact first." };
    const answer = await this.bridge.call("querySmsInbox", { number: given, limit: 15 });
    if (record(answer)?.ok === true) {
      const { messages, name } = parseMessages(answer);
      return { ok: true, number: given, name, messages, error: "" };
    }
    return { ok: false, number: given, name: "", messages: [], error: this.readError(answer, "texts") };
  };

  edit = async (id: string, body: string): Promise<TextActionResult> => {
    const bad = checkIdAndBody(id, body);
    if (bad) return bad;
    return mapEditResult(await this.bridge.callDesk("editText", { id, body }));
  };

  /** The owner pressed Send. Passes exactly the body the caller gives; the phone refuses if it no longer matches. */
  confirm = async (id: string, body: string): Promise<TextActionResult> => {
    const bad = checkIdAndBody(id, body);
    if (bad) return bad;
    return mapConfirmResult(await this.bridge.callDesk("confirmText", { id, body }));
  };

  cancel = async (id: string): Promise<TextActionResult> => {
    if (!id.trim()) return failure("error", "No text was chosen.");
    return mapCancelResult(await this.bridge.callDesk("cancelText", { id }));
  };

  botSees = async (number: string | null): Promise<BotSees> => {
    const given = number?.trim() ?? "";
    const context = given ? await this.bridge.textFor("querySmsInbox", { number: given, limit: 15 }) : "";
    return {
      rules: PHONE_TOOL_RULES,
      tools: PHONE_TOOLS.map((tool) => phoneMcpName(tool.name)),
      context,
      calls: this.bridge.recentBrainCalls().map((call) => ({
        at: call.at,
        tool: call.tool,
        args: cut(JSON.stringify(call.args) ?? ""),
        result: cut(call.result),
      })),
    };
  };

  private readError(answer: unknown, what: string): string {
    const error = errorOf(answer);
    if (error.startsWith("permission_missing")) return `Allow ${what} in the phone app first.`;
    const shared = commonError(error);
    if (shared) return shared.status === "unsupported" ? "The phone app cannot do that yet." : shared.message;
    return `The phone could not read ${what}.`;
  }
}

function checkIdAndBody(id: string, body: string): TextActionResult | null {
  if (!id.trim()) return failure("error", "No text was chosen.");
  if (!body.trim()) return failure("error", "The text cannot be empty.");
  return null;
}

const MAX_ID = 80;
const MAX_BODY = 1600;
const MAX_QUERY = 80;
const MAX_NUMBER = 40;

function str(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length <= max ? value : null;
}

const BAD: TextActionResult = { ok: false, status: "error", message: "That request was not valid." };
const NO_PHONE: TextActionResult = { ok: false, status: "phone_not_connected", message: NOT_CONNECTED_NOTE };

/**
 * The IPC handlers behind window.hermesDesk.phoneTexts, keyed by channel. All arguments are checked here
 * (strings, length caps) before anything reaches the phone. `texts()` is undefined when no companion runs.
 */
export function phoneTextsHandlers(texts: () => PhoneTextsApi | undefined): Record<string, (...args: unknown[]) => Promise<unknown>> {
  return {
    "phone-texts:list": async () => texts()?.list() ?? { phoneConnected: false, supported: true, pending: [], legacyDrafts: [], note: NOT_CONNECTED_NOTE },
    "phone-texts:contacts": async (query) => {
      const q = str(query, MAX_QUERY);
      if (q === null) return { ok: false, contacts: [], error: "That search was not valid." };
      return texts()?.searchContacts(q) ?? { ok: false, contacts: [], error: NOT_CONNECTED_NOTE };
    },
    "phone-texts:conversation": async (number) => {
      const n = str(number, MAX_NUMBER);
      if (n === null) return { ok: false, number: "", name: "", messages: [], error: "That number was not valid." };
      return texts()?.conversation(n) ?? { ok: false, number: n, name: "", messages: [], error: NOT_CONNECTED_NOTE };
    },
    "phone-texts:edit": async (id, body) => {
      const i = str(id, MAX_ID);
      const b = str(body, MAX_BODY);
      if (i === null || b === null) return BAD;
      return texts()?.edit(i, b) ?? NO_PHONE;
    },
    "phone-texts:confirm": async (id, body) => {
      const i = str(id, MAX_ID);
      const b = str(body, MAX_BODY);
      if (i === null || b === null) return BAD;
      return texts()?.confirm(i, b) ?? NO_PHONE;
    },
    "phone-texts:cancel": async (id) => {
      const i = str(id, MAX_ID);
      if (i === null) return BAD;
      return texts()?.cancel(i) ?? NO_PHONE;
    },
    "phone-texts:bot-sees": async (number) => {
      const n = number === null || number === undefined ? null : str(number, MAX_NUMBER);
      if (number !== null && number !== undefined && n === null) return { rules: PHONE_TOOL_RULES, tools: PHONE_TOOLS.map((tool) => phoneMcpName(tool.name)), context: "", calls: [] };
      return texts()?.botSees(n) ?? { rules: PHONE_TOOL_RULES, tools: PHONE_TOOLS.map((tool) => phoneMcpName(tool.name)), context: "", calls: [] };
    },
  };
}
