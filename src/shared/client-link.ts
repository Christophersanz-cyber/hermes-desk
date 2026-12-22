import { ELEVATION_CLIENT_PORTAL_URL } from "./elevation";

export const CLIENT_LINK_ORIGIN = ELEVATION_CLIENT_PORTAL_URL;
export const CLIENT_LINK_PATH = "/api/advisor/client-link";
export const CLIENT_LINK_ENDPOINT = `${CLIENT_LINK_ORIGIN}${CLIENT_LINK_PATH}`;
export const CLIENT_LINK_TIMEOUT_MS = 15_000;
export const CLIENT_LINK_PLACEHOLDER_NAME = "Primary contact";

export type ClientLinkAction = "get" | "create" | "replace";
export type ClientLinkStatus = "active" | "expired" | "revoked";

export type ClientLinkRecord = {
  url: string;
  email: string;
  expiresAt: string;
  status: ClientLinkStatus;
};

export type ClientLinkDraft = {
  to: string;
  subject: string;
  body: string;
};

export type ClientLinkSnapshot = {
  link: ClientLinkRecord | null;
  draft: ClientLinkDraft | null;
};

export type ClientLinkRequest = {
  action: ClientLinkAction;
  dealId: string;
  email?: string;
  contactName?: string;
  organization?: string;
};

export type ClientLinkWebsiteCode =
  | "invalid"
  | "signed_out"
  | "mfa_required"
  | "forbidden"
  | "deal"
  | "exists"
  | "error";

export type ClientLinkDataErr = {
  ok: false;
  code: "signed-out" | "offline" | "error";
  websiteCode: ClientLinkWebsiteCode | null;
  message: string;
  retryable: boolean;
};

export type ClientLinkDataResult = { ok: true; data: ClientLinkSnapshot } | ClientLinkDataErr;

export function isClientLinkWebsiteCode(value: string): value is ClientLinkWebsiteCode {
  return value === "invalid"
    || value === "signed_out"
    || value === "mfa_required"
    || value === "forbidden"
    || value === "deal"
    || value === "exists"
    || value === "error";
}

export const CLIENT_LINK_COPY = {
  anyone: "Anyone with this link can open the documents on this deal.",
  sendYourself: "You send the link yourself. Elevate OS never emails it.",
  none: "No client upload link yet.",
  replaceConfirm: "Replace this upload link? The old link will stop working.",
  copiedLink: "Copied the client upload link.",
  copiedDraft: "Copied the email text. Elevate OS did not send it.",
  opened: "Opened the client view in your browser.",
  created: "Client upload link created.",
  replaced: "Client upload link replaced. The old link no longer works.",
  creating: "Creating the client upload link…",
  replacing: "Replacing the client upload link…",
  invalid: "Check the client email and try again.",
  signedOut: "Sign in under Settings → Elevation HFC, then create the upload link.",
  mfa: "Finish two-factor sign-in for Elevation HFC, then try again.",
  forbidden: "This advisor account cannot create an upload link for this deal.",
  deal: "This deal could not be found on Elevate Web OS.",
  exists: "This deal already has a client link that can't be shown again. Replace it if you need a new one.",
  missing: "Elevate Web OS does not have the client upload link service yet. Try again after the website is updated.",
  html: "Elevate Web OS returned a web page instead of the upload-link response. Try again after the website is updated.",
  redirect: "Elevate Web OS tried to send this request somewhere else, so it was stopped.",
  timeout: "The Elevate Web OS request timed out. Check your network, then retry.",
  offline: "Could not reach Elevate Web OS. Check your network, then retry.",
  unsafeUrl: "Elevate Web OS returned a link that Elevate OS will not open or copy.",
  generic: "Elevate OS could not load the client upload link.",
  badEmail: "Enter the client's email address.",
} as const;

export function realContactName(value: string | null | undefined): string {
  const name = (value ?? "").trim();
  if (!name || name.toLowerCase() === CLIENT_LINK_PLACEHOLDER_NAME.toLowerCase()) return "";
  return name;
}

export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function allowedClientLinkUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return null;
    if (parsed.origin !== CLIENT_LINK_ORIGIN) return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.pathname.startsWith("/portal/")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function clientLinkStatusLabel(status: ClientLinkStatus): string {
  if (status === "expired") return "Expired";
  if (status === "revoked") return "Revoked";
  return "Active";
}

export function formatClientLinkExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

export function formatClientLinkDraft(draft: ClientLinkDraft): string {
  return `To: ${draft.to}\nSubject: ${draft.subject}\n\n${draft.body}`;
}

export function urlsInText(text: string): string[] {
  return text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
}

export function draftUrlsAllowed(draft: ClientLinkDraft): boolean {
  const found = [...urlsInText(draft.body), ...urlsInText(draft.subject), ...urlsInText(draft.to)];
  return found.every((url) => Boolean(allowedClientLinkUrl(url.replace(/[),.;]+$/, ""))));
}
