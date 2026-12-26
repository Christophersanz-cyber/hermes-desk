import type { ElevationClient } from "./elevation";

export type ElevationClientGroup = {
  key: string;
  email: string;
  clients: ElevationClient[];
};

export function clientGroups(clients: readonly ElevationClient[]): ElevationClientGroup[] {
  const groups = new Map<string, ElevationClient[]>();
  for (const client of clients) {
    const email = client.email.trim().toLowerCase();
    const key = email || `unassigned:${client.id}`;
    groups.set(key, [...(groups.get(key) ?? []), client]);
  }
  return [...groups.entries()].map(([key, rows]) => ({
    key,
    email: key.startsWith("unassigned:") ? "" : key,
    clients: rows,
  }));
}
