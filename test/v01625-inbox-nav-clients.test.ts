import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadInbox } from "../src/elevation/data";
import { elevationDemo } from "../src/elevation/demo-data";
import type { LooseRow } from "../src/elevation/row-map";
import { filterClients } from "../src/shared/client-search";
import { inboxDestination, invitationInboxStatus, invitationInboxTitle } from "../src/shared/inbox-nav";
import {
  canGoBack,
  canGoForward,
  createHistory,
  currentHistory,
  goBackHistory,
  goForwardHistory,
  isHistoryShortcut,
  mouseHistoryButton,
  pushHistory,
} from "../src/shared/nav-history";
import type { ElevationInboxItem } from "../src/shared/elevation";

function missingTable(name: string) {
  return { message: `PGRST205: Could not find the table 'public.${name}' in the schema cache` };
}

function mockSupabase(tables: Record<string, { missing?: boolean; rows?: LooseRow[] }>): SupabaseClient {
  const resolve = (table: string, entry: { missing?: boolean; rows?: LooseRow[] } | undefined) => (
    entry?.missing || !entry
      ? { data: null, error: missingTable(table) }
      : { data: entry.rows ?? [{ id: "probe-1" }], error: null }
  );
  return {
    from(table: string) {
      const entry = tables[table];
      const chain = {
        select: () => chain,
        eq: () => chain,
        or: () => chain,
        is: () => chain,
        in: () => Promise.resolve(resolve(table, entry)),
        order: () => chain,
        limit: () => Promise.resolve(resolve(table, entry)),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

const invitation = (id: string, engagementId: string | null): ElevationInboxItem => ({
  id,
  title: "Elevate Web OS client invitation pending",
  subtitle: "Acme HVAC Services · owner@acmehvac.example · client",
  createdAt: "2026-12-22T11:00:00.000Z",
  status: "pending",
  source: "invitation",
  engagementId,
  engagementName: "Acme HVAC Services",
});

describe("v0.16.25 inbox destinations, CRM search, and desk history", () => {
  it("opens invitation inbox items on Portals & NDAs and keeps other sources on their detail", () => {
    expect(inboxDestination(invitation("invite:inv-1", "deal-1"))).toEqual({
      kind: "engagement",
      engagementId: "deal-1",
      dealTab: "portal",
      invitationId: "inv-1",
    });
    expect(inboxDestination({
      ...invitation("doc:1", "deal-1"),
      source: "client_upload",
      title: "Tax return.pdf",
    }).dealTab).toBe("documents");
    expect(inboxDestination({
      ...invitation("gate:1", "deal-1"),
      source: "approval",
      title: "Client NDA approval",
    }).dealTab).toBe("approvals");
    expect(inboxDestination({
      ...invitation("in-1", "deal-1"),
      source: "inbound",
      title: "Elevate Web OS invitation pending",
    })).toMatchObject({ dealTab: "portal", invitationId: "in-1" });
  });

  it("keeps two unconsumed invitations distinct by role and email instead of treating them as one row", async () => {
    const client = mockSupabase({
      inbox_items: { missing: true },
      advisor_inbox: { missing: true },
      inbox_messages: { missing: true },
      documents: { rows: [] },
      portal_invitations: {
        rows: [
          {
            id: "inv-client",
            workspace_id: "ws-1",
            deal_id: "deal-1",
            email: "owner@acmehvac.example",
            contact_name: "Acme Owner LLC",
            role: "client",
            expires_at: "2027-01-21T17:00:00.000Z",
            created_at: "2026-12-22T11:00:00.000Z",
            consumed_at: null,
          },
          {
            id: "inv-buyer",
            workspace_id: "ws-1",
            deal_id: "deal-1",
            email: "buyer@examplehvac.test",
            contact_name: "Example Buyer LLC",
            role: "buyer",
            expires_at: "2027-01-21T17:00:00.000Z",
            created_at: "2026-12-22T11:05:00.000Z",
            consumed_at: null,
          },
        ],
      },
      workflow_gate_decisions: { missing: true },
      deals: { rows: [{ id: "deal-1", workspace_id: "ws-1", business_entity_id: "ent-1", contact_name: "Acme Owner LLC" }] },
      entities: { rows: [{ id: "ent-1", name: "Acme HVAC Services" }] },
    });
    const items = await loadInbox(client, {}, "ws-1", 20);
    const invites = items.filter((row) => row.source === "invitation");
    expect(invites).toHaveLength(2);
    expect(invites.map((row) => row.title).sort()).toEqual([
      "Elevate Web OS buyer invitation pending",
      "Elevate Web OS client invitation pending",
    ]);
    expect(invites.map((row) => row.subtitle).join(" ")).toContain("owner@acmehvac.example");
    expect(invites.map((row) => row.subtitle).join(" ")).toContain("buyer@examplehvac.test");
    expect(invitationInboxTitle("buyer", "expired")).toBe("Elevate Web OS buyer invitation expired");
    expect(invitationInboxStatus("2020-01-01T00:00:00.000Z", Date.parse("2026-12-26T00:00:00.000Z"))).toBe("expired");
  });

  it("searches clients by name, email, phone, and business", () => {
    const rows = [
      { id: "1", name: "Acme Owner LLC", company: "Acme HVAC Services", email: "owner@acmehvac.example", phone: "(555) 214-8820", kind: "owner", businessName: "Acme HVAC Services" },
      { id: "2", name: "Summit Plumbing Group", company: "Summit Plumbing Group", email: "hello@summitplumbing.example", phone: "(555) 310-4410", kind: "business", businessName: "Summit Plumbing Group" },
    ];
    expect(filterClients(rows, "214-8820").map((row) => row.id)).toEqual(["1"]);
    expect(filterClients(rows, "summitplumbing").map((row) => row.id)).toEqual(["2"]);
    expect(filterClients(rows, "acme hvac").map((row) => row.id)).toEqual(["1"]);
  });

  it("tracks back and forward across desk snapshots and recognizes history shortcuts", () => {
    const equal = (a: { page: string }, b: { page: string }) => a.page === b.page;
    let history = createHistory({ page: "home" });
    history = pushHistory(history, { page: "inbox" }, equal);
    history = pushHistory(history, { page: "portal" }, equal);
    expect(canGoBack(history)).toBe(true);
    history = goBackHistory(history);
    expect(currentHistory(history).page).toBe("inbox");
    expect(canGoForward(history)).toBe(true);
    history = goForwardHistory(history);
    expect(currentHistory(history).page).toBe("portal");
    expect(isHistoryShortcut({ key: "ArrowLeft", altKey: true, metaKey: false, ctrlKey: false })).toBe("back");
    expect(isHistoryShortcut({ key: "ArrowRight", altKey: true, metaKey: false, ctrlKey: false })).toBe("forward");
    expect(mouseHistoryButton(3)).toBe("back");
    expect(mouseHistoryButton(4)).toBe("forward");
  });

  it("builds a demo client dashboard from synthetic Acme records", () => {
    const dashboard = elevationDemo.clientDashboard("demo-entity-acme");
    expect(dashboard.ok).toBe(true);
    if (!dashboard.ok || !dashboard.data) throw new Error("missing dashboard");
    expect(dashboard.data.client.email).toBe("owner@acmehvac.example");
    expect(dashboard.data.engagements[0]?.name).toBe("Acme HVAC Services");
    expect(dashboard.data.invitations).toHaveLength(2);
    expect(dashboard.data.questions[0]?.preview).toContain("working-capital peg");
    const inbox = elevationDemo.inbox();
    expect(inbox.ok && inbox.data.filter((row) => row.source === "invitation")).toHaveLength(2);
  });
});
