// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { loadInbox } from "../src/elevation/data";
import type { LooseRow } from "../src/elevation/row-map";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { elevationDeskStub } from "./elevation-stub";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  document.body.innerHTML = "";
});

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
  return host;
}

async function flush() {
  await act(async () => { await Promise.resolve(); });
}

function missingTable(name: string) {
  return { message: `PGRST205: Could not find the table 'public.${name}' in the schema cache` };
}

function missingColumn(column: string) {
  return { message: `column deals.${column} does not exist` };
}

type TableSpec = { missing?: boolean; rows?: LooseRow[] };

function resolveRows(table: string, entry: TableSpec | undefined) {
  if (entry?.missing || !entry) return { data: null, error: missingTable(table) };
  return { data: entry.rows ?? [{ id: "probe-1" }], error: null };
}

function mockDealsSupabase(tables: Record<string, TableSpec>): SupabaseClient {
  const selectColumns = new Map<string, string>();
  return {
    from(table: string) {
      const entry = tables[table];
      const chain = {
        select: (columns: string) => {
          selectColumns.set(table, columns);
          if (table === "deals" && /\bname\b/.test(columns)) {
            return {
              eq: () => ({
                in: () => Promise.resolve({ data: null, error: missingColumn("name") }),
              }),
            };
          }
          return chain;
        },
        eq: () => chain,
        or: () => chain,
        is: () => chain,
        in: () => {
          const cols = selectColumns.get(table) ?? "";
          if ((table === "deals" && cols.includes("business_entity_id")) || (table === "entities" && cols.includes("name"))) {
            return Promise.resolve(resolveRows(table, entry));
          }
          return chain;
        },
        order: () => chain,
        limit: () => Promise.resolve(resolveRows(table, entry)),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        single: () => Promise.resolve({ data: null, error: null }),
        insert: () => chain,
        update: () => chain,
        upsert: () => chain,
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

const inboxDocumentRows = {
  documents: {
    rows: [{
      id: "doc-1",
      workspace_id: "ws-1",
      deal_id: "deal-1",
      name: "Tax return.pdf",
      folder: "Client portal",
      created_at: "2026-12-21T10:00:00.000Z",
    }],
  },
};

describe("v0.16.22 deals inbox name resolution", () => {
  it("resolves deal labels from entities.name via business_entity_id", async () => {
    const client = mockDealsSupabase({
      inbox_items: { missing: true },
      advisor_inbox: { missing: true },
      inbox_messages: { missing: true },
      ...inboxDocumentRows,
      portal_invitations: { missing: true },
      workflow_gate_decisions: { missing: true },
      deals: {
        rows: [{
          id: "deal-1",
          workspace_id: "ws-1",
          business_entity_id: "ent-1",
          contact_name: "Acme Owner",
        }],
      },
      entities: {
        rows: [{ id: "ent-1", name: "Acme HVAC Services" }],
      },
    });
    const items = await loadInbox(client, {}, "ws-1", 20);
    const upload = items.find((row) => row.source === "client_upload");
    expect(upload?.engagementName).toBe("Acme HVAC Services");
  });

  it("falls back to contact_name when the entity name is missing", async () => {
    const client = mockDealsSupabase({
      inbox_items: { missing: true },
      advisor_inbox: { missing: true },
      inbox_messages: { missing: true },
      ...inboxDocumentRows,
      portal_invitations: { missing: true },
      workflow_gate_decisions: { missing: true },
      deals: {
        rows: [{
          id: "deal-1",
          workspace_id: "ws-1",
          business_entity_id: "ent-missing",
          contact_name: "Fallback Contact LLC",
        }],
      },
      entities: { rows: [] },
    });
    const items = await loadInbox(client, {}, "ws-1", 20);
    const upload = items.find((row) => row.source === "client_upload");
    expect(upload?.engagementName).toBe("Fallback Contact LLC");
  });

  it("returns inbox rows when deal name lookup cannot run", async () => {
    const client = mockDealsSupabase({
      inbox_items: { missing: true },
      advisor_inbox: { missing: true },
      inbox_messages: { missing: true },
      ...inboxDocumentRows,
      portal_invitations: { missing: true },
      workflow_gate_decisions: { missing: true },
      deals: { missing: true },
    });
    const items = await loadInbox(client, {}, "ws-1", 20);
    expect(items.some((row) => row.title === "Tax return.pdf")).toBe(true);
  });
});

describe("v0.16.22 Inbox client questions resilience", () => {
  it("still renders Client questions when inbox activity fails to load", async () => {
    const thread = {
      id: "q1",
      dealId: "deal-1",
      businessName: "Acme HVAC",
      contactName: "Owner",
      clientEmail: "owner@example.com",
      needsReply: true,
      updatedAt: "2026-12-21T16:40:00.000Z",
      messages: [{ id: "m1", role: "client" as const, body: "Question?", createdAt: "2026-12-21T16:40:00.000Z", authorName: "Owner" }],
    };
    const inbox = vi.fn().mockResolvedValue({
      ok: false,
      code: "error",
      message: "column deals.name does not exist",
      retryable: true,
    });
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => ({
          signedIn: true,
          email: "a@test.com",
          userId: "u1",
          mfaRequired: false,
          factorId: null,
          detail: "Signed in",
          projectRef: "demo",
        }),
        commandCenter: async () => ({
          ok: true,
          data: {
            kpis: { activeEngagements: 0, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 },
            engagements: [],
            uploads: [],
          },
        }),
        inbox,
        listQuestions: async () => ({ ok: true, data: [thread] }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const inboxTab = [...host.querySelectorAll(".elevation-tabs button")].find((node) => (node.textContent || "").startsWith("Inbox"));
    await act(async () => { (inboxTab as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("Client questions");
    expect(host.textContent).toContain("Question?");
    expect(host.textContent).toContain("column deals.name does not exist");
    expect(host.querySelector(".elevation-inbox-error")).toBeTruthy();
    expect(inbox).toHaveBeenCalled();
  });
});