import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadInbox, loadUploads } from "../src/elevation/data";
import { listLibrary } from "../src/elevation/data-deal-room";
import { applyWorkbookLines, loadFinancialWorkbook } from "../src/elevation/data-workbook";
import { isMissingTableError, missingTableName, toElevationDataErr } from "../src/elevation/errors";
import { mapInboxFromTable, mapUpload, type LooseRow } from "../src/elevation/row-map";
import {
  INBOX_TABLES,
  LIBRARY_TABLES,
  UPLOAD_TABLES,
  WORKBOOK_COMPANY_TABLES,
} from "../src/elevation/tables";
import { emptyWorkbook } from "../src/elevation/workbook";

function missingTable(name: string) {
  return { message: `PGRST205: Could not find the table 'public.${name}' in the schema cache` };
}

function mockSupabase(tables: Record<string, { missing?: boolean; rows?: LooseRow[] }>): SupabaseClient {
  return {
    from(table: string) {
      const entry = tables[table];
      const chain = {
        select: () => chain,
        eq: () => chain,
        or: () => chain,
        order: () => chain,
        limit: () => Promise.resolve(entry?.missing || !entry
          ? { data: null, error: missingTable(table) }
          : { data: entry.rows ?? [{ id: "probe-1" }], error: null }),
        range: () => Promise.resolve(entry?.missing || !entry
          ? { data: null, error: missingTable(table) }
          : { data: entry.rows ?? [{ id: "probe-1" }], error: null }),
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

describe("elevation table fallbacks v0.16.5", () => {
  it("orders live Supabase candidates first", () => {
    expect(UPLOAD_TABLES[0]).toBe("documents");
    expect(LIBRARY_TABLES).toContain("documents");
    expect(INBOX_TABLES).not.toContain("activity_events");
    expect(WORKBOOK_COMPANY_TABLES[0]).toBe("workbook_companies");
  });

  it("maps documents rows for uploads", () => {
    const upload = mapUpload({
      id: "doc-1",
      title: "QoE workbook.pdf",
      doc_type: "financial",
      created_at: "2026-12-21T12:00:00.000Z",
    });
    expect(upload.fileName).toBe("QoE workbook.pdf");
    expect(upload.kind).toBe("financial");
  });

  it("falls back from missing portal upload tables to documents", async () => {
    const client = mockSupabase({
      portal_uploads: { missing: true },
      client_portal_uploads: { missing: true },
      client_documents: { missing: true },
      documents: { rows: [{ id: "d1", title: "Cap table.pdf", created_at: "2026-12-21T10:00:00.000Z" }] },
    });
    const uploads = await loadUploads(client, {}, 10);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.fileName).toBe("Cap table.pdf");
  });

  it("uses composite inbox sources when dedicated inbox tables are missing", async () => {
    const client = mockSupabase({
      inbox_items: { missing: true },
      advisor_inbox: { missing: true },
      inbox_messages: { missing: true },
      documents: {
        rows: [{
          id: "doc-1",
          workspace_id: "ws-1",
          name: "Client uploaded tax return",
          created_at: "2026-12-21T09:00:00.000Z",
        }],
      },
      portal_invitations: { missing: true },
      workflow_gate_decisions: { missing: true },
    });
    const items = await loadInbox(client, {}, "ws-1", 10);
    expect(items[0]?.title).toBe("Client uploaded tax return");
    expect(mapInboxFromTable("documents", { title: "X", name: "upload.pdf" }).title).toBe("X");
  });

  it("loads Data Room library rows from documents without PostgREST or filters", async () => {
    const client = mockSupabase({
      library_items: { missing: true },
      documents: {
        rows: [
          { id: "a", workspace_id: "ws-1", title: "NDA template", category: "Legal", updated_at: "2026-12-20T00:00:00.000Z" },
          { id: "b", workspace_id: "ws-1", name: "CIM draft", doc_type: "General", updated_at: "2026-12-21T00:00:00.000Z" },
        ],
      },
    });
    const items = await listLibrary(client, {}, "ws-1", "cim", "all");
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("CIM draft");
  });

  it("reads workbook_companies and lines with an empty-state workbook", async () => {
    const client = mockSupabase({
      workbook_companies: { rows: [] },
    });
    const empty = await loadFinancialWorkbook(client, {}, "ws-1", "deal-1");
    expect(empty?.engagementId).toBe("deal-1");
    expect(empty?.periods.length).toBeGreaterThan(0);

    const withLines = applyWorkbookLines(emptyWorkbook("deal-2"), [{
      statement_type: "income",
      line_key: "revenue",
      period_id: "fy24",
      period_label: "FY24",
      amount: 1_250_000,
    }]);
    expect(withLines.cells.income?.revenue?.fy24).toBe(1_250_000);
  });

  it("includes the missing table name in elevation errors", () => {
    const error = missingTable("library_items");
    expect(isMissingTableError(error)).toBe(true);
    expect(missingTableName(error)).toBe("library_items");
    expect(toElevationDataErr(error).message).toContain("library_items");
  });
});