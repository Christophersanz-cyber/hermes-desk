export type OutgoingDraft = {
  channel: string;
  recipients: string;
  subject: string;
  body: string;
  state: "pending" | "sent" | "discarded";
};

export function outgoingMail(text: string): OutgoingDraft | null {
  if (!/\b(send|email|e-mail)\b/i.test(text)) return null;
  if (/\b(don't send|do not send|draft only)\b/i.test(text)) return null;
  if (/\b(search|find|read|inbox|label)\b/i.test(text) && !/\bsend\b/i.test(text)) return null;
  const emails = [...text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map((match) => match[0].toLowerCase());
  if (!emails.length) return null;
  const subjectMatch = text.match(/\bsubject\s*[:-]?\s+([^\n]+)/i);
  const subject = subjectMatch
    ? subjectMatch[1].split(/\s+\b(?:saying|that says|body|message)\b/i)[0].replace(/[.\s]+$/, "").trim().slice(0, 200)
    : "";
  const saying = text.match(/\b(?:saying|that says|body|message)\s*[:-]?\s*([\s\S]+)/i)?.[1]?.trim() ?? "";
  return {
    channel: "mail",
    recipients: [...new Set(emails)].slice(0, 10).join(", "),
    subject: subject || "Note",
    body: (saying || text).trim().slice(0, 8000),
    state: "pending",
  };
}
