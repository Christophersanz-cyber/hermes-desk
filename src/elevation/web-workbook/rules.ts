import { formatPlain } from "./format";
import { WorkbookInputError, WorkbookLockedError } from "./errors";
import type {
  WorkbookAuditEntry,
  WorkbookCompany,
  WorkbookCompanyKind,
  WorkbookFile,
  WorkbookLine,
  WorkbookLineStatus,
  WorkbookLock,
} from "./types";

export type AuditDraft = Omit<WorkbookAuditEntry, "id" | "seq">;

const KINDS = new Set<WorkbookCompanyKind>(["operating", "real_estate"]);
const STATUSES = new Set<WorkbookLineStatus>(["accepted", "rejected", "suggested"]);

export function normalizeCode(value: string): string {
  const code = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (code.length < 2) throw new WorkbookInputError("Company code is required");
  return code;
}

export function normalizeKind(value: string): WorkbookCompanyKind {
  if (KINDS.has(value as WorkbookCompanyKind)) return value as WorkbookCompanyKind;
  throw new WorkbookInputError("Company kind is required");
}

export function assertUnlocked(lock: WorkbookLock): void {
  if (lock.locked) throw new WorkbookLockedError();
}

export function statusLabel(status: WorkbookLineStatus | null): string {
  if (status === "accepted") return "Accepted";
  if (status === "rejected") return "Rejected";
  if (status === "suggested") return "Suggested";
  return "Unset";
}

export function inclusionAudit(company: WorkbookCompany, included: boolean, actorName: string, actorId: string | null, now: string): { company: WorkbookCompany; audit: AuditDraft } {
  return {
    company: { ...company, included },
    audit: {
      workspaceId: company.workspaceId,
      dealId: company.dealId,
      actorId,
      actorName,
      page: "summary",
      fieldLabel: `${company.code} · ${company.name}`,
      action: included ? "included" : "excluded",
      oldValue: company.included ? "Included" : "Excluded",
      newValue: included ? "Included" : "Excluded",
      detail: `${company.name} is ${included ? "included in" : "excluded from"} combined totals.`,
      createdAt: now,
    },
  };
}

export function lockAudit(lock: WorkbookLock, locked: boolean, actorName: string, actorId: string | null, now: string): { lock: WorkbookLock; audit: AuditDraft } {
  return {
    lock: { ...lock, locked, updatedBy: actorId, updatedAt: now },
    audit: {
      workspaceId: lock.workspaceId,
      dealId: lock.dealId,
      actorId,
      actorName,
      page: "cover",
      fieldLabel: "Editing",
      action: locked ? "locked" : "unlocked",
      oldValue: lock.locked ? "Locked" : "Edit mode",
      newValue: locked ? "Locked" : "Edit mode",
      detail: locked ? "Workbook pages locked." : "Workbook editing unlocked.",
      createdAt: now,
    },
  };
}

export function applyLinePatch(
  line: WorkbookLine,
  patch: { amountCents?: number | null; textValue?: string | null; status?: WorkbookLineStatus | null },
  actorName: string,
  actorId: string | null,
  now: string,
): { line: WorkbookLine; audit: AuditDraft } {
  if (!line.editable) throw new WorkbookInputError("That figure is calculated");
  let next = { ...line };
  let field = line.label;
  let action = "edited";
  let oldValue: string;
  let newValue: string;
  if (patch.status !== undefined) {
    if (line.bucket !== "addback") throw new WorkbookInputError("Only add-backs have a status");
    if (patch.status && !STATUSES.has(patch.status)) throw new WorkbookInputError("Status is required");
    next = { ...next, status: patch.status };
    action = "status";
    oldValue = statusLabel(line.status);
    newValue = statusLabel(patch.status);
    field = line.label;
  } else if (patch.textValue !== undefined) {
    const text = (patch.textValue ?? "").trim();
    if (!text && line.lineKey !== "advisor_note") throw new WorkbookInputError("Enter a value");
    next = { ...next, textValue: text, highlight: text };
    oldValue = line.textValue ?? "";
    newValue = text;
  } else if (patch.amountCents !== undefined) {
    if (patch.amountCents == null || !Number.isInteger(patch.amountCents)) throw new WorkbookInputError("Enter an amount");
    next = { ...next, amountCents: patch.amountCents, highlight: formatPlain(patch.amountCents) };
    oldValue = formatPlain(line.amountCents);
    newValue = formatPlain(patch.amountCents);
  } else {
    throw new WorkbookInputError("Nothing to save");
  }
  return {
    line: next,
    audit: {
      workspaceId: line.workspaceId,
      dealId: line.dealId,
      actorId,
      actorName,
      page: line.page,
      fieldLabel: field,
      action,
      oldValue,
      newValue,
      detail: `${field} changed from ${oldValue} to ${newValue}.`,
      createdAt: now,
    },
  };
}

export function assignAudit(file: WorkbookFile, company: WorkbookCompany, actorName: string, actorId: string | null, now: string): { file: WorkbookFile; audit: AuditDraft } {
  if (file.dealId !== company.dealId) throw new WorkbookInputError("That company is not on this engagement");
  return {
    file: { ...file, companyId: company.id },
    audit: {
      workspaceId: file.workspaceId,
      dealId: file.dealId,
      actorId,
      actorName,
      page: "addbacks",
      fieldLabel: file.name,
      action: "assigned",
      oldValue: "Unassigned",
      newValue: company.name,
      detail: `${file.name} assigned to ${company.name}. It stays out of totals until its figures are on that company.`,
      createdAt: now,
    },
  };
}
