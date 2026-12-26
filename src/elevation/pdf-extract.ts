import { parsePdfFinancialText, type ImportStagingPreview } from "./workbook-parse";
import { documentReadNote, readImageDocument, readPdfDocument, type DocumentRead } from "./ocr/read-document";
import { pnlTieOut, readReturnGroups } from "./ocr/returns";

function previewFromRead(name: string, read: DocumentRead): ImportStagingPreview {
  const parsed = parsePdfFinancialText(read.text, name, { ocr: read.ocr });
  const groups = readReturnGroups(read.pages.map((page) => ({ page: page.page, text: page.text })), read.ocr);
  const held = [
    ...groups.flatMap((group) => group.tie.held.map((row) => ({
      label: `${group.extract.formLabel}${group.extract.taxYear ? ` ${group.extract.taxYear}` : ""} line ${row.line}: ${row.label}`,
      amount: row.amount,
      reason: row.reason,
      confidence: row.confidence,
    }))),
    ...pnlTieOut(parsed.rows).map((row) => ({
      label: row.label,
      amount: row.amount,
      reason: row.reason,
      confidence: row.confidence,
    })),
  ];
  if (read.uncertain || read.handwritten) {
    for (const row of parsed.rows) {
      held.push({
        label: row.label,
        amount: row.values[0] ?? 0,
        reason: read.handwritten
          ? "Handwritten or uncertain OCR. Confirm this figure against the scan before relying on it."
          : "OCR confidence is low. Confirm this figure against the scan before relying on it.",
        confidence: "low",
      });
    }
  }
  const pdfStatus = read.text.trim().length >= 40
    ? (read.ocr ? "ocr" : (parsed.pdfStatus === "needs_ocr" && parsed.rows.length === 0 ? "text" : parsed.pdfStatus ?? "text"))
    : "needs_ocr";
  const returnsNote = groups.length > 1
    ? `${groups.length} tax returns were found in this file (${groups.map((group) => group.extract.taxYear ?? "year unknown").join(", ")}).`
    : "";
  return {
    ...parsed,
    sourceKind: read.sourceKind === "image" ? "pdf" : "pdf",
    pdfStatus: pdfStatus === "needs_ocr" && parsed.rows.length ? parsed.pdfStatus : pdfStatus,
    ocrConfidence: read.confidence,
    ocrPages: read.ocrPages,
    handwritten: read.handwritten,
    heldFigures: held,
    reviewNote: [documentReadNote(read), returnsNote, held.length ? `${held.length} figure(s) held for review.` : ""].filter(Boolean).join(" "),
    rawText: read.text.slice(0, 20_000),
    pdfTextSample: read.text.slice(0, 600),
  };
}

export async function extractPdfFinancialPreview(name: string, bytes: Buffer): Promise<ImportStagingPreview> {
  try {
    const read = await readPdfDocument(bytes, { fileName: name });
    return previewFromRead(name, read);
  } catch {
    return { sourceName: name, sourceKind: "pdf", periodLabels: [], rows: [], pdfStatus: "needs_ocr" };
  }
}

export async function extractImageFinancialPreview(name: string, bytes: Buffer): Promise<ImportStagingPreview> {
  try {
    const read = await readImageDocument(bytes, { fileName: name });
    return previewFromRead(name, read);
  } catch {
    return { sourceName: name, sourceKind: "pdf", periodLabels: [], rows: [], pdfStatus: "needs_ocr" };
  }
}
