export type LooseRow = Record<string, unknown>;

export function pickString(row: LooseRow, keys: string[], fallback = ""): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

export function pickNumber(row: LooseRow, keys: string[]): number | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.replace(/[$,]/g, ""));
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

export function pickIso(row: LooseRow, keys: string[]): string | null {
  const text = pickString(row, keys, "");
  return text || null;
}

export function mapEngagement(row: LooseRow): {
  id: string;
  name: string;
  stage: string;
  value: number | null;
  nextStep: string;
  side: string;
  summary: string;
  clientName: string;
  updatedAt: string | null;
  archived: boolean;
  archivedAt: string | null;
} {
  const name = pickString(row, ["name", "title", "company_name", "company", "deal_name"], "Untitled engagement");
  const stage = pickString(row, ["stage", "pipeline_stage", "status_label", "phase"], "—");
  const side = pickString(row, ["side", "deal_side", "transaction_type", "type"], "");
  const value = pickNumber(row, ["value", "deal_value", "value_usd", "amount", "enterprise_value"]);
  const archivedAt = pickIso(row, ["archived_at", "archivedAt"]);
  const status = pickString(row, ["status", "lifecycle", "state"], "").toLowerCase();
  const archived = Boolean(archivedAt) || status === "archived" || /^archived$/i.test(stage);
  return {
    id: pickString(row, ["id"], ""),
    name,
    stage: archived && !/^archived$/i.test(stage) ? stage : stage,
    value,
    nextStep: pickString(row, ["next_step", "nextStep", "next_action"], ""),
    side,
    summary: pickString(row, ["summary", "description", "notes"], ""),
    clientName: pickString(row, ["client_name", "clientName", "company_name"], ""),
    updatedAt: pickIso(row, ["updated_at", "updatedAt", "modified_at"]),
    archived,
    archivedAt,
  };
}

export function mapClient(row: LooseRow): {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  kind: string;
} {
  return {
    id: pickString(row, ["id"], ""),
    name: pickString(row, ["name", "full_name", "contact_name"], "Client"),
    company: pickString(row, ["company", "company_name", "organization"], ""),
    email: pickString(row, ["email", "contact_email"], ""),
    phone: pickString(row, ["phone", "contact_phone", "mobile"], ""),
    kind: pickString(row, ["kind", "role", "type"], ""),
  };
}

export function mapUpload(row: LooseRow): {
  id: string;
  fileName: string;
  clientName: string;
  createdAt: string | null;
  kind: string;
} {
  const fileName = pickString(row, ["file_name", "filename", "name", "title"], "File");
  const mime = pickString(row, ["mime_type", "content_type"], "");
  const docKind = pickString(row, ["doc_type", "category", "kind"], "");
  return {
    id: pickString(row, ["id"], ""),
    fileName,
    clientName: pickString(row, ["client_name", "clientName", "company_name"], ""),
    createdAt: pickIso(row, ["created_at", "updated_at", "uploaded_at", "createdAt"]),
    kind: uploadKindLabel(docKind, mime, fileName),
  };
}

export function uploadKindLabel(docKind: string, mime: string, fileName: string): string {
  const kind = docKind.trim();
  if (kind && !kind.includes("/")) return kind.slice(0, 18);
  const ext = fileName.includes(".") ? fileName.split(".").pop()?.toUpperCase() ?? "" : "";
  if (ext && ext.length <= 5) return ext;
  const mimeText = mime.trim().toLowerCase();
  if (mimeText.includes("pdf")) return "PDF";
  if (mimeText.includes("sheet") || mimeText.includes("excel")) return "XLSX";
  if (mimeText.includes("word") || mimeText.includes("document")) return "DOCX";
  if (mimeText.includes("csv")) return "CSV";
  if (mimeText.startsWith("image/")) return "IMG";
  return "FILE";
}

export function mapInboxFromTable(table: string, row: LooseRow): {
  id: string;
  title: string;
  subtitle: string;
  createdAt: string | null;
  status: string;
  source: "client_upload" | "approval" | "invitation" | "inbound";
  engagementId: string | null;
  engagementName: string;
} {
  if (table === "documents") {
    return {
      id: pickString(row, ["id"], ""),
      title: pickString(row, ["title", "name", "file_name"], "Document"),
      subtitle: pickString(row, ["description", "storage_path", "doc_type", "category"], ""),
      createdAt: pickIso(row, ["created_at", "updated_at"]),
      status: pickString(row, ["status", "review_status", "state"], "open"),
      source: "client_upload",
      engagementId: pickString(row, ["deal_id", "engagement_id"], "") || null,
      engagementName: pickString(row, ["deal_name", "engagement_name"], ""),
    };
  }
  return mapInbox(row);
}

export function mapInbox(row: LooseRow): {
  id: string;
  title: string;
  subtitle: string;
  createdAt: string | null;
  status: string;
  source: "client_upload" | "approval" | "invitation" | "inbound";
  engagementId: string | null;
  engagementName: string;
} {
  const title = pickString(row, ["title", "subject", "name"], "Item");
  const subtitle = pickString(row, ["subtitle", "body", "detail", "description"], "");
  const kind = pickString(row, ["kind", "type", "source", "category"], "").toLowerCase();
  const haystack = `${title} ${subtitle} ${kind}`;
  const source = /invit/.test(haystack) ? "invitation"
    : /upload|document|file/.test(haystack) ? "client_upload"
    : /approv|gate/.test(haystack) ? "approval"
    : "inbound";
  return {
    id: pickString(row, ["id"], ""),
    title,
    subtitle,
    createdAt: pickIso(row, ["created_at", "received_at"]),
    status: pickString(row, ["status", "state"], "open"),
    source,
    engagementId: pickString(row, ["deal_id", "engagement_id"], "") || null,
    engagementName: pickString(row, ["deal_name", "engagement_name", "client_name"], ""),
  };
}

export function mapApproval(row: LooseRow): {
  id: string;
  title: string;
  clientName: string;
  status: string;
  createdAt: string | null;
} {
  return {
    id: pickString(row, ["id"], ""),
    title: pickString(row, ["title", "document_name", "name", "gate_id"], "Approval"),
    clientName: pickString(row, ["client_name", "clientName", "decided_by_name"], ""),
    status: pickString(row, ["status", "state", "decision"], "pending"),
    createdAt: pickIso(row, ["created_at", "requested_at"]),
  };
}

export function mapDocument(row: LooseRow): {
  id: string;
  name: string;
  folder: string;
  mimeType: string;
  byteSize: number;
  version: number;
  createdAt: string | null;
  storagePath: string;
  dealId: string | null;
} {
  return {
    id: pickString(row, ["id"], ""),
    name: pickString(row, ["name", "file_name", "filename"], "File"),
    folder: pickString(row, ["folder"], ""),
    mimeType: pickString(row, ["mime_type", "content_type"], "application/octet-stream"),
    byteSize: pickNumber(row, ["byte_size", "size"]) ?? 0,
    version: pickNumber(row, ["version"]) ?? 1,
    createdAt: pickIso(row, ["created_at"]),
    storagePath: pickString(row, ["storage_path", "path"], ""),
    dealId: pickString(row, ["deal_id"], "") || null,
  };
}

export function mapActivity(row: LooseRow): {
  id: string;
  kind: string;
  title: string;
  detail: string;
  createdAt: string | null;
  entityType: string;
  entityId: string | null;
} {
  return {
    id: pickString(row, ["id"], ""),
    kind: pickString(row, ["kind"], ""),
    title: pickString(row, ["title"], ""),
    detail: pickString(row, ["detail", "body"], ""),
    createdAt: pickIso(row, ["created_at"]),
    entityType: pickString(row, ["entity_type", "entityType"], ""),
    entityId: pickString(row, ["entity_id", "entityId"], "") || null,
  };
}

export function mapLibraryItem(row: LooseRow): {
  id: string;
  kind: string;
  category: string;
  title: string;
  description: string;
  fileName: string;
  updatedAt: string | null;
  payloadBase64: string;
} {
  return {
    id: pickString(row, ["id"], ""),
    kind: pickString(row, ["kind", "doc_type"], "resource"),
    category: pickString(row, ["category", "doc_type", "kind"], "General"),
    title: pickString(row, ["title", "name", "file_name"], "Item"),
    description: pickString(row, ["description"], ""),
    fileName: pickString(row, ["file_name", "filename"], ""),
    updatedAt: pickIso(row, ["updated_at", "created_at"]),
    payloadBase64: pickString(row, ["payload_base64"], ""),
  };
}

export function mapPortalAccess(row: LooseRow): {
  id: string;
  dealId: string;
  email: string;
  organization: string;
  contactName: string;
  tier: string;
  role: string;
  revoked: boolean;
  ndaSignedAt: string | null;
} {
  return {
    id: pickString(row, ["id"], ""),
    dealId: pickString(row, ["deal_id"], ""),
    email: pickString(row, ["email"], ""),
    organization: pickString(row, ["organization"], ""),
    contactName: pickString(row, ["contact_name"], ""),
    tier: pickString(row, ["tier"], "teaser"),
    role: pickString(row, ["role"], "client"),
    revoked: row.revoked === true,
    ndaSignedAt: pickIso(row, ["nda_signed_at"]),
  };
}

export function mapDealRow(row: LooseRow, businessName: string): ReturnType<typeof mapEngagement> & {
  workspaceId: string;
  contactPhone: string;
  contactEmail: string;
  closingDate: string | null;
  businessEntityId: string;
} {
  const base = mapEngagement(row);
  const amountCents = pickNumber(row, ["amount_cents"]);
  const value = amountCents !== null ? amountCents / 100 : base.value;
  const contactName = pickString(row, ["contact_name", "contactName"], base.clientName);
  return {
    ...base,
    name: businessName || base.name,
    clientName: contactName,
    value,
    summary: pickString(row, ["summary"], base.summary),
    workspaceId: pickString(row, ["workspace_id"], ""),
    contactPhone: pickString(row, ["contact_phone"], ""),
    contactEmail: pickString(row, ["contact_email"], ""),
    closingDate: pickIso(row, ["closing_date"])?.slice(0, 10) ?? null,
    businessEntityId: pickString(row, ["business_entity_id"], ""),
  };
}