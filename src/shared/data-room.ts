export const DATA_ROOM_FOLDERS = ["Financials", "Legal", "Tax", "Outreach"] as const;

export type DataRoomShareAccess = {
  role: string;
  tier: string;
  ndaSignedAt: string | null;
  revoked: boolean;
};

export type ElevationDataRoomDocument = {
  id: string;
  engagementId: string;
  engagementName: string;
  name: string;
  folder: string;
  mimeType: string;
  byteSize: number;
  version: number;
  createdAt: string | null;
  storagePath: string;
  clientShare: string;
  buyerShare: string;
};

const TIER_RANK: Record<string, number> = { teaser: 1, nda: 2, data_room: 3, closing: 4, client: 3, buyer: 3 };

function requiredTier(doc: { folder: string; name: string }): number {
  const folder = doc.folder.toLowerCase();
  const name = doc.name.toLowerCase();
  if (folder.includes("closing") || name.includes("closing")) return 4;
  if (folder === "outreach") return 1;
  return 3;
}

function shareLabel(doc: { folder: string; name: string }, access: DataRoomShareAccess[], role: "client" | "buyer"): string {
  const rows = access.filter((row) => {
    if (row.revoked) return false;
    if (role === "buyer") return row.role === "buyer";
    return row.role === "client" || row.role === "owner";
  });
  if (rows.length === 0) return "Not shared";
  const needed = requiredTier(doc);
  let locked = false;
  for (const row of rows) {
    const rank = TIER_RANK[row.tier] ?? 0;
    if (rank < needed) continue;
    if (needed >= 3 && !row.ndaSignedAt) {
      locked = true;
      continue;
    }
    return "Shared";
  }
  return locked ? "Shared after NDA" : "Not shared";
}

/** Read-only labels. This does not change who can open the document. */
export function dataRoomShareLabels(
  doc: { folder: string; name: string },
  access: DataRoomShareAccess[],
): { clientShare: string; buyerShare: string } {
  return {
    clientShare: shareLabel(doc, access, "client"),
    buyerShare: shareLabel(doc, access, "buyer"),
  };
}

export function groupDataRoomDocuments(rows: ElevationDataRoomDocument[]): Array<{
  engagementId: string;
  engagementName: string;
  folders: Array<{ folder: string; documents: ElevationDataRoomDocument[] }>;
}> {
  const order = new Map<string, number>(DATA_ROOM_FOLDERS.map((folder, index) => [folder, index]));
  const groups = new Map<string, ElevationDataRoomDocument[]>();
  for (const row of rows) {
    const list = groups.get(row.engagementId) ?? [];
    list.push(row);
    groups.set(row.engagementId, list);
  }
  return [...groups.entries()].map(([engagementId, documents]) => {
    const folders = new Map<string, ElevationDataRoomDocument[]>();
    for (const document of documents) {
      const list = folders.get(document.folder) ?? [];
      list.push(document);
      folders.set(document.folder, list);
    }
    return {
      engagementId,
      engagementName: documents[0]?.engagementName || "No linked deal",
      folders: [...folders.entries()]
        .sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99) || a[0].localeCompare(b[0]))
        .map(([folder, docs]) => ({ folder, documents: docs })),
    };
  });
}
