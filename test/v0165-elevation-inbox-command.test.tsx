// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { loadInbox } from "../src/elevation/data";
import { INBOX_TABLES } from "../src/elevation/tables";
import { settingsHashForTab } from "../src/shared/settings-route";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import type { LooseRow } from "../src/elevation/row-map";
import { elevationDeskStub } from "./elevation-stub";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
  return host;
}

function missingTable(name: string) {
  return { message: `PGRST205: Could not find the table 'public.${name}' in the schema cache` };
}

function mockSupabase(tables: Record<string, { missing?: boolean; rows?: LooseRow[] }>): SupabaseClient {
  const selectColumns = new Map<string, string>();
  const resolve = (table: string, entry: { missing?: boolean; rows?: LooseRow[] } | undefined) => (
    entry?.missing || !entry
      ? { data: null, error: missingTable(table) }
      : { data: entry.rows ?? [{ id: "probe-1" }], error: null }
  );
  return {
    from(table: string) {
      const entry = tables[table];
      const chain = {
        select: (columns: string) => {
          selectColumns.set(table, columns);
          return chain;
        },
        eq: () => chain,
        or: () => chain,
        is: () => chain,
        in: () => {
          const cols = selectColumns.get(table) ?? "";
          if ((table === "deals" && cols.includes("business_entity_id")) || (table === "entities" && cols.includes("name"))) {
            return Promise.resolve(resolve(table, entry));
          }
          return chain;
        },
        order: () => chain,
        limit: () => Promise.resolve(resolve(table, entry)),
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

describe("elevation inbox v0.16.5", () => {
  it("does not fall back inbox reads to activity_events", () => {
    expect(INBOX_TABLES).not.toContain("activity_events");
  });

  it("builds inbox rows from documents and pending gates instead of the audit log", async () => {
    const client = mockSupabase({
      inbox_items: { missing: true },
      advisor_inbox: { missing: true },
      inbox_messages: { missing: true },
      activity_events: {
        rows: [{ id: "evt-1", title: "Should not appear", created_at: "2026-12-21T09:00:00.000Z" }],
      },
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
      portal_invitations: { missing: true },
      workflow_gate_decisions: {
        rows: [{
          id: "gate-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          title: "Client NDA approval",
          status: "pending",
          created_at: "2026-12-21T11:00:00.000Z",
        }],
      },
      deals: {
        rows: [{ id: "deal-1", workspace_id: "ws-1", business_entity_id: "ent-1", contact_name: "Acme Owner" }],
      },
      entities: {
        rows: [{ id: "ent-1", name: "Acme HVAC" }],
      },
    });
    const items = await loadInbox(client, {}, "ws-1", 20);
    expect(items.some((row) => row.title === "Should not appear")).toBe(false);
    expect(items.some((row) => row.title === "Tax return.pdf" && row.source === "client_upload")).toBe(true);
    expect(items.some((row) => row.title === "Client NDA approval" && row.source === "approval")).toBe(true);
  });
});

describe("elevation command center v0.16.5", () => {
  it("opens settings on the connectors tab for Google Drive setup", () => {
    expect(settingsHashForTab("connectors")).toBe("#/settings?tab=connectors");
  });

  it("wires command center import and Google Drive handlers", async () => {
    const importLocalFilesToDataRoom = vi.fn().mockResolvedValue({ ok: true, imported: 2, cancelled: false });
    const gdriveStatus = vi.fn().mockResolvedValue({ connected: false, detail: "Not connected" });
    const openSettings = vi.fn().mockResolvedValue(undefined);
    window.hermesDesk = {
      ...window.hermesDesk,
      openSettings,
      elevation: elevationDeskStub({
        authStatus: async () => ({
          signedIn: true,
          email: "a@test.com",
          userId: "u1",
          mfaRequired: false,
          factorId: null,
          detail: "Signed in",
          projectRef: "demo",
          workspaceError: null,
        }),
        commandCenter: async () => ({
          ok: true,
          data: {
            kpis: {
              activeEngagements: 1,
              activeEngagementsNote: "",
              pipelineValue: 0,
              pipelineOpportunities: 0,
              newPortalUploads: 0,
              awaitingApproval: 0,
            },
            engagements: [{ id: "d1", name: "Acme", stage: "Diligence", value: 1, nextStep: "" }],
            uploads: [],
          },
        }),
        engagements: async () => ({ ok: true, data: [{ id: "d1", name: "Acme", stage: "Diligence", value: 1, nextStep: "" }] }),
        inbox: async () => ({ ok: true, data: [] }),
        approvalGates: async () => ({ ok: true, data: [] }),
        library: async () => ({ ok: true, data: [] }),
        auditLog: async () => ({ ok: true, data: [] }),
        importLocalFilesToDataRoom,
        gdriveStatus,
      }),
    } as typeof window.hermesDesk;

    mount(
      <ElevationWorkspace
        config={defaultElevationWorkspaceConfig()}
        onOpenSettings={() => undefined}
        active
      />,
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    const buttons = [...document.querySelectorAll(".elevation-command-head .text-btn")] as HTMLButtonElement[];
    const importBtn = buttons.find((b) => b.textContent === "Import from C:\\");
    const gdriveBtn = buttons.find((b) => b.textContent === "Elevation Google Drive");
    expect(importBtn).toBeTruthy();
    expect(gdriveBtn).toBeTruthy();
    expect(buttons.some((b) => b.textContent === "+ New Engagement")).toBe(true);

    await act(async () => { gdriveBtn?.click(); });
    for (let attempt = 0; attempt < 25 && openSettings.mock.calls.length === 0; attempt += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    }
    expect(gdriveStatus).toHaveBeenCalled();
    expect(openSettings).toHaveBeenCalledWith("drives");

    await act(async () => { importBtn?.click(); });
    expect(importLocalFilesToDataRoom).toHaveBeenCalledWith("d1");
  });
});