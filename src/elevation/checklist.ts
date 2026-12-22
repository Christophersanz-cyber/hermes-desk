import type { ElevationChecklistItem, ElevationChecklistStatus } from "../shared/elevation";

export type Filings = { filed: Record<string, string[]>; waived: Record<string, string> };
export type ChecklistOverrides = { items: { id: string; title: string; group: string; notes: string }[] };

const BASE_SLOTS: { id: string; title: string; group: string }[] = [
  { id: "doc_pl", title: "Profit & Loss (full year)", group: "Package documents" },
  { id: "doc_pl_ytd", title: "Profit & Loss (YTD)", group: "Package documents" },
  { id: "doc_balance_sheet", title: "Balance sheet", group: "Package documents" },
  { id: "doc_tax_returns", title: "Federal tax returns", group: "Package documents" },
  { id: "bor-debt-sched", title: "Business debt schedule", group: "Borrower" },
  { id: "bor-org-docs", title: "Organization documents", group: "Borrower" },
];

export function emptyFilings(): Filings {
  return { filed: {}, waived: {} };
}

export function parseFilings(body: string | null): Filings {
  if (!body) return emptyFilings();
  try {
    const parsed = JSON.parse(body) as Partial<Filings>;
    const filed: Record<string, string[]> = {};
    if (parsed.filed && typeof parsed.filed === "object") {
      for (const [key, value] of Object.entries(parsed.filed)) {
        const names = Array.isArray(value) ? value.map((name) => String(name).slice(0, 180)).filter(Boolean) : [];
        if (names.length) filed[cleanId(key)] = names;
      }
    }
    const waived: Record<string, string> = {};
    if (parsed.waived && typeof parsed.waived === "object") {
      for (const [key, value] of Object.entries(parsed.waived)) {
        const reason = String(value ?? "").trim().slice(0, 400);
        if (reason) waived[cleanId(key)] = reason;
      }
    }
    return { filed, waived };
  } catch {
    return emptyFilings();
  }
}

export function parseOverrides(body: string | null): ChecklistOverrides {
  if (!body) return { items: [] };
  try {
    const parsed = JSON.parse(body) as Partial<ChecklistOverrides>;
    const items = Array.isArray(parsed.items)
      ? parsed.items.flatMap((row) => {
          const id = cleanId(String(row?.id ?? ""));
          const title = String(row?.title ?? "").trim().slice(0, 180);
          const group = String(row?.group ?? "Custom").trim().slice(0, 80) || "Custom";
          const notes = String(row?.notes ?? "").trim().slice(0, 400);
          return id && title ? [{ id, title, group, notes }] : [];
        })
      : [];
    return { items };
  } catch {
    return { items: [] };
  }
}

function cleanId(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 48);
}

export function mergeFilings(advisor: Filings, client: Filings): Filings {
  const filed: Record<string, string[]> = {};
  for (const source of [client.filed, advisor.filed]) {
    for (const [id, names] of Object.entries(source)) {
      filed[id] = [...new Set([...(filed[id] ?? []), ...names])];
    }
  }
  const waived: Record<string, string> = { ...client.waived, ...advisor.waived };
  for (const [id, names] of Object.entries(advisor.filed)) {
    if (names.length && !advisor.waived[id]) delete waived[id];
  }
  return { filed, waived };
}

export function parseApproved(body: string | null): Record<string, string> {
  if (!body) return {};
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const note = String(value ?? "").trim().slice(0, 400);
      if (note || value === true) out[cleanId(key)] = note || "Approved";
    }
    return out;
  } catch {
    return {};
  }
}

function catalogRows(overrides: ChecklistOverrides): { id: string; title: string; group: string }[] {
  const seen = new Set<string>();
  const rows = [...BASE_SLOTS];
  for (const item of overrides.items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    rows.push({ id: item.id, title: item.title, group: item.group });
  }
  return rows;
}

export function buildChecklist(input: {
  filings: Filings;
  approved: Record<string, string>;
  overrides: ChecklistOverrides;
  documentNames: readonly string[];
  blankDocumentNames?: readonly string[];
}): ElevationChecklistItem[] {
  const blanks = new Set((input.blankDocumentNames ?? []).map((name) => name.trim()).filter(Boolean));
  return catalogRows(input.overrides).map((row) => {
    const waived = input.filings.waived[row.id];
    const filed = (input.filings.filed[row.id] ?? []).filter((name) => !blanks.has(name));
    const matched = input.documentNames.filter((name) => {
      if (blanks.has(name) && !filed.includes(name)) return false;
      return name.includes(row.id) || filed.includes(name);
    });
    const files = [...new Set([...filed, ...matched])];
    let status: ElevationChecklistStatus = "requested";
    let notes = input.overrides.items.find((item) => item.id === row.id)?.notes ?? "";
    if (waived) {
      status = "waived";
      notes = waived;
    } else if (input.approved[row.id]) {
      status = "approved";
      notes = input.approved[row.id] || notes;
    } else if (files.length > 0) {
      status = "uploaded";
      notes = files.join("; ") || notes;
    }
    return { id: row.id, title: row.title, group: row.group, status, notes };
  });
}

export function applyChecklistPatch(filings: Filings, approved: Record<string, string>, itemId: string, status: ElevationChecklistStatus, notes: string): { filings: Filings; approved: Record<string, string> } {
  const id = cleanId(itemId);
  const nextFilings: Filings = { filed: { ...filings.filed }, waived: { ...filings.waived } };
  const nextApproved = { ...approved };
  delete nextFilings.waived[id];
  if (status === "waived") {
    nextFilings.waived[id] = notes.trim().slice(0, 400) || "Waived";
    delete nextFilings.filed[id];
    delete nextApproved[id];
    return { filings: nextFilings, approved: nextApproved };
  }
  if (status === "approved") {
    nextApproved[id] = notes.trim().slice(0, 400) || "Approved";
    return { filings: nextFilings, approved: nextApproved };
  }
  if (status === "uploaded") {
    const names = notes.split(/[;\n]/).map((part) => part.trim()).filter(Boolean).slice(0, 20);
    if (names.length) nextFilings.filed[id] = names;
    delete nextApproved[id];
    return { filings: nextFilings, approved: nextApproved };
  }
  delete nextFilings.filed[id];
  delete nextApproved[id];
  return { filings: nextFilings, approved: nextApproved };
}