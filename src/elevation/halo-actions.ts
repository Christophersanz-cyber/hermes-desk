import { randomUUID } from "node:crypto";
import { setCellValue, type FinancialWorkbook, type StatementType } from "./workbook";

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

export function applyWorkbookCells(
  workbook: FinancialWorkbook,
  cells: Array<{ statement: string; lineKey: string; periodId: string; value: number | null; label?: string }>,
): FinancialWorkbook {
  if (!cells.length) throw new Error("No workbook cells were provided, so nothing was saved.");
  let next = workbook;
  for (const cell of cells) {
    const statement = cell.statement as StatementType;
    const lineKey = cell.lineKey.trim();
    const periodId = cell.periodId.trim();
    if (!lineKey || !periodId) throw new Error("Each workbook cell needs a line and period.");
    if (cell.value !== null && !Number.isFinite(cell.value)) throw new Error("Workbook cell values must be numbers.");
    if (statement === "addbacks") {
      const label = (cell.label || lineKey).trim();
      const existing = next.addBacks.find((item) => item.label.toLowerCase() === label.toLowerCase() || item.id === lineKey);
      if (existing) {
        next = {
          ...next,
          addBacks: next.addBacks.map((item) => item.id === existing.id
            ? { ...item, values: { ...item.values, [periodId]: cell.value } }
            : item),
        };
      } else {
        next = {
          ...next,
          addBacks: [...next.addBacks, { id: randomUUID(), label, values: { [periodId]: cell.value } }],
        };
      }
      continue;
    }
    if (statement !== "income" && statement !== "balance" && statement !== "cashflow" && statement !== "debt") {
      throw new Error("That workbook statement is not valid.");
    }
    next = setCellValue(next, statement, lineKey, periodId, cell.value);
  }
  return next;
}
