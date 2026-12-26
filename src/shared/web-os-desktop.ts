/** Elevate Web OS origin used by the desktop `/api/desktop/*` client. */
export const ELEVATE_WEB_OS_DESKTOP_ORIGIN = "https://elevate-web-os.vercel.app";
export const WEB_OS_DESKTOP_TIMEOUT_MS = 15_000;

export const WEB_OS_DESKTOP_COPY = {
  missing: "Elevate Web OS does not have this desktop service yet. Try again after the website is updated.",
  html: "Elevate Web OS returned a web page instead of the desktop response. Try again after the website is updated.",
  redirect: "Elevate Web OS tried to send this request somewhere else, so it was stopped.",
  timeout: "The Elevate Web OS request timed out. Check your network, then retry.",
  offline: "Could not reach Elevate Web OS. Check your network, then retry.",
  signedOut: "Sign in under Settings → Elevation HFC, then try again.",
  generic: "Elevate OS could not load that Elevate Web OS resource.",
  envelopesMissing: "Elevate Web OS does not have the desktop NDA envelope service yet. Portal links still work below. Try again after the website is updated.",
  libraryMissing: "Elevate Web OS library is unavailable. Showing workspace templates from Supabase.",
  sopMissing: "Elevate Web OS SOP search is unavailable. Try again after the website is updated.",
  industryMissing: "Elevate Web OS industry benchmarks are unavailable. Try again after the website is updated.",
  questionsMissing: "Elevate Web OS does not have the desktop client questions service yet. Try again after the website is updated.",
  replyEmpty: "Write a reply before sending.",
} as const;

export type WebOsDesktopErr = {
  ok: false;
  code: "signed-out" | "offline" | "missing" | "error";
  message: string;
  retryable: boolean;
};

export type WebOsDesktopOk<T> = { ok: true; data: T };
export type WebOsDesktopResult<T> = WebOsDesktopOk<T> | WebOsDesktopErr;

export type WebOsLibraryItem = {
  id: string;
  kind: string;
  category: string;
  title: string;
  description: string;
  fileName: string;
  updatedAt: string | null;
  source: "builtin" | "workspace";
};

export type WebOsSopHit = {
  citation: string;
  sectionId: string;
  heading: string;
  excerpt: string;
};

export type WebOsSopSearch = {
  query: string;
  summary: string;
  hits: WebOsSopHit[];
};

export type WebOsIndustryRow = {
  industry: string;
  naics: string;
  sdeMultipleLow: number | null;
  sdeMultipleHigh: number | null;
  sdeCostPct: number | null;
  ebitdaPct: number | null;
  netIncomePct: number | null;
  costStructure: string;
  notes: string;
  edition: string;
};

export type WebOsEnvelopeSigner = {
  signerId: string;
  slot: number;
  name: string;
  email: string;
  title: string;
  role: string;
  status: "pending" | "sent" | "viewed" | "signed";
  signedAt: string | null;
  sentAt: string | null;
  viewedAt: string | null;
  accessId: string | null;
  portalUrl: string | null;
};

export type WebOsEnvelope = {
  envelopeId: string;
  status: string;
  dealId: string;
  sendBlank: boolean;
  modeKnown: boolean;
  prefillFields: { effectiveDate: string; partyName: string; partyLocation: string; title: string };
  signers: WebOsEnvelopeSigner[];
  createdAt: string | null;
  updatedAt: string | null;
};

export type WebOsLegacySignedAccess = {
  accessId: string;
  signerName: string;
  signerEmail: string;
  signedAt: string | null;
};

export type WebOsEnvelopePanel = {
  envelopes: WebOsEnvelope[];
  legacySignedAccesses: WebOsLegacySignedAccess[];
};

export type WebOsEnvelopeSend = {
  dealId: string;
  envelopeId?: string;
  sendBlank: boolean;
  intent: "send" | "copy";
  signer: { name: string; email: string; title?: string; role?: string; organization?: string };
  prefillFields?: { effectiveDate?: string; partyName?: string; partyLocation?: string; title?: string };
};

export type WebOsEnvelopeSendResult = {
  to: string;
  url: string;
  sent: boolean;
  envelope: WebOsEnvelope | null;
};

export type WebOsFilePayload = {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
};

export type WebOsQuestionMessage = {
  id: string;
  role: "client" | "advisor";
  body: string;
  createdAt: string | null;
  authorName: string;
};

export type WebOsQuestionThread = {
  id: string;
  dealId: string;
  businessName: string;
  contactName: string;
  clientEmail: string;
  needsReply: boolean;
  updatedAt: string | null;
  messages: WebOsQuestionMessage[];
};

export type WebOsQuestionReplyResult = {
  thread: WebOsQuestionThread | null;
  emailed: boolean;
};

export function webOsDesktopUrl(path: string, origin = ELEVATE_WEB_OS_DESKTOP_ORIGIN): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${origin}${clean}`;
}

export function allowedWebOsDesktopUrl(value: string | null | undefined, origin = ELEVATE_WEB_OS_DESKTOP_ORIGIN): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return null;
    if (parsed.origin !== origin) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function allowedWebOsSigningUrl(value: string | null | undefined, origin = ELEVATE_WEB_OS_DESKTOP_ORIGIN): string | null {
  const allowed = allowedWebOsDesktopUrl(value, origin);
  if (!allowed) return null;
  try {
    const parsed = new URL(allowed);
    if (parsed.pathname.startsWith("/nda/") || parsed.pathname.startsWith("/invite/") || parsed.pathname.startsWith("/portal/")) {
      return allowed;
    }
    return null;
  } catch {
    return null;
  }
}

export function webOsTemplatesPageUrl(origin = ELEVATE_WEB_OS_DESKTOP_ORIGIN): string {
  return `${origin}/settings?tab=templates`;
}

export function webOsDealPortalsUrl(dealId: string, origin = ELEVATE_WEB_OS_DESKTOP_ORIGIN): string {
  return `${origin}/deals/${encodeURIComponent(dealId)}/portals`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function parseWebOsLibraryRow(row: unknown, fallbackKind: string): WebOsLibraryItem | null {
  const item = asRecord(row);
  if (!item) return null;
  const title = asString(item.title) || asString(item.name);
  const fileName = asString(item.fileName) || asString(item.file_name);
  const id = asString(item.id) || (fileName ? `shipped:${fileName}` : "");
  if (!id || !title) return null;
  const sourceRaw = asString(item.source) || asString(item.origin);
  const source: "builtin" | "workspace" = sourceRaw === "workspace" || sourceRaw === "uploaded" || Boolean(item.workspace)
    ? "workspace"
    : (id.startsWith("builtin:") || id.startsWith("shipped:") || sourceRaw === "builtin" || sourceRaw === "shipped" ? "builtin" : "workspace");
  return {
    id,
    kind: asString(item.kind) || fallbackKind,
    category: asString(item.category) || (fallbackKind === "resource" ? "note" : "form"),
    title,
    description: asString(item.description),
    fileName,
    updatedAt: asString(item.updatedAt) || asString(item.updated_at) || null,
    source,
  };
}

export function parseWebOsLibraryItems(payload: unknown, kind?: "template" | "resource"): WebOsLibraryItem[] {
  const root = asRecord(payload);
  const templates = Array.isArray(root?.templates) ? root.templates : [];
  const resources = Array.isArray(root?.resources) ? root.resources : [];
  const legacy = Array.isArray(payload) ? payload : Array.isArray(root?.items) ? root.items : Array.isArray(root?.data) ? root.data : [];
  const rows = templates.length || resources.length
    ? [
      ...templates.map((row) => parseWebOsLibraryRow(row, "template")),
      ...resources.map((row) => parseWebOsLibraryRow(row, "resource")),
    ]
    : legacy.map((row) => parseWebOsLibraryRow(row, "template"));
  const items = rows.filter((row): row is WebOsLibraryItem => Boolean(row));
  const filtered = kind ? items.filter((row) => row.kind === kind) : items;
  const seen = new Set<string>();
  return filtered.filter((row) => {
    const key = row.id.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function webOsLibraryFileQuery(item: Pick<WebOsLibraryItem, "id" | "fileName" | "kind" | "source">): { id?: string; name?: string } {
  if (item.id.startsWith("shipped:") || item.id.startsWith("builtin:")) {
    return { name: item.fileName || item.id.replace(/^(shipped|builtin):/, "") };
  }
  if (item.kind === "template" && item.source === "builtin" && item.fileName) return { name: item.fileName };
  return { id: item.id };
}

export function parseWebOsSopSearch(payload: unknown, query: string): WebOsSopSearch {
  const root = asRecord(payload) ?? {};
  const hitsRaw = Array.isArray(root.hits) ? root.hits : Array.isArray(root.results) ? root.results : Array.isArray(root.matches) ? root.matches : [];
  const hits = hitsRaw.flatMap((row) => {
    const item = asRecord(row);
    if (!item) return [];
    const chunk = asRecord(item.chunk) ?? item;
    const sectionId = asString(chunk.sectionId) || asString(item.sectionId) || asString(item.section) || asString(item.id);
    const heading = asString(chunk.heading) || asString(item.heading) || asString(item.title);
    const citation = asString(item.citation) || [sectionId, heading].filter(Boolean).join(" · ");
    const excerpt = asString(item.excerpt) || asString(item.body) || asString(chunk.body);
    if (!citation && !excerpt) return [];
    return [{
      citation: citation || "SOP 50 10 8.1",
      sectionId,
      heading,
      excerpt: excerpt.slice(0, 800),
    }];
  });
  return {
    query: asString(root.query) || query,
    summary: asString(root.summary) || asString(root.answer) || (hits[0]?.excerpt ?? ""),
    hits,
  };
}

function pctFromText(value: unknown, label: RegExp): number | null {
  const text = asString(value);
  const match = label.exec(text);
  return match ? Number(match[1]) : null;
}

function sdeCostFromText(value: unknown): number | null {
  return pctFromText(value, /SDE\s+([0-9]+(?:\.[0-9]+)?)\s*%/i);
}

export function parseWebOsIndustryRows(payload: unknown): WebOsIndustryRow[] {
  const root = asRecord(payload);
  const rows = Array.isArray(payload) ? payload : Array.isArray(root?.rows) ? root.rows : Array.isArray(root?.items) ? root.items : [];
  return rows.flatMap((row) => {
    const item = asRecord(row);
    if (!item) return [];
    const industry = asString(item.industry) || asString(item.name);
    const naics = asString(item.naics);
    if (!industry && !naics) return [];
    const metrics = asRecord(item.metrics);
    const range = asRecord(metrics?.sde_multiple_range) ?? asRecord(item.sdeMultipleRange);
    const cost = asRecord(metrics?.cost_structure_pct_of_sales);
    const costStructure = asString(item.costStructure);
    return [{
      industry: industry || "Industry",
      naics,
      sdeMultipleLow: asNumber(item.sdeMultipleLow) ?? asNumber(range?.low),
      sdeMultipleHigh: asNumber(item.sdeMultipleHigh) ?? asNumber(range?.high),
      sdeCostPct: asNumber(item.sdeCostPct) ?? asNumber(cost?.sde) ?? asNumber(item.sde) ?? sdeCostFromText(costStructure),
      ebitdaPct: asNumber(item.ebitdaPct) ?? asNumber(cost?.ebitda) ?? pctFromText(costStructure, /EBITDA\s+([0-9]+(?:\.[0-9]+)?)\s*%/i),
      netIncomePct: asNumber(item.netIncomePct) ?? asNumber(cost?.net_income) ?? pctFromText(costStructure, /Net income\s+([0-9]+(?:\.[0-9]+)?)\s*%/i),
      costStructure,
      notes: asString(item.notes),
      edition: asString(item.edition) || asString(root?.edition) || "",
    }];
  });
}

function parseSignerStatus(value: unknown): WebOsEnvelopeSigner["status"] {
  if (value === "signed" || value === "sent" || value === "viewed" || value === "pending") return value;
  if (value === "Viewed") return "viewed";
  if (value === "Signed") return "signed";
  if (value === "Sent") return "sent";
  return "pending";
}

export function parseWebOsEnvelope(value: unknown): WebOsEnvelope | null {
  const item = asRecord(value);
  if (!item) return null;
  const envelopeId = asString(item.envelopeId) || asString(item.id);
  if (!envelopeId) return null;
  const prefill = asRecord(item.prefillFields) ?? {};
  const signers = Array.isArray(item.signers) ? item.signers.flatMap((row, index) => {
    const signer = asRecord(row);
    if (!signer) return [];
    return [{
      signerId: asString(signer.signerId) || asString(signer.id) || `slot-${index + 1}`,
      slot: asNumber(signer.slot) ?? index + 1,
      name: asString(signer.name),
      email: asString(signer.email),
      title: asString(signer.title),
      role: asString(signer.role),
      status: parseSignerStatus(signer.status),
      signedAt: asString(signer.signedAt) || null,
      sentAt: asString(signer.sentAt) || null,
      viewedAt: asString(signer.viewedAt) || null,
      accessId: asString(signer.accessId) || null,
      portalUrl: asString(signer.portalUrl) || asString(signer.signingUrl) || null,
    }];
  }) : [];
  const prefillSource = asRecord(item.prefill) ?? prefill;
  const modeKnown = typeof item.sendBlank === "boolean" || item.mode === "blank" || item.mode === "prefill" || item.sendMode === "blank" || item.sendMode === "prefill";
  const sendBlank = item.sendBlank === true || item.mode === "blank" || item.sendMode === "blank"
    ? true
    : item.sendBlank === false || item.mode === "prefill" || item.sendMode === "prefill"
      ? false
      : true;
  return {
    envelopeId,
    status: asString(item.status) || "sent",
    dealId: asString(item.dealId),
    sendBlank,
    modeKnown,
    prefillFields: {
      effectiveDate: asString(prefillSource.effectiveDate),
      partyName: asString(prefillSource.partyName),
      partyLocation: asString(prefillSource.partyLocation),
      title: asString(prefillSource.title),
    },
    signers,
    createdAt: asString(item.createdAt) || null,
    updatedAt: asString(item.updatedAt) || null,
  };
}

export function parseWebOsEnvelopes(payload: unknown): WebOsEnvelope[] {
  const root = asRecord(payload);
  const rows = Array.isArray(payload) ? payload : Array.isArray(root?.envelopes) ? root.envelopes : Array.isArray(root?.data) ? root.data : [];
  return rows.flatMap((row) => {
    const parsed = parseWebOsEnvelope(row);
    return parsed ? [parsed] : [];
  });
}

export function parseWebOsLegacySignedAccesses(payload: unknown): WebOsLegacySignedAccess[] {
  const root = asRecord(payload);
  const rows = Array.isArray(root?.legacySignedAccesses) ? root.legacySignedAccesses : [];
  return rows.flatMap((row) => {
    const item = asRecord(row);
    if (!item) return [];
    const accessId = asString(item.accessId) || asString(item.id);
    if (!accessId) return [];
    return [{
      accessId,
      signerName: asString(item.signerName) || asString(item.contactName) || asString(item.name),
      signerEmail: asString(item.signerEmail) || asString(item.email),
      signedAt: asString(item.signedAt) || asString(item.ndaSignedAt) || null,
    }];
  });
}

export function parseWebOsEnvelopePanel(payload: unknown): WebOsEnvelopePanel {
  return {
    envelopes: parseWebOsEnvelopes(payload),
    legacySignedAccesses: parseWebOsLegacySignedAccesses(payload),
  };
}

export function envelopeStatusLabel(envelope: Pick<WebOsEnvelope, "status" | "signers">): string {
  const signed = envelope.signers.filter((row) => row.status === "signed").length;
  const total = envelope.signers.length;
  if (envelope.status === "completed") return "Completed";
  if (envelope.status === "partially_signed") return `Partially signed (${signed}/${total || signed})`;
  if (envelope.status === "draft") return "Draft";
  if (signed > 0 && signed < total) return `Partially signed (${signed}/${total})`;
  if (signed > 0 && signed === total) return "Completed";
  return "Sent";
}

export function signerStatusLabel(status: WebOsEnvelopeSigner["status"]): string {
  if (status === "signed") return "Signed";
  if (status === "viewed") return "Viewed";
  if (status === "sent") return "Sent";
  return "Pending";
}

function parseQuestionRole(value: unknown): WebOsQuestionMessage["role"] {
  const raw = asString(value).toLowerCase();
  if (raw === "advisor" || raw === "staff" || raw === "reply") return "advisor";
  return "client";
}

export function parseWebOsQuestionMessage(value: unknown, index = 0): WebOsQuestionMessage | null {
  const item = asRecord(value);
  if (!item) return null;
  const body = asString(item.body) || asString(item.text) || asString(item.message) || asString(item.reply) || asString(item.detail) || asString(item.title);
  if (!body) return null;
  return {
    id: asString(item.id) || `msg-${index + 1}`,
    role: parseQuestionRole(item.role ?? item.author ?? item.from),
    body,
    createdAt: asString(item.createdAt) || asString(item.created_at) || null,
    authorName: asString(item.authorName) || asString(item.contactName) || asString(item.name),
  };
}

export function parseWebOsQuestionThread(value: unknown): WebOsQuestionThread | null {
  const item = asRecord(value);
  if (!item) return null;
  const dealId = asString(item.dealId) || asString(item.engagementId) || asString(item.id);
  if (!dealId) return null;
  const messagesRaw = Array.isArray(item.messages) ? item.messages : Array.isArray(item.thread) ? item.thread : [];
  const messages = messagesRaw.flatMap((row, index) => {
    const parsed = parseWebOsQuestionMessage(row, index);
    return parsed ? [parsed] : [];
  });
  const last = messages[messages.length - 1];
  const needsReply = item.needsReply === true || item.awaitingReply === true
    || (item.needsReply !== false && last?.role === "client");
  return {
    id: asString(item.id) || asString(item.threadId) || dealId,
    dealId,
    businessName: asString(item.businessName) || asString(item.dealName) || asString(item.name),
    contactName: asString(item.contactName) || asString(item.clientName),
    clientEmail: asString(item.clientEmail) || asString(item.email),
    needsReply,
    updatedAt: asString(item.updatedAt) || asString(item.updated_at) || asString(item.latestAt) || last?.createdAt || null,
    messages,
  };
}

export function parseWebOsQuestionThreads(payload: unknown): WebOsQuestionThread[] {
  const root = asRecord(payload);
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.threads) ? root.threads
      : Array.isArray(root?.questions) ? root.questions
        : Array.isArray(root?.data) ? root.data
          : root?.thread && typeof root.thread === "object" && !Array.isArray(root.thread) ? [root.thread]
            : root && (root.dealId || root.messages) ? [root]
              : [];
  return rows.flatMap((row) => {
    const parsed = parseWebOsQuestionThread(row);
    return parsed ? [parsed] : [];
  });
}

export function awaitingReplyCount(threads: WebOsQuestionThread[]): number {
  return threads.filter((row) => row.needsReply).length;
}

export function mergeLibraryItems<T extends { id: string; fileName: string; title: string }>(
  webOs: T[],
  workspace: T[],
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of [...webOs, ...workspace]) {
    const key = `${row.id}::${row.fileName || row.title}`.toLowerCase();
    if (seen.has(key) || seen.has(row.id.toLowerCase())) continue;
    seen.add(key);
    seen.add(row.id.toLowerCase());
    out.push(row);
  }
  return out;
}

export function formatHaloKnowledgeBlock(input: {
  sop?: WebOsSopSearch | null;
  industry?: WebOsIndustryRow[] | null;
  libraryTitles?: string[] | null;
  libraryItems?: Array<{ title: string; description?: string; category?: string }> | null;
  knowledgeNotes?: string[] | null;
  diagnostics?: string[] | null;
}): string {
  const lines: string[] = ["Elevate Web OS knowledge (live):"];
  if (input.sop?.hits.length) {
    lines.push("SBA SOP 50 10 8.1:");
    if (input.sop.summary) lines.push(input.sop.summary.slice(0, 600));
    for (const hit of input.sop.hits.slice(0, 6)) {
      lines.push(`- ${hit.citation}: ${hit.excerpt.slice(0, 400)}`);
    }
  } else if (input.sop === null) {
    lines.push("SBA SOP 50 10 8.1: unavailable. Elevate Web OS did not return SOP excerpts.");
  }
  if (input.industry?.length) {
    lines.push("Industry benchmarks:");
    for (const row of input.industry.slice(0, 6)) {
      const multiple = row.sdeMultipleLow !== null && row.sdeMultipleHigh !== null
        ? `SDE multiple ${row.sdeMultipleLow}–${row.sdeMultipleHigh}`
        : "SDE multiple n/a";
      const cost = row.costStructure
        || [
          row.sdeCostPct !== null ? `SDE ${row.sdeCostPct}% of sales` : "",
          row.ebitdaPct !== null ? `EBITDA ${row.ebitdaPct}%` : "",
          row.netIncomePct !== null ? `Net income ${row.netIncomePct}%` : "",
        ].filter(Boolean).join(" · ")
        || "cost structure n/a";
      const notes = row.notes ? ` · ${row.notes}` : "";
      lines.push(`- ${row.industry} · NAICS ${row.naics || "—"} · ${multiple} · ${cost}${notes}`);
    }
  } else if (input.industry && input.industry.length === 0) {
    lines.push("Industry benchmarks: none returned for this query.");
  }
  if (input.knowledgeNotes?.length) {
    lines.push("Knowledge tab documents and notes:");
    for (const note of input.knowledgeNotes.slice(0, 8)) lines.push(`- ${note.slice(0, 400)}`);
  }
  if (input.libraryItems?.length) {
    lines.push("Forms & Templates excerpts:");
    for (const item of input.libraryItems.slice(0, 12)) {
      const summary = item.description?.trim() ? ` — ${item.description.trim().slice(0, 240)}` : "";
      lines.push(`- ${item.title}${item.category ? ` (${item.category})` : ""}${summary}`);
    }
  } else if (input.libraryTitles?.length) {
    lines.push("Forms & Templates:");
    for (const title of input.libraryTitles.slice(0, 12)) lines.push(`- ${title}`);
  }
  if (input.diagnostics?.length) {
    lines.push("Knowledge diagnostics:");
    for (const note of input.diagnostics) lines.push(`- ${note}`);
  }
  return lines.length > 1 ? lines.join("\n") : (input.diagnostics?.length ? `Elevate Web OS knowledge (live):\n${input.diagnostics.map((note) => `- ${note}`).join("\n")}` : "");
}
