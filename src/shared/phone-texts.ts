/**
 * Texts side panel (0.15.0): the types shared by the desktop service, the preload bridge and the renderer.
 *
 * SAFETY MODEL (never weaken):
 *  - The brain (Claude/Codex/Hermes) can only reach PHONE_TOOLS (phone-tools.ts). It can ask for a text with sendSms; it can NEVER
 *    list, edit, confirm or cancel a pending text. Those four DESK tools are callable only from the desktop UI through the
 *    PhoneTexts service (src/hermes/phone-texts.ts) after a click by the owner.
 *  - confirmText carries the exact body the owner saw. The phone sends only if it still matches what is stored.
 *  - Old phones answer unknown_tool for the desk tools: the panel then says approval is on the phone (the phone card still works).
 */
export type DeskPhoneToolName = "listPendingTexts" | "editText" | "confirmText" | "cancelText";
export const DESK_PHONE_TOOL_NAMES: DeskPhoneToolName[] = ["listPendingTexts", "editText", "confirmText", "cancelText"];

export function isDeskPhoneTool(name: string): name is DeskPhoneToolName {
  return (DESK_PHONE_TOOL_NAMES as string[]).includes(name);
}

/** A text the phone is holding for the owner's OK. Exactly what will be sent. */
export type PendingText = {
  id: string;
  /** The contact's name, or null when the number is not in the contacts. */
  name: string | null;
  number: string;
  body: string;
  /** Milliseconds until the phone drops it unsent (relative, so clock differences do not matter). */
  expiresInMs: number;
};

/** A draft the brain asked for from a phone that cannot hold it for the desktop (old app). Display only: no Send here. */
export type LegacyDraft = { number: string; body: string; askedAgoMs: number };

export type PhoneTextsList = {
  phoneConnected: boolean;
  /** False when the phone answered unknown_tool (app older than 1.3.0): approval stays on the phone. */
  supported: boolean;
  pending: PendingText[];
  legacyDrafts: LegacyDraft[];
  /** Short reason in plain words when something is off ("The phone is not connected."). Empty when fine. */
  note: string;
};

export type TextContact = { name: string; number: string; label: string };
export type ContactSearch = { ok: boolean; contacts: TextContact[]; error: string };

/** One message of a conversation, already unwrapped from <untrusted_sms_content> (plain text; React escapes it). */
export type TextMessage = { sender: string; text: string; at: number | null };
export type Conversation = { ok: boolean; number: string; name: string; messages: TextMessage[]; error: string };

export type TextActionStatus = "edited" | "sent" | "cancelled" | "expired" | "failed" | "changed" | "not_waiting" | "unsupported" | "phone_not_connected" | "error";
export type TextActionResult = {
  ok: boolean;
  status: TextActionStatus;
  /** The card as the phone holds it now (after an edit, or when the body changed under the owner). */
  pending?: PendingText;
  message: string;
};

/** "What the bot sees" for one conversation: the exact instructions, tool names and wrapped data the brain gets. */
export type BotSees = {
  /** PHONE_TOOL_RULES verbatim. */
  rules: string;
  /** The tool names the brain can call (mybot_phone_*). The approve/edit/cancel tools are not on this list. */
  tools: string[];
  /** The JSON string the brain would receive from querySmsInbox for this number, unwrapped from nothing: <untrusted_sms_content> tags visible. Empty when no conversation is selected. */
  context: string;
  /** The brain's last phone tool calls (newest first), args and result cut to 600 characters each. In memory only. */
  calls: { at: number; tool: string; args: string; result: string }[];
};

/** window.hermesDesk.phoneTexts. Optional on DeskApi so older test doubles and builds keep working. */
export type PhoneTextsApi = {
  list: () => Promise<PhoneTextsList>;
  searchContacts: (query: string) => Promise<ContactSearch>;
  conversation: (number: string) => Promise<Conversation>;
  /** Replace the waiting text's words. The owner still has to press Send afterwards. */
  edit: (id: string, body: string) => Promise<TextActionResult>;
  /** The owner pressed Send. body = exactly what the card showed. */
  confirm: (id: string, body: string) => Promise<TextActionResult>;
  cancel: (id: string) => Promise<TextActionResult>;
  botSees: (number: string | null) => Promise<BotSees>;
};

/** Strip the untrusted wrapper the phone puts round names and messages. Entities inside are decoded (&lt; only). */
export function unwrapUntrusted(text: string): string {
  const match = /^<untrusted_sms_content>([\s\S]*)<\/untrusted_sms_content>$/.exec(text.trim());
  return (match ? match[1] : text).replace(/&lt;/g, "<");
}

/** "4:31" from a millisecond count; "0:00" at or below zero. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}
