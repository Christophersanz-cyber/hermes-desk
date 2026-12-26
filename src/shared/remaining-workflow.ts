export type DeskLimitedPartner = { email: string; access: "read-only" };

export type DeskCollaborator = {
  id: string;
  role: string;
  name: string;
  firm: string;
  email: string;
  phone: string;
  status: string;
  permission: "view" | "edit";
};

export type DeskCollaboratorBoard = {
  dealId: string;
  collaborators: DeskCollaborator[];
  roles: string[];
  statuses: string[];
  permissions: string[];
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseLimitedPartners(json: unknown): DeskLimitedPartner[] | null {
  if (!json || typeof json !== "object") return null;
  const partners = (json as { partners?: unknown }).partners;
  if (!Array.isArray(partners)) return null;
  const rows: DeskLimitedPartner[] = [];
  for (const item of partners) {
    if (!item || typeof item !== "object") return null;
    const email = text((item as { email?: unknown }).email);
    const access = (item as { access?: unknown }).access;
    if (!email || access !== "read-only") return null;
    rows.push({ email, access: "read-only" });
  }
  return rows;
}

export function parseCollaboratorBoard(json: unknown): DeskCollaboratorBoard | null {
  if (!json || typeof json !== "object") return null;
  const body = json as Record<string, unknown>;
  if (typeof body.dealId !== "string" || !Array.isArray(body.collaborators)) return null;
  const collaborators: DeskCollaborator[] = [];
  for (const item of body.collaborators) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const permission = row.permission === "edit" ? "edit" : row.permission === "view" ? "view" : null;
    if (!permission || typeof row.id !== "string" || typeof row.name !== "string") return null;
    collaborators.push({
      id: row.id,
      role: text(row.role),
      name: row.name,
      firm: text(row.firm),
      email: text(row.email),
      phone: text(row.phone),
      status: text(row.status),
      permission,
    });
  }
  return {
    dealId: body.dealId,
    collaborators,
    roles: Array.isArray(body.roles) ? body.roles.filter((item): item is string => typeof item === "string") : [],
    statuses: Array.isArray(body.statuses) ? body.statuses.filter((item): item is string => typeof item === "string") : [],
    permissions: Array.isArray(body.permissions) ? body.permissions.filter((item): item is string => typeof item === "string") : [],
  };
}
