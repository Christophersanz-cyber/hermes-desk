import { randomUUID } from "node:crypto";
import type {
  ElevationChecklistItem,
  ElevationContact,
  ElevationDocument,
  ElevationEngagement,
  ElevationEngagementDetail,
} from "../shared/elevation";
import { DEMO_ENGAGEMENT_ID, DEMO_WORKSPACE_ID, demoChecklist, demoDocuments, demoEngagementDetail } from "./demo-data";

type DemoDeal = {
  detail: ElevationEngagementDetail;
  archived: boolean;
  documents: ElevationDocument[];
  contacts: ElevationContact[];
  checklist: ElevationChecklistItem[];
};

const seed = (): DemoDeal[] => {
  const rows: Array<ElevationEngagementDetail> = [
    demoEngagementDetail(DEMO_ENGAGEMENT_ID)!,
    demoEngagementDetail("demo-summit-plumbing")!,
    demoEngagementDetail("demo-river-retail")!,
  ];
  return rows.map((detail, index) => ({
    detail: { ...detail },
    archived: false,
    documents: index === 0 ? demoDocuments() : index === 1 ? [
      { id: "doc-summit-1", name: "Summit buyer teaser.pdf", folder: "Outreach", mimeType: "application/pdf", byteSize: 120_400, version: 1, createdAt: "2026-12-19T12:00:00.000Z", storagePath: "demo/summit-teaser.pdf" },
      { id: "doc-summit-2", name: "Summit equipment list.xlsx", folder: "Financials", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", byteSize: 44_200, version: 1, createdAt: "2026-12-18T12:00:00.000Z", storagePath: "demo/summit-equipment.xlsx" },
    ] : [
      { id: "doc-river-1", name: "River Retail LOI.pdf", folder: "Legal", mimeType: "application/pdf", byteSize: 96_000, version: 1, createdAt: "2026-12-20T12:00:00.000Z", storagePath: "demo/river-loi.pdf" },
    ],
    contacts: index === 0 ? [{
      id: "demo-contact-1",
      entityId: "demo-entity-1",
      name: "Acme Owner LLC",
      role: "Primary contact",
      phone: "(555) 214-8820",
      email: "owner@acmehvac.example",
      notes: "Example data",
    }] : [],
    checklist: index === 0 ? demoChecklist() : [],
  }));
};

let deals = seed();

export function resetDemoStore(): void {
  deals = seed();
}

function listRow(deal: DemoDeal): ElevationEngagement {
  return {
    id: deal.detail.id,
    name: deal.detail.name,
    stage: deal.archived ? "Archived" : deal.detail.stage,
    value: deal.detail.value,
    nextStep: deal.detail.nextStep,
    side: deal.detail.side,
    archived: deal.archived,
    archivedAt: deal.archived ? deal.detail.updatedAt : null,
  };
}

export function demoListEngagements(search = "", view: "active" | "archived" | "all" = "active"): ElevationEngagement[] {
  const q = search.trim().toLowerCase();
  return deals
    .filter((deal) => (view === "all" ? true : view === "archived" ? deal.archived : !deal.archived))
    .map(listRow)
    .filter((row) => !q || `${row.name} ${row.stage} ${row.side}`.toLowerCase().includes(q));
}

export function demoGetEngagement(id: string): ElevationEngagementDetail | null {
  const deal = deals.find((row) => row.detail.id === id);
  if (!deal) return null;
  return {
    ...deal.detail,
    stage: deal.archived ? "Archived" : deal.detail.stage,
    archived: deal.archived,
    archivedAt: deal.archived ? deal.detail.updatedAt : null,
  };
}

export function demoCreateEngagement(input: {
  name: string;
  side?: string;
  summary?: string;
  value?: number | null;
  stage?: string;
}): ElevationEngagementDetail {
  const id = `demo-${randomUUID().slice(0, 8)}`;
  const detail: ElevationEngagementDetail = {
    id,
    name: input.name.trim().slice(0, 200) || "New engagement",
    stage: input.stage?.trim() || "Intake",
    value: input.value ?? null,
    nextStep: "Halo is building this engagement from the dropped files.",
    side: input.side?.trim() || "sell",
    summary: input.summary?.trim() || "",
    clientName: input.name.trim(),
    updatedAt: new Date().toISOString(),
    workspaceId: DEMO_WORKSPACE_ID,
    contactPhone: "",
    contactEmail: "",
    closingDate: null,
    closingStatus: "Intake",
    milestones: "",
    archived: false,
    archivedAt: null,
  };
  deals = [{ detail, archived: false, documents: [], contacts: [], checklist: [] }, ...deals];
  return { ...detail };
}

export function demoArchiveEngagement(id: string): ElevationEngagementDetail {
  const deal = deals.find((row) => row.detail.id === id);
  if (!deal) throw new Error("Engagement not found.");
  deal.archived = true;
  deal.detail = { ...deal.detail, updatedAt: new Date().toISOString(), archived: true };
  return demoGetEngagement(id)!;
}

export function demoRestoreEngagement(id: string): ElevationEngagementDetail {
  const deal = deals.find((row) => row.detail.id === id);
  if (!deal) throw new Error("Engagement not found.");
  deal.archived = false;
  deal.detail = { ...deal.detail, stage: deal.detail.stage === "Archived" ? "Intake" : deal.detail.stage, updatedAt: new Date().toISOString(), archived: false, archivedAt: null };
  return demoGetEngagement(id)!;
}

export function demoDeleteEngagement(id: string, confirmName: string): void {
  const deal = deals.find((row) => row.detail.id === id);
  if (!deal) throw new Error("Engagement not found.");
  if (confirmName.trim() !== deal.detail.name.trim()) {
    throw new Error("Type the exact engagement name to confirm delete.");
  }
  deals = deals.filter((row) => row.detail.id !== id);
}

export function demoDealDocuments(id: string): ElevationDocument[] {
  return (deals.find((row) => row.detail.id === id)?.documents ?? []).map((row) => ({ ...row }));
}

export function demoAllDealDocuments(): Array<ElevationDocument & { engagementId: string; engagementName: string }> {
  const linked = deals.flatMap((deal) => deal.documents.map((row) => ({
    ...row,
    engagementId: deal.detail.id,
    engagementName: deal.detail.name,
  })));
  return [
    ...linked,
    {
      id: "doc-unlinked-1",
      name: "Unlinked intake note.pdf",
      folder: "Legal",
      mimeType: "application/pdf",
      byteSize: 18_400,
      version: 1,
      createdAt: "2026-12-20T12:00:00.000Z",
      storagePath: "demo/unlinked-intake.pdf",
      engagementId: "",
      engagementName: "No linked deal",
    },
  ];
}

export function demoAddDocument(id: string, doc: ElevationDocument): void {
  const deal = deals.find((row) => row.detail.id === id);
  if (!deal) return;
  deal.documents = [doc, ...deal.documents];
}

export function demoClassifyName(name: string): { name: string; folder: string } {
  const lower = name.toLowerCase();
  if (lower.includes("tax") || lower.includes("1120") || lower.includes("1065")) {
    return { name: name.replace(/\.[^.]+$/, "") + " filed tax return" + (name.includes(".") ? name.slice(name.lastIndexOf(".")) : ""), folder: "Tax" };
  }
  if (lower.includes("lease")) return { name, folder: "Legal" };
  if (lower.includes("p&l") || lower.includes("profit") || lower.includes("balance")) return { name, folder: "Financials" };
  return { name, folder: "" };
}

export function demoRenameDocument(documentId: string, name: string): ElevationDocument {
  for (const deal of deals) {
    const row = deal.documents.find((item) => item.id === documentId);
    if (!row) continue;
    row.name = name.trim();
    return { ...row };
  }
  throw new Error("Document not found.");
}

export function demoMoveDocument(documentId: string, folder: string): ElevationDocument {
  for (const deal of deals) {
    const row = deal.documents.find((item) => item.id === documentId);
    if (!row) continue;
    row.folder = folder;
    return { ...row };
  }
  throw new Error("Document not found.");
}

export function demoDeleteDocument(documentId: string, confirmName: string): void {
  for (const deal of deals) {
    const row = deal.documents.find((item) => item.id === documentId);
    if (!row) continue;
    if (confirmName.trim() !== row.name.trim()) throw new Error("Type the exact document name to confirm delete.");
    deal.documents = deal.documents.filter((item) => item.id !== documentId);
    return;
  }
  throw new Error("Document not found.");
}

export function demoDealContacts(id: string): ElevationContact[] {
  return (deals.find((row) => row.detail.id === id)?.contacts ?? []).map((row) => ({ ...row }));
}

const demoOwnershipRows = new Map<string, { name: string; percent: number | null; guarantor: boolean }[]>();

export function demoOwnership(id: string): { name: string; percent: number | null; guarantor: boolean }[] {
  const saved = demoOwnershipRows.get(id);
  if (saved) return saved.map((row) => ({ ...row }));
  if (id === "demo-acme-hvac") {
    return [
      { name: "Jordan Hale", percent: 70, guarantor: true },
      { name: "Morgan Hale", percent: 30, guarantor: true },
    ];
  }
  return demoDealContacts(id).map((person) => ({ name: person.name, percent: null, guarantor: /guarantor/i.test(person.role) }));
}

export function saveDemoOwnership(id: string, rows: { name: string; percent: number | null; guarantor: boolean }[]) {
  const clean = rows.filter((row) => row.name.trim()).map((row) => ({ name: row.name.trim(), percent: row.percent, guarantor: row.guarantor }));
  demoOwnershipRows.set(id, clean);
  return clean.map((row) => ({ ...row }));
}

export function demoRelationships() {
  return deals.filter((row) => !row.archived).map((row) => ({
    dealId: row.detail.id,
    businessName: row.detail.name,
    people: row.contacts.map((person) => ({ ...person })),
  }));
}

export function demoSaveContact(id: string, contact: ElevationContact): ElevationContact {
  const deal = deals.find((row) => row.detail.id === id);
  if (!deal) throw new Error("Engagement not found.");
  const saved = { ...contact, id: contact.id || `ct-${randomUUID().slice(0, 8)}`, entityId: contact.entityId || `en-${randomUUID().slice(0, 8)}` };
  deal.contacts = [...deal.contacts.filter((row) => row.id !== saved.id), saved];
  return saved;
}

export function demoDealChecklist(id: string): ElevationChecklistItem[] {
  return (deals.find((row) => row.detail.id === id)?.checklist ?? []).map((row) => ({ ...row }));
}

export function demoSetChecklist(id: string, items: ElevationChecklistItem[]): void {
  const deal = deals.find((row) => row.detail.id === id);
  if (!deal) return;
  deal.checklist = items.map((row) => ({ ...row }));
}

export function demoCommandEngagements(): ElevationEngagement[] {
  return demoListEngagements("", "active").slice(0, 8);
}
