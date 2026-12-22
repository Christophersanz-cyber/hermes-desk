import { randomUUID } from "node:crypto";
import type { FinancialWorkbook } from "./workbook";

export function applyDealNote(note: string): string {
  const clean = note.trim().slice(0, 2000);
  if (!clean) throw new Error("Deal note was empty, so nothing was saved.");
  return clean;
}

export function applyWorkbookNote(workbook: FinancialWorkbook, note: string): FinancialWorkbook {
  return { ...workbook, advisorNote: note.trim().slice(0, 2000), updatedAt: new Date().toISOString() };
}

export function applyWorkbookAdjustment(
  workbook: FinancialWorkbook,
  label: string,
  amount: number,
  periodId?: string,
): FinancialWorkbook {
  const cleanLabel = label.trim().slice(0, 120);
  if (!cleanLabel || !Number.isFinite(amount)) {
    throw new Error("Workbook adjustment needs a label and amount, so nothing was saved.");
  }
  const period = periodId || workbook.periods[workbook.periods.length - 1]?.id || "";
  return {
    ...workbook,
    addBacks: [...workbook.addBacks, { id: randomUUID(), label: cleanLabel, values: { [period]: amount } }],
    updatedAt: new Date().toISOString(),
  };
}
