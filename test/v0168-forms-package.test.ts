import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateBuyerFaqAnswers, parseBuyerFaqDetail } from "../src/elevation/buyer-faq";
import { addTemplateToDeal, listTemplates, requestTemplateFromClient, uploadTemplateItem } from "../src/elevation/data-templates";
import { loadBuyerFaq, loadListingDraft, saveBuyerFaq, saveListingDraft } from "../src/elevation/data-package";
import { applyDealNote, applyWorkbookAdjustment, applyWorkbookNote } from "../src/elevation/halo-actions";
import { LISTING_FIELDS, listingActivityDetail, listingPastePack, normalizeListingDraft, parseListingActivityDetail } from "../src/elevation/listing";
import { emptyWorkbook } from "../src/elevation/workbook";
import type { LooseRow } from "../src/elevation/row-map";

function missingTable(name: string) {
  return { message: `PGRST205: Could not find the table 'public.${name}' in the schema cache` };
}

type Store = {
  missing?: Set<string>;
  tables: Record<string, LooseRow[]>;
  files: Record<string, Buffer>;
};

function memoryClient(store: Store): SupabaseClient {
  const matches = (row: LooseRow, filters: Array<[string, unknown]>) => filters.every(([key, value]) => String(row[key] ?? "") === String(value ?? ""));
  return {
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      let inserted: LooseRow[] | null = null;
      const chain: Record<string, unknown> = {};
      const runSelect = () => {
        if (store.missing?.has(table)) return { data: null, error: missingTable(table) };
        if (!store.tables[table]) store.tables[table] = [];
        const source = inserted ?? store.tables[table] ?? [];
        const rows = source.filter((row) => matches(row, filters));
        return { data: rows, error: null };
      };
      chain.select = () => chain;
      chain.eq = (key: string, value: unknown) => { filters.push([key, value]); return chain; };
      chain.or = () => chain;
      chain.order = () => chain;
      chain.limit = () => Promise.resolve(runSelect());
      chain.maybeSingle = () => {
        const result = runSelect();
        return Promise.resolve({ data: Array.isArray(result.data) ? result.data[0] ?? null : null, error: result.error });
      };
      chain.single = () => {
        const result = runSelect();
        return Promise.resolve({ data: Array.isArray(result.data) ? result.data[0] ?? null : null, error: result.error });
      };
      chain.insert = (value: LooseRow | LooseRow[]) => {
        if (store.missing?.has(table)) {
          const failed = {
            select: () => failed,
            single: () => Promise.resolve({ data: null, error: missingTable(table) }),
            then: (resolve: (value: unknown) => void) => resolve({ data: null, error: missingTable(table) }),
          };
          return failed;
        }
        const rows = (Array.isArray(value) ? value : [value]).map((row, index) => ({
          id: row.id ?? `${table}-${(store.tables[table] ?? []).length + index + 1}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...row,
        }));
        store.tables[table] = [...(store.tables[table] ?? []), ...rows];
        inserted = rows;
        return chain;
      };
      chain.then = (resolve: (value: unknown) => void) => resolve(inserted ? { data: inserted, error: null } : runSelect());
      chain.update = () => chain;
      chain.upsert = () => chain;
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
    expect(requested.portalNote).toMatch(/no email is sent/i);
    const kinds = (store.tables.activity_events ?? []).map((row) => row.kind);
    expect(kinds).toContain("Advisor checklist items");
    expect(kinds).toContain("Document checklist");
    expect(kinds).toContain("Checklist request");
    const request = (store.tables.activity_events ?? []).find((row) => row.kind === "Checklist request");
    expect(String(request?.detail ?? "")).toContain("\"sent\":false");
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

  it("saves the three Halo actions instead of only showing a notice", () => {
    expect(applyDealNote("  Call the seller  ")).toBe("Call the seller");
    expect(() => applyDealNote("   ")).toThrow(/nothing was saved/);
    const workbook = emptyWorkbook("deal-1");
    expect(applyWorkbookNote(workbook, "Need tax returns").advisorNote).toBe("Need tax returns");
    const next = applyWorkbookAdjustment(workbook, "Owner auto", 12000, workbook.periods[0]!.id);
    expect(next.addBacks).toHaveLength(1);
    expect(next.addBacks[0]?.label).toBe("Owner auto");
    expect(() => applyWorkbookAdjustment(workbook, "", Number.NaN)).toThrow(/nothing was saved/);
  });
});
