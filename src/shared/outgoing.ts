export type OutgoingDraft = {
  channel: string;
  account?: string;
  from?: string;
  recipients: string;
  subject: string;
  body: string;
  state: "pending" | "sent" | "discarded";
};

const MAIL_CONNECTORS = ["gmail", "outlook", "resend"] as const;
export type MailConnector = (typeof MAIL_CONNECTORS)[number];

const SEND_INTENT = /^(?:please\s+)?(?:send|e-mail|email|mail)\b/i;

function mailLabel(id: MailConnector): string {
  if (id === "gmail") return "Gmail";
  if (id === "outlook") return "Outlook";
  return "Resend";
}

export function explicitMailConnector(channel: string): MailConnector | null {
  const name = channel.trim().toLowerCase();
  return MAIL_CONNECTORS.find((id) => id === name) ?? null;
}

/**
 * A draft is only for an instruction that starts as a send. A question that
 * merely mentions an address stays a normal chat message.
 */
export function outgoingMail(text: string): OutgoingDraft | null {
  const trimmed = text.trim();
  if (!SEND_INTENT.test(trimmed)) return null;
  if (/\b(don't send|do not send|draft only)\b/i.test(trimmed)) return null;
  if (/\b(search|find|read|inbox|label)\b/i.test(trimmed) && !/\bsend\b/i.test(trimmed)) return null;
  const from = trimmed.match(/\bfrom\s+([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i)?.[1]?.toLowerCase() ?? "";
  const emails = [...trimmed.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)]
    .map((match) => match[0].toLowerCase())
    .filter((email) => email !== from);
  if (!emails.length) return null;
  const via = trimmed.match(/\b(?:via|with|using|through)\s+(gmail|outlook|resend)\b/i);
  const channel = via?.[1]?.toLowerCase() ?? "mail";
  const account = trimmed.match(/\baccount\s*[:=]\s*([^\n]+)/i)?.[1]
    ?.split(/\s+\b(?:subject|saying|that says|body|message|to|from)\b/i)[0]
    ?.replace(/[.\s]+$/, "")
    .trim() ?? "";
  const subjectMatch = trimmed.match(/\bsubject\s*[:-]?\s+([^\n]+)/i);
  const subject = subjectMatch
    ? subjectMatch[1].split(/\s+\b(?:saying|that says|body|message)\b/i)[0].replace(/[.\s]+$/, "").trim().slice(0, 200)
    : "";
  const saying = trimmed.match(/\b(?:saying|that says|body|message)\s*[:-]?\s*([\s\S]+)/i)?.[1]?.trim() ?? "";
  return {
    channel,
    ...(account ? { account } : {}),
    ...(from ? { from } : {}),
    recipients: [...new Set(emails)].slice(0, 10).join(", "),
    subject: subject || "Note",
    body: (saying || trimmed).trim().slice(0, 8000),
    state: "pending",
  };
}

export function outgoingRoute(
  draft: { channel: string; from?: string },
  connected: readonly string[],
): { connectorId: MailConnector; honest: string } | { error: string } {
  const have = MAIL_CONNECTORS.filter((id) => connected.includes(id));
  const requested = explicitMailConnector(draft.channel);
  const from = draft.from?.trim() ?? "";
  const resendFromMissing = !from || /onboarding@resend\.dev/i.test(from);
  if (requested) {
    if (!have.includes(requested)) {
      if (have.length === 1 && have[0] === "gmail") return { error: "Only Gmail is connected. The draft was not sent." };
      return { error: `${mailLabel(requested)} is not connected. The draft was not sent.` };
    }
    if (requested === "resend" && resendFromMissing) {
      return { error: "Resend needs a From address on a domain you verified. The draft was not sent." };
    }
    return { connectorId: requested, honest: mailLabel(requested) };
  }
  if (have.length === 0) return { error: "Mail is not connected. The draft was not sent." };
  if (have.length > 1) {
    return { error: `Which mail account should Elevate OS use? ${have.map((id) => mailLabel(id)).join(", ")}.` };
  }
  if (have[0] === "resend" && resendFromMissing) {
    return { error: "Resend needs a From address on a domain you verified. The draft was not sent." };
  }
  return { connectorId: have[0], honest: mailLabel(have[0]) };
}
