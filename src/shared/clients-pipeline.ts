export type DeskOwnerRow = { name: string; percent: number | null; guarantor: boolean };

export type DeskRelationshipGroup = {
  dealId: string;
  businessName: string;
  people: { id: string; name: string; role: string; kind: string; email: string }[];
};

export type DeskClientGroup = {
  key: string;
  email: string;
  deals: { id: string; businessName: string; contactName: string; stage: string }[];
};

export type DeskStillNeeded = { dealId: string; businessName: string; stage: string; stillNeeded: number };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

export function parseOwnership(value: unknown): { rows: DeskOwnerRow[]; total: number } | null {
  const root = record(value);
  if (!root || root.ok !== true || !Array.isArray(root.rows)) return null;
  const rows = root.rows.flatMap((row) => {
    const item = record(row);
    if (!item || typeof item.name !== "string") return [];
    const percent = typeof item.percent === "number" && Number.isFinite(item.percent) ? item.percent : null;
    return [{ name: item.name, percent, guarantor: item.guarantor === true }];
  });
  const total = typeof root.total === "number" ? root.total : rows.reduce((sum, row) => sum + (row.percent ?? 0), 0);
  return { rows, total };
}

export function parseRelationships(value: unknown): DeskRelationshipGroup[] | null {
  const root = record(value);
  if (!root || root.ok !== true || !Array.isArray(root.groups)) return null;
  return root.groups.flatMap((group) => {
    const item = record(group);
    if (!item || typeof item.dealId !== "string" || typeof item.businessName !== "string" || !Array.isArray(item.people)) return [];
    const people = item.people.flatMap((person) => {
      const row = record(person);
      if (!row || typeof row.id !== "string" || typeof row.name !== "string") return [];
      return [{
        id: row.id,
        name: row.name,
        role: typeof row.role === "string" ? row.role : "",
        kind: typeof row.kind === "string" ? row.kind : "",
        email: typeof row.email === "string" ? row.email : "",
      }];
    });
    return [{ dealId: item.dealId, businessName: item.businessName, people }];
  });
}

export function parseClientGroups(value: unknown): { groups: DeskClientGroup[]; stillNeeded: DeskStillNeeded[] } | null {
  const root = record(value);
  if (!root || root.ok !== true || !Array.isArray(root.groups) || !Array.isArray(root.stillNeeded)) return null;
  const groups = root.groups.flatMap((group) => {
    const item = record(group);
    if (!item || typeof item.key !== "string" || !Array.isArray(item.deals)) return [];
    const deals = item.deals.flatMap((deal) => {
      const row = record(deal);
      if (!row || typeof row.id !== "string" || typeof row.businessName !== "string") return [];
      return [{
        id: row.id,
        businessName: row.businessName,
        contactName: typeof row.contactName === "string" ? row.contactName : "",
        stage: typeof row.stage === "string" ? row.stage : "",
      }];
    });
    return [{ key: item.key, email: typeof item.email === "string" ? item.email : "", deals }];
  });
  const stillNeeded = root.stillNeeded.flatMap((row) => {
    const item = record(row);
    if (!item || typeof item.dealId !== "string") return [];
    return [{
      dealId: item.dealId,
      businessName: typeof item.businessName === "string" ? item.businessName : "",
      stage: typeof item.stage === "string" ? item.stage : "",
      stillNeeded: typeof item.stillNeeded === "number" ? item.stillNeeded : 0,
    }];
  });
  return { groups, stillNeeded };
}
