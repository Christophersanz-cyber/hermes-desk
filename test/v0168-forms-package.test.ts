import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateBuyerFaqAnswers, parseBuyerFaqDetail } from "../src/elevation/buyer-faq";
import { addTemplateToDeal, listTemplates, parseDocumentChecklist, requestTemplateFromClient, uploadTemplateItem } from "../src/elevation/data-templates";
import { loadChecklist } from "../src/elevation/data-deal-room";
import { loadBuyerFaq, loadListingDraft, saveBuyerFaq, saveListingDraft } from "../src/elevation/data-package";
import { saveFinancialWorkbook } from "../src/elevation/data-workbook";
import { applyDealNote, applyWorkbookAdjustment, applyWorkbookNote } from "../src/elevation/halo-actions";
import { LISTING_FIELDS, listingActivityDetail, listingPastePack, normalizeListingDraft, parseListingActivityDetail } from "../src/elevation/listing";
import { emptyWorkbook } from "../src/elevation/workbook";
import { ADD_TO_DEAL_COPY, REQUEST_FROM_CLIENT_COPY } from "../src/shared/elevation-portal-copy";
import type { LooseRow } from "../src/elevation/row-map";

function missingTable(name: string) {
  return { message: `PGRST205: Could not find the table 'public.${name}' in the schema cache` };
}

type Store = {
  missing?: Set<string>;
  tables: Record<string, LooseRow[]>;
  files: Record<string, Buffer>;
  failInsert?: (table: string, row: LooseRow) => boolean;
  clock?: number;
};

function memoryClient(store: Store): SupabaseClient {
  const matches = (row: LooseRow, filters: Array<[string, unknown, "eq" | "is"]>) => filters.every(([key, value, op]) => {
    if (op === "is") return value === null ? row[key] == null : row[key] === value;
    return String(row[key] ?? "") === String(value ?? "");
  });
  return {
    from(table: string) {
      const filters: Array<[string, unknown, "eq" | "is"]> = [];
      let inserted: LooseRow[] | null = null;
      let orderKey = "";
      let ascending = true;
      const chain: Record<string, unknown> = {};
      const runSelect = () => {
        if (store.missing?.has(table)) return { data: null, error: missingTable(table) };
        if (!store.tables[table]) store.tables[table] = [];
        const source = inserted ?? store.tables[table] ?? [];
        const rows = source.filter((row) => matches(row, filters));
        if (orderKey) {
          rows.sort((left, right) => {
            const cmp = String(left[orderKey] ?? "").localeCompare(String(right[orderKey] ?? ""));
            return ascending ? cmp : -cmp;
          });
        }
        return { data: rows, error: null };
      };
      chain.select = () => chain;
      chain.eq = (key: string, value: unknown) => { filters.push([key, value, "eq"]); return chain; };
      chain.is = (key: string, value: unknown) => { filters.push([key, value, "is"]); return chain; };
      chain.or = () => chain;
      chain.order = (key: string, options?: { ascending?: boolean }) => {
        orderKey = key;
        ascending = options?.ascending !== false;
        return chain;
      };
      chain.limit = (count?: number) => {
        const result = runSelect();
        if (Array.isArray(result.data) && typeof count === "number") result.data = result.data.slice(0, count);
        return Promise.resolve(result);
      };
      chain.range = (from: number, to: number) => {
        const result = runSelect();
        if (Array.isArray(result.data)) result.data = result.data.slice(from, to + 1);
        return Promise.resolve(result);
      };
      chain.maybeSingle = () => {
        const result = runSelect();
        return Promise.resolve({ data: Array.isArray(result.data) ? result.data[0] ?? null : null, error: result.error });
      };
      chain.single = () => {
        const result = runSelect();
        return Promise.resolve({ data: Array.isArray(result.data) ? result.data[0] ?? null : null, error: result.error });
      };
      let deleting = false;
      let inFilter: { key: string; values: unknown[] } | null = null;
      let pendingUpdate: LooseRow | null = null;
      chain.insert = (value: LooseRow | LooseRow[]) => {
        const preview = (Array.isArray(value) ? value : [value])[0] ?? {};
        if (store.missing?.has(table) || store.failInsert?.(table, preview)) {
          const failed = {
            select: () => failed,
            single: () => Promise.resolve({ data: null, error: store.missing?.has(table) ? missingTable(table) : { message: "insert failed" } }),
            limit: () => Promise.resolve({ data: null, error: { message: "insert failed" } }),
            then: (resolve: (value: unknown) => void) => resolve({ data: null, error: store.missing?.has(table) ? missingTable(table) : { message: "insert failed" } }),
          };
          return failed;
        }
        store.clock = (store.clock ?? 0) + 1;
        const stamp = new Date(Date.UTC(2026, 11, 22, 0, 0, store.clock)).toISOString();
        const rows = (Array.isArray(value) ? value : [value]).map((row, index) => ({
          id: row.id ?? `${table}-${(store.tables[table] ?? []).length + index + 1}`,
          created_at: stamp,
          updated_at: stamp,
          ...row,
        }));
        store.tables[table] = [...(store.tables[table] ?? []), ...rows];
        inserted = rows;
        return chain;
      };
      chain.delete = () => { deleting = true; return chain; };
      chain.in = (key: string, values: unknown[]) => { inFilter = { key, values }; return chain; };
      chain.then = (resolve: (value: unknown) => void) => {
        if (pendingUpdate) {
          const updated: LooseRow[] = [];
          store.tables[table] = (store.tables[table] ?? []).map((row) => {
            if (!matches(row, filters)) return row;
            const next = { ...row, ...pendingUpdate };
            updated.push(next);
            return next;
          });
          resolve({ data: updated, error: null });
          return;
        }
        if (deleting) {
          if (store.missing?.has(table)) {
            resolve({ data: null, error: missingTable(table) });
            return;
          }
          store.tables[table] = (store.tables[table] ?? []).filter((row) => {
            if (!matches(row, filters)) return true;
            if (inFilter && !inFilter.values.map(String).includes(String(row[inFilter.key] ?? ""))) return true;
            return false;
          });
          resolve({ data: null, error: null });
          return;
        }
        resolve(inserted ? { data: inserted, error: null } : runSelect());
      };
      chain.update = (patch: LooseRow) => {
        pendingUpdate = patch;
        return chain;
      };
      chain.upsert = (value: LooseRow) => {
        const key = table === "workbook_locks" ? "deal_id" : "id";
        const rows = store.tables[table] ?? [];
        const index = rows.findIndex((row) => String(row[key] ?? "") === String(value[key] ?? ""));
        const saved = { ...(index >= 0 ? rows[index] : {}), ...value };
        store.tables[table] = index >= 0 ? rows.map((row, rowIndex) => (rowIndex === index ? saved : row)) : [...rows, saved];
        const upserted = {
          select: () => upserted,
          then: (resolve: (result: unknown) => void) => resolve({ data: [saved], error: null }),
        };
        return upserted;
      };
      return chain;
    },
    storage: {
      from() {
        return {
          upload: async (storagePath: string, bytes: Buffer) => {
            store.files[storagePath] = Buffer.from(bytes);
            return { error: null };
          },
          download: async (storagePath: string) => {
            const bytes = store.files[storagePath];
            if (!bytes) return { data: null, error: { message: "missing" } };
            return { data: { arrayBuffer: async () => bytes }, error: null };
          },
        };
      },
    },
  } as unknown as SupabaseClient;
}

describe("v0.16.8 forms, deal package, and Halo saves", () => {
  it("enforces listing field limits and round-trips the hosted activity format", async () => {
    expect(LISTING_FIELDS.map((field) => [field.key, field.max])).toEqual([
      ["listing_headline", 70],
      ["business_description", 4000],
      ["reason_for_selling", 80],
      ["facilities_copy", 1000],
      ["support_training", 1000],
      ["asking_price", 40],
    ]);
    const draft = normalizeListingDraft({
      listing_headline: "H".repeat(90),
      business_description: "Example HVAC company",
      asking_price: "$1,200,000",
    });
    expect(draft.listing_headline).toHaveLength(70);
    const detail = listingActivityDetail(draft);
    expect(detail).toContain("Listing headline:");
    expect(parseListingActivityDetail(detail).business_description).toBe("Example HVAC company");
    expect(listingPastePack(draft)).toContain("Needed");

    const store: Store = { tables: { activity_events: [] }, files: {} };
    const client = memoryClient(store);
    const saved = await saveListingDraft(client, {}, "ws-1", "deal-1", "user-1", draft);
    expect(saved.asking_price).toBe("$1,200,000");
    expect(store.tables.activity_events?.[0]?.kind).toBe("Listing");
    expect((await loadListingDraft(client, {}, "ws-1", "deal-1")).asking_price).toBe("$1,200,000");
  });

  it("uploads templates only into library_items and reports a missing table", async () => {
    const store: Store = { tables: { library_items: [], documents: [] }, files: {} };
    const client = memoryClient(store);
    const item = await uploadTemplateItem(client, {}, "ws-1", {
      title: "Seller questionnaire",
      description: "Blank form",
      category: "form",
      fileName: "seller-questionnaire.pdf",
      bytes: Buffer.from("example-pdf"),
    });
    expect(item.kind).toBe("template");
    expect(store.tables.library_items).toHaveLength(1);
    expect(store.tables.documents).toHaveLength(0);
    const listed = await listTemplates(client, {}, "ws-1", "seller", "form");
    expect(listed).toHaveLength(1);

    const missing: Store = { missing: new Set(["library_items"]), tables: { documents: [{ id: "doc-1", title: "Deal file" }] }, files: {} };
    await expect(listTemplates(memoryClient(missing), {}, "ws-1", "", "all")).rejects.toThrow(/library_items/);
    await expect(uploadTemplateItem(memoryClient(missing), {}, "ws-1", {
      title: "Nope",
      description: "",
      category: "form",
      fileName: "nope.pdf",
      bytes: Buffer.from("x"),
    })).rejects.toThrow(/library_items/);
    expect(missing.tables.documents).toHaveLength(1);
  });

  it("copies a template into deal documents and leaves the library original", async () => {
    const store: Store = {
      tables: {
        library_items: [],
        documents: [],
        activity_events: [],
      },
      files: {},
    };
    const client = memoryClient(store);
    const item = await uploadTemplateItem(client, {}, "ws-1", {
      title: "NDA",
      description: "Blank",
      category: "form",
      fileName: "nda.pdf",
      bytes: Buffer.from("nda-bytes"),
    });
    const copied = await addTemplateToDeal(client, {}, "ws-1", "user-1", item.id, "deal-1");
    expect(copied.document.name).toBe("nda.pdf");
    expect(copied.document.folder).toBe("Templates");
    expect(store.tables.documents).toHaveLength(1);
    expect(store.tables.library_items).toHaveLength(1);
    expect((await listTemplates(client, {}, "ws-1", "", "all"))[0]?.id).toBe(item.id);
  });

  it("requests a form as a checklist item with the blank file and sends no email", async () => {
    const store: Store = {
      tables: { library_items: [], documents: [], activity_events: [] },
      files: {},
    };
    const client = memoryClient(store);
    const item = await uploadTemplateItem(client, {}, "ws-1", {
      title: "Debt schedule",
      description: "Blank",
      category: "form",
      fileName: "debt-schedule.xlsx",
      bytes: Buffer.from("xlsx"),
    });
    const requested = await requestTemplateFromClient(client, {}, "ws-1", "user-1", item.id, "deal-1", "Please complete this week");
    expect(requested.checklistTitle).toBe("Debt schedule");
    expect(requested.document.folder).toBe("Requested forms");
    expect(requested.requestId).toMatch(/^custom-[0-9a-f]{8}$/);
    expect(requested.portalNote).toBe(REQUEST_FROM_CLIENT_COPY);
    const kinds = (store.tables.activity_events ?? []).map((row) => row.kind);
    expect(kinds).toContain("Advisor checklist items");
    expect(kinds).toContain("Document checklist");
    expect(kinds).toContain("Checklist request");
    const request = [...(store.tables.activity_events ?? [])].reverse().find((row) => row.kind === "Checklist request");
    expect(String(request?.detail ?? "")).toContain("\"sent\":false");
    const advisor = [...(store.tables.activity_events ?? [])].reverse().find((row) => row.kind === "Advisor checklist items");
    const hosted = parseDocumentChecklist(String([...(store.tables.activity_events ?? [])].reverse().find((row) => row.kind === "Document checklist")?.detail ?? ""));
    expect(String(advisor?.detail ?? "")).toContain(requested.requestId);
    expect(hosted.added.some((row) => row.id === requested.requestId && row.blankDocumentId === requested.document.id && row.requested === true)).toBe(true);
    const checklist = await loadChecklist(client, {}, "ws-1", "deal-1", [requested.document.name]);
    expect(checklist.find((row) => row.id === requested.requestId)?.status).toBe("requested");
  });

  it("shares one request id and rejects a duplicate open request", async () => {
    const store: Store = { tables: { library_items: [], documents: [], activity_events: [] }, files: {} };
    const client = memoryClient(store);
    const item = await uploadTemplateItem(client, {}, "ws-1", {
      title: "Seller questionnaire",
      description: "Blank",
      category: "form",
      fileName: "seller-questionnaire.pdf",
      bytes: Buffer.from("pdf"),
    });
    store.tables.activity_events = [{
      id: "chk-1",
      workspace_id: "ws-1",
      kind: "Document checklist",
      entity_type: "deal",
      entity_id: "deal-1",
      created_at: "2026-12-21T00:00:00.000Z",
      detail: JSON.stringify({ labels: { doc_pl: "P&L" }, added: [{ id: "custom-keepme", label: "Keep me", extra: "stay" }], source: "hosted" }),
    }];
    const first = await requestTemplateFromClient(client, {}, "ws-1", "user-1", item.id, "deal-1", "Need this");
    const hosted = parseDocumentChecklist(String([...(store.tables.activity_events ?? [])].reverse().find((row) => row.kind === "Document checklist")?.detail ?? ""));
    expect(hosted.labels.doc_pl).toBe("P&L");
    expect(hosted.source).toBe("hosted");
    expect(hosted.added.find((row) => row.id === "custom-keepme")?.extra).toBe("stay");
    expect(hosted.added.find((row) => row.id === first.requestId)?.note).toBe("Need this");
    await expect(requestTemplateFromClient(client, {}, "ws-1", "user-1", item.id, "deal-1", "Again")).rejects.toThrow(/already requested/);
    expect((store.tables.documents ?? []).filter((row) => row.folder === "Requested forms")).toHaveLength(1);
  });

  it("merges client filings with advisor filings and does not treat the blank form as received", async () => {
    const store: Store = {
      tables: {
        documents: [{ id: "blank-1", workspace_id: "ws-1", deal_id: "deal-1", name: "blank-nda.pdf", folder: "Requested forms" }],
        activity_events: [
          { id: "a1", workspace_id: "ws-1", kind: "Advisor checklist filings", entity_id: "deal-1", created_at: "2026-12-21T00:00:00.000Z", detail: JSON.stringify({ filed: { doc_tax_returns: ["advisor-tax.pdf"] }, waived: { "bor-org-docs": "Advisor waived" } }) },
          { id: "a2", workspace_id: "ws-1", kind: "Advisor checklist approved", entity_id: "deal-1", created_at: "2026-12-21T00:00:01.000Z", detail: JSON.stringify({ doc_pl: "Approved" }) },
          { id: "a3", workspace_id: "ws-1", kind: "Advisor checklist items", entity_id: "deal-1", created_at: "2026-12-21T00:00:02.000Z", detail: JSON.stringify({ items: [{ id: "custom-abcd1234", title: "Buyer NDA", group: "Requested forms", notes: "Blank form: blank-nda.pdf" }] }) },
          { id: "a4", workspace_id: "ws-1", kind: "Checklist filings", entity_id: "deal-1", created_at: "2026-12-21T00:00:03.000Z", detail: JSON.stringify({ filed: { "custom-abcd1234": ["signed-nda.pdf"] }, waived: {} }) },
          { id: "a5", workspace_id: "ws-1", kind: "Document checklist", entity_type: "deal", entity_id: "deal-1", created_at: "2026-12-21T00:00:04.000Z", detail: JSON.stringify({ labels: {}, added: [{ id: "custom-abcd1234", label: "Buyer NDA", requested: true, blankDocumentId: "blank-1" }] }) },
        ],
      },
      files: {},
    };
    const rows = await loadChecklist(memoryClient(store), {}, "ws-1", "deal-1", ["blank-nda.pdf", "signed-nda.pdf", "advisor-tax.pdf"]);
    expect(rows.find((row) => row.id === "custom-abcd1234")?.status).toBe("uploaded");
    expect(rows.find((row) => row.id === "doc_tax_returns")?.status).toBe("uploaded");
    expect(rows.find((row) => row.id === "bor-org-docs")?.status).toBe("waived");
    expect(rows.find((row) => row.id === "doc_pl")?.status).toBe("approved");

    const blankOnly: Store = {
      tables: {
        documents: [{ id: "blank-1", workspace_id: "ws-1", deal_id: "deal-1", name: "custom-abcd1234-blank.pdf", folder: "Requested forms" }],
        activity_events: [
          { id: "b1", workspace_id: "ws-1", kind: "Advisor checklist items", entity_id: "deal-1", created_at: "2026-12-21T00:00:00.000Z", detail: JSON.stringify({ items: [{ id: "custom-abcd1234", title: "Buyer NDA", group: "Requested forms", notes: "" }] }) },
          { id: "b2", workspace_id: "ws-1", kind: "Document checklist", entity_type: "deal", entity_id: "deal-1", created_at: "2026-12-21T00:00:01.000Z", detail: JSON.stringify({ labels: {}, added: [{ id: "custom-abcd1234", label: "Buyer NDA", requested: true, blankDocumentId: "blank-1" }] }) },
        ],
      },
      files: {},
    };
    const blankRows = await loadChecklist(memoryClient(blankOnly), {}, "ws-1", "deal-1", ["custom-abcd1234-blank.pdf"]);
    expect(blankRows.find((row) => row.id === "custom-abcd1234")?.status).toBe("requested");

    const sameNameReturn: Store = {
      tables: {
        documents: [{ id: "blank-1", workspace_id: "ws-1", deal_id: "deal-1", name: "blank-nda.pdf", folder: "Requested forms" }],
        activity_events: [
          { id: "c1", workspace_id: "ws-1", kind: "Advisor checklist items", entity_id: "deal-1", created_at: "2026-12-21T00:00:00.000Z", detail: JSON.stringify({ items: [{ id: "custom-abcd1234", title: "Buyer NDA", group: "Requested forms", notes: "" }] }) },
          { id: "c2", workspace_id: "ws-1", kind: "Checklist filings", entity_id: "deal-1", created_at: "2026-12-21T00:00:01.000Z", detail: JSON.stringify({ filed: { "custom-abcd1234": ["blank-nda.pdf"] }, waived: {} }) },
          { id: "c3", workspace_id: "ws-1", kind: "Document checklist", entity_type: "deal", entity_id: "deal-1", created_at: "2026-12-21T00:00:02.000Z", detail: JSON.stringify({ labels: {}, added: [{ id: "custom-abcd1234", label: "Buyer NDA", requested: true, blankDocumentId: "blank-1" }] }) },
        ],
      },
      files: {},
    };
    const returned = await loadChecklist(memoryClient(sameNameReturn), {}, "ws-1", "deal-1", ["blank-nda.pdf"]);
    expect(returned.find((row) => row.id === "custom-abcd1234")?.status).toBe("uploaded");
  });

  it("reports a partial request and does not claim success", async () => {
    const store: Store = {
      tables: { library_items: [], documents: [], activity_events: [] },
      files: {},
      failInsert: (table, row) => table === "activity_events" && row.kind === "Document checklist",
    };
    const client = memoryClient(store);
    const item = await uploadTemplateItem(client, {}, "ws-1", {
      title: "Debt schedule",
      description: "Blank",
      category: "form",
      fileName: "debt-schedule.xlsx",
      bytes: Buffer.from("xlsx"),
    });
    await expect(requestTemplateFromClient(client, {}, "ws-1", "user-1", item.id, "deal-1", "")).rejects.toThrow(/Saved blank form .*Not saved: Document checklist, advisor checklist item, checklist request/);
    expect(store.tables.documents).toHaveLength(1);
    expect((store.tables.activity_events ?? []).some((row) => row.kind === "Document checklist")).toBe(false);
  });

  it("saves Buyer FAQ answers without inventing missing facts", async () => {
    const generated = generateBuyerFaqAnswers({ businessName: "Acme", revenue: "", netIncome: "", grossSde: "" });
    expect(generated["What are revenue and SDE for the last three years?"]).toBe("Needed");
    expect(generated["Who are the customers?"]).toBe("Needed");
    const store: Store = { tables: { activity_events: [] }, files: {} };
    const client = memoryClient(store);
    const saved = await saveBuyerFaq(client, {}, "ws-1", "deal-1", "user-1", { "Who are the customers?": "Needed" });
    expect(saved["Who are the customers?"]).toBe("Needed");
    expect((await loadBuyerFaq(client, {}, "ws-1", "deal-1"))["Who are the customers?"]).toBe("Needed");
    expect(parseBuyerFaqDetail(JSON.stringify({ answers: saved }))["Who are the customers?"]).toBe("Needed");
  });

  it("saves the three Halo actions instead of only showing a notice", async () => {
    expect(applyDealNote("  Call the seller  ")).toBe("Call the seller");
    expect(() => applyDealNote("   ")).toThrow(/nothing was saved/);
    const workbook = emptyWorkbook("deal-1");
    expect(applyWorkbookNote(workbook, "Need tax returns").advisorNote).toBe("Need tax returns");
    const next = applyWorkbookAdjustment(workbook, "Owner auto", 12000, workbook.periods[0]!.id);
    expect(next.addBacks).toHaveLength(1);
    expect(next.addBacks[0]?.label).toBe("Owner auto");
    expect(() => applyWorkbookAdjustment(workbook, "", Number.NaN)).toThrow(/nothing was saved/);

    const noted = applyWorkbookNote(workbook, "Need tax returns");
    const adjusted = applyWorkbookAdjustment(noted, "Owner auto", 12000, workbook.periods[0]!.id);
    const store: Store = {
      tables: {
        workbook_companies: [{ id: "co-1", workspace_id: "ws-1", deal_id: "deal-1", code: "MAIN", name: "Operating company", kind: "operating", included: true }],
        workbook_lines: [],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
      files: {},
    };
    const saved = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", adjusted);
    expect(saved.advisorNote).toBe("Need tax returns");
    expect(saved.addBacks[0]?.label).toBe("Owner auto");
    expect(store.tables.workbook_lines?.some((row) => row.page === "addbacks" && row.label === "Owner auto")).toBe(true);
    expect(store.tables.workbook_audit?.length).toBeGreaterThan(0);
  });

  it("states who can open a file added to a deal", async () => {
    const store: Store = { tables: { library_items: [], documents: [], activity_events: [] }, files: {} };
    const client = memoryClient(store);
    const item = await uploadTemplateItem(client, {}, "ws-1", {
      title: "NDA",
      description: "Blank",
      category: "form",
      fileName: "nda.pdf",
      bytes: Buffer.from("nda-bytes"),
    });
    const copied = await addTemplateToDeal(client, {}, "ws-1", "user-1", item.id, "deal-1");
    expect(copied.portalNote).toBe(ADD_TO_DEAL_COPY);
  });
});
