import type { ElevationClient } from "./elevation";

export function clientSearchHaystack(row: ElevationClient): string {
  return [row.name, row.company, row.email, row.phone, row.kind ?? "", row.businessName ?? ""]
    .join(" ")
    .toLowerCase();
}

export function clientMatchesSearch(row: ElevationClient, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return clientSearchHaystack(row).includes(q);
}

export function filterClients(rows: ElevationClient[], query: string): ElevationClient[] {
  return rows.filter((row) => clientMatchesSearch(row, query));
}
