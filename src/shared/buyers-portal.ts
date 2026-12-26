export type DeskBuyer = {
  id: string;
  organization: string;
  contactName: string;
  email: string;
  tier: string;
  ndaSigned: boolean;
  revoked: boolean;
};

export type DeskBuyerEvent = { id: string; title: string; detail: string; createdAt: string };

export type DeskBuyerInvite = {
  id: string;
  organization: string;
  contactName: string;
  email: string;
  tier: string;
  expiresAt: string;
};

export type DeskBuyersBoard = {
  buyers: DeskBuyer[];
  pendingInvites: DeskBuyerInvite[];
  qualifications: DeskBuyerEvent[];
  questions: DeskBuyerEvent[];
  tours: DeskBuyerEvent[];
  cpaLinks: DeskBuyerEvent[];
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function events(value: unknown): DeskBuyerEvent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    const item = record(row);
    if (!item || typeof item.id !== "string") return [];
    return [{
      id: item.id,
      title: typeof item.title === "string" ? item.title : "",
      detail: typeof item.detail === "string" ? item.detail : "",
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
    }];
  });
}

export function parseBuyersBoard(value: unknown): DeskBuyersBoard | null {
  const root = record(value);
  if (!root || root.ok !== true || !Array.isArray(root.buyers)) return null;
  const buyers = root.buyers.flatMap((row) => {
    const item = record(row);
    if (!item || typeof item.id !== "string") return [];
    return [{
      id: item.id,
      organization: typeof item.organization === "string" ? item.organization : "",
      contactName: typeof item.contactName === "string" ? item.contactName : "",
      email: typeof item.email === "string" ? item.email : "",
      tier: typeof item.tier === "string" ? item.tier : "",
      ndaSigned: item.ndaSigned === true,
      revoked: item.revoked === true,
    }];
  });
  const pendingInvites = Array.isArray(root.pendingInvites) ? root.pendingInvites.flatMap((row) => {
    const item = record(row);
    if (!item || typeof item.id !== "string") return [];
    return [{
      id: item.id,
      organization: typeof item.organization === "string" ? item.organization : "",
      contactName: typeof item.contactName === "string" ? item.contactName : "",
      email: typeof item.email === "string" ? item.email : "",
      tier: typeof item.tier === "string" ? item.tier : "",
      expiresAt: typeof item.expiresAt === "string" ? item.expiresAt : "",
    }];
  }) : [];
  return {
    buyers,
    pendingInvites,
    qualifications: events(root.qualifications),
    questions: events(root.questions),
    tours: events(root.tours),
    cpaLinks: events(root.cpaLinks),
  };
}

export function parseCpaLink(value: unknown): { url: string; expiresAt: string } | null {
  const root = record(value);
  if (!root || root.ok !== true || typeof root.url !== "string" || !root.url.includes("/portal/cpa/")) return null;
  return { url: root.url, expiresAt: typeof root.expiresAt === "string" ? root.expiresAt : "" };
}

export function parseBuyerInviteLink(value: unknown): { url: string; expiresAt: string } | null {
  const root = record(value);
  if (!root || root.ok !== true || typeof root.url !== "string" || !root.url.includes("/portal/") || root.url.includes("/portal/cpa/")) return null;
  return { url: root.url, expiresAt: typeof root.expiresAt === "string" ? root.expiresAt : "" };
}
