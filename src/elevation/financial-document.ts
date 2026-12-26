import type { ImportStagingPreview } from "./workbook-parse";

const NON_FINANCIAL_NAME = /\b(appraisal|inspection|purchase agreement|letter of intent|\bloi\b|nda\b|non[- ]disclosure|engagement letter|rent roll photo|floor plan)\b/i;
const FINANCIAL_HINT = /\b(income statement|profit and loss|p\s*&\s*l|balance sheet|cash flow|revenue|cogs|cost of goods|ebitda|operating expenses|trial balance|tax return)\b/i;

export type ImportedDocumentKind = "financial" | "non-financial" | "unknown";

export function classifyImportedDocument(preview: Pick<ImportStagingPreview, "sourceName" | "rawText" | "pdfTextSample" | "rows" | "periodLabels">): {
  kind: ImportedDocumentKind;
  reason: string;
} {
  const haystack = `${preview.sourceName}\n${preview.rawText ?? ""}\n${preview.pdfTextSample ?? ""}`;
  const namedNonFinancial = NON_FINANCIAL_NAME.test(preview.sourceName) || NON_FINANCIAL_NAME.test(haystack.slice(0, 1200));
  const looksFinancial = FINANCIAL_HINT.test(haystack) || preview.rows.some((row) => FINANCIAL_HINT.test(row.label));
  if (namedNonFinancial && !looksFinancial) {
    return {
      kind: "non-financial",
      reason: `${preview.sourceName} does not look like a financial statement. Halo will review it without writing workbook figures.`,
    };
  }
  if (looksFinancial) {
    return { kind: "financial", reason: "The document looks like a financial statement." };
  }
  return { kind: "unknown", reason: "Halo will decide whether this document belongs in the workbook." };
}

export function isGenericPeriodLabel(label: string): boolean {
  return /^(?:column|period|imported column)\s*\d+$/i.test(label.trim());
}
