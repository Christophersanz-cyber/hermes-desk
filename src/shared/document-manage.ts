export const DATA_ROOM_MANAGE_FOLDERS = ["Financials", "Legal", "Tax", "Outreach"] as const;

export type ManagedDocumentView = {
  id: string;
  dealId: string | null;
  name: string;
  folder: string;
  slot: string;
  displayName: string;
  holdReason: string;
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseManagedDocument(value: unknown): ManagedDocumentView | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  const name = text(row.name);
  const folder = text(row.folder);
  if (!id || !name || !folder) return null;
  return {
    id,
    dealId: text(row.dealId) || null,
    name,
    folder,
    slot: text(row.slot) || "inbox",
    displayName: text(row.displayName) || name,
    holdReason: text(row.holdReason),
  };
}

export function parseManagedDocumentList(value: unknown): ManagedDocumentView[] | null {
  if (!value || typeof value !== "object") return null;
  const root = value as Record<string, unknown>;
  if (root.ok !== true || !Array.isArray(root.documents)) return null;
  const rows = root.documents.map(parseManagedDocument);
  if (rows.some((row) => !row)) return null;
  return rows as ManagedDocumentView[];
}

export function parseManagedDocumentResult(value: unknown): ManagedDocumentView | null {
  if (!value || typeof value !== "object") return null;
  const root = value as Record<string, unknown>;
  if (root.ok !== true) return null;
  return parseManagedDocument(root.document);
}
