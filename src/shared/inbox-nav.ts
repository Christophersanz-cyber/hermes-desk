import type { ElevationInboxItem, ElevationInboxSource } from "./elevation";

export type InboxDealTab = "overview" | "documents" | "portal" | "approvals";

export type InboxDestination =
  | { kind: "engagement"; engagementId: string; dealTab: InboxDealTab; invitationId?: string }
  | { kind: "workspace"; tab: "approvals" | "dataroom" | "inbox" };

export function inboxDealTab(source: ElevationInboxSource): InboxDealTab {
  if (source === "invitation") return "portal";
  if (source === "client_upload") return "documents";
  if (source === "approval") return "approvals";
  return "overview";
}

export function inboxLooksLikeInvitation(item: ElevationInboxItem): boolean {
  if (item.source === "invitation") return true;
  return /invitation/i.test(`${item.title} ${item.subtitle}`);
}

export function inboxDestination(item: ElevationInboxItem): InboxDestination {
  if (item.source === "approval" && !item.engagementId) {
    return { kind: "workspace", tab: "approvals" };
  }
  if (item.engagementId) {
    const invitation = inboxLooksLikeInvitation(item);
    return {
      kind: "engagement",
      engagementId: item.engagementId,
      dealTab: invitation ? "portal" : inboxDealTab(item.source),
      invitationId: invitation ? item.id.replace(/^invite:/, "") : undefined,
    };
  }
  if (item.source === "client_upload") return { kind: "workspace", tab: "dataroom" };
  if (item.source === "approval") return { kind: "workspace", tab: "approvals" };
  return { kind: "workspace", tab: "inbox" };
}

export function invitationInboxStatus(expiresAt: string | null | undefined, now = Date.now()): "pending" | "expired" {
  if (!expiresAt) return "pending";
  const ts = Date.parse(expiresAt);
  if (!Number.isFinite(ts)) return "pending";
  return ts <= now ? "expired" : "pending";
}

export function invitationInboxTitle(role: string, status: "pending" | "expired"): string {
  const who = role.trim().toLowerCase() === "buyer" ? "Buyer" : "Client";
  return status === "expired"
    ? `Elevate Web OS ${who.toLowerCase()} invitation expired`
    : `Elevate Web OS ${who.toLowerCase()} invitation pending`;
}
