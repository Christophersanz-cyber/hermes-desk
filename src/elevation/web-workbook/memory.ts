import { randomUUID } from "node:crypto";
import { WorkbookInputError } from "./errors";
import { applyLinePatch, assertUnlocked, assignAudit, inclusionAudit, lockAudit, normalizeCode, normalizeKind } from "./rules";
import { buildInventedWorkbook } from "./sample";
import type { FinancialWorkbook, StatementType } from "../workbook";
import type { WorkbookLine, WorkbookLineStatus, WorkbookPagesSnapshot } from "./types";

export class MemoryWorkbookPages {
  private snapshot: WorkbookPagesSnapshot;

  constructor(snapshot: WorkbookPagesSnapshot) {
    this.snapshot = snapshot;
  }

  static invented(dealId: string, businessName: string, contactName: string, workspaceId = "demo-ws-1"): MemoryWorkbookPages {
    return new MemoryWorkbookPages(buildInventedWorkbook({ workspaceId, dealId, businessName, contactName }));
  }

  load(): WorkbookPagesSnapshot {
    return structuredClone(this.snapshot);
  }

  replace(snapshot: WorkbookPagesSnapshot): WorkbookPagesSnapshot {
    this.snapshot = structuredClone(snapshot);
    return this.load();
  }

  applyImportedWorkbook(workbook: FinancialWorkbook, actorName: string, actorId: string | null): WorkbookPagesSnapshot {
    assertUnlocked(this.snapshot.lock);
    const operating = this.snapshot.companies.filter((company) => company.included && company.kind !== "real_estate");
    const targetId = workbook.importCompanyId && operating.some((company) => company.id === workbook.importCompanyId)
      ? workbook.importCompanyId
      : operating.length === 1
        ? operating[0]!.id
        : "";
    const periodLabel = (periodId: string) => workbook.periods.find((period) => period.id === periodId)?.label ?? periodId;
    const nextLines = this.snapshot.lines.map((line) => ({ ...line }));
    const audits = [...this.snapshot.audit];
    const touch = (line: WorkbookLine, amountCents: number | null) => {
      if (line.amountCents === amountCents) return;
      const patched = applyLinePatch(line, { amountCents }, actorName, actorId, new Date().toISOString());
      const index = nextLines.findIndex((row) => row.id === line.id);
      if (index >= 0) nextLines[index] = patched.line;
      audits.unshift(entry(patched.audit, audits.reduce((max, row) => Math.max(max, row.seq), 0) + 1));
    };
    const statements: StatementType[] = ["income", "balance", "cashflow", "debt"];
    for (const statement of statements) {
      for (const [lineKey, byPeriod] of Object.entries(workbook.cells[statement] ?? {})) {
        for (const [periodId, amount] of Object.entries(byPeriod ?? {})) {
          if (typeof amount !== "number" || !Number.isFinite(amount)) continue;
          const page = statement === "income" ? "sde" : statement;
          const period = periodLabel(periodId);
          const matches = nextLines.filter((line) => line.page === page && line.lineKey === lineKey && line.period === period);
          const writable = targetId ? matches.filter((line) => line.companyId === targetId) : matches;
          if (writable.length === 1) touch(writable[0]!, Math.round(amount * 100));
        }
      }
    }
    for (const addBack of workbook.addBacks) {
      for (const [periodId, amount] of Object.entries(addBack.values ?? {})) {
        if (typeof amount !== "number" || !Number.isFinite(amount)) continue;
        const period = periodLabel(periodId);
        const matches = nextLines.filter((line) => line.page === "addbacks" && line.period === period && (line.lineKey === addBack.id || line.label.trim().toLowerCase() === addBack.label.trim().toLowerCase()));
        const writable = targetId ? matches.filter((line) => line.companyId === targetId) : matches;
        if (writable.length === 1) touch(writable[0]!, Math.round(amount * 100));
      }
    }
    this.snapshot = { ...this.snapshot, lines: nextLines, audit: audits };
    return this.load();
  }

  setLock(locked: boolean, actorName: string, actorId: string | null): WorkbookPagesSnapshot {
    const now = new Date().toISOString();
    const next = lockAudit(this.snapshot.lock, locked, actorName, actorId, now);
    this.snapshot = {
      ...this.snapshot,
      lock: next.lock,
      audit: [entry(next.audit, this.nextSeq()), ...this.snapshot.audit],
    };
    return this.load();
  }

  setIncluded(companyId: string, included: boolean, actorName: string, actorId: string | null): WorkbookPagesSnapshot {
    assertUnlocked(this.snapshot.lock);
    const current = this.snapshot.companies.find((row) => row.id === companyId);
    if (!current) throw new WorkbookInputError("That company is not on this engagement");
    const next = inclusionAudit(current, included, actorName, actorId, new Date().toISOString());
    this.snapshot = {
      ...this.snapshot,
      companies: this.snapshot.companies.map((row) => row.id === companyId ? next.company : row),
      audit: [entry(next.audit, this.nextSeq()), ...this.snapshot.audit],
    };
    return this.load();
  }

  updateLine(
    lineId: string,
    patch: { amountCents?: number | null; textValue?: string | null; status?: WorkbookLineStatus | null },
    actorName: string,
    actorId: string | null,
  ): WorkbookPagesSnapshot {
    assertUnlocked(this.snapshot.lock);
    const current = this.snapshot.lines.find((row) => row.id === lineId);
    if (!current) throw new WorkbookInputError("That line is not on this engagement");
    const next = applyLinePatch(current, patch, actorName, actorId, new Date().toISOString());
    this.snapshot = {
      ...this.snapshot,
      lines: this.snapshot.lines.map((row) => row.id === lineId ? next.line : row),
      audit: [entry(next.audit, this.nextSeq()), ...this.snapshot.audit],
    };
    return this.load();
  }

  assignFile(fileId: string, companyId: string, actorName: string, actorId: string | null): WorkbookPagesSnapshot {
    assertUnlocked(this.snapshot.lock);
    const file = this.snapshot.files.find((row) => row.id === fileId);
    const company = this.snapshot.companies.find((row) => row.id === companyId);
    if (!file) throw new WorkbookInputError("That file is not on this engagement");
    if (!company) throw new WorkbookInputError("That company is not on this engagement");
    const next = assignAudit(file, company, actorName, actorId, new Date().toISOString());
    this.snapshot = {
      ...this.snapshot,
      files: this.snapshot.files.map((row) => row.id === fileId ? next.file : row),
      audit: [entry(next.audit, this.nextSeq()), ...this.snapshot.audit],
    };
    return this.load();
  }

  createCompany(name: string, code: string, kind: string, actorName: string, actorId: string | null): WorkbookPagesSnapshot {
    assertUnlocked(this.snapshot.lock);
    const normalized = normalizeCode(code);
    const companyKind = normalizeKind(kind);
    const trimmed = name.trim();
    if (trimmed.length < 2) throw new WorkbookInputError("Company name is required");
    if (this.snapshot.companies.some((row) => row.code === normalized)) throw new WorkbookInputError("That company code is already used");
    const now = new Date().toISOString();
    const position = this.snapshot.companies.reduce((max, row) => Math.max(max, row.position), -1) + 1;
    const created = {
      id: randomUUID(),
      workspaceId: this.snapshot.lock.workspaceId,
      dealId: this.snapshot.dealId,
      code: normalized,
      name: trimmed,
      kind: companyKind,
      included: companyKind === "operating",
      sample: false,
      position,
      createdAt: now,
    };
    this.snapshot = {
      ...this.snapshot,
      companies: [...this.snapshot.companies, created],
      audit: [entry({
        workspaceId: created.workspaceId,
        dealId: created.dealId,
        actorId,
        actorName,
        page: "cover",
        fieldLabel: `${normalized} · ${trimmed}`,
        action: "created",
        oldValue: "",
        newValue: companyKind === "operating" ? "Operating" : "Real estate",
        detail: `Created ${trimmed} as ${companyKind === "operating" ? "an operating company" : "a real-estate company"}.`,
        createdAt: now,
      }, this.nextSeq()), ...this.snapshot.audit],
    };
    return this.load();
  }

  private nextSeq(): number {
    return this.snapshot.audit.reduce((max, row) => Math.max(max, row.seq), 0) + 1;
  }
}

function entry(draft: Omit<WorkbookPagesSnapshot["audit"][number], "id" | "seq">, seq: number): WorkbookPagesSnapshot["audit"][number] {
  return { ...draft, id: randomUUID(), seq };
}
