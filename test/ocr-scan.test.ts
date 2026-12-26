import { describe, expect, it } from "vitest";
import { extractImageFinancialPreview, extractPdfFinancialPreview } from "../src/elevation/pdf-extract";
import { readImageDocument, readPdfDocument } from "../src/elevation/ocr/read-document";
import { parseBusinessReturn, splitReturnPages, tieOutReturn } from "../src/elevation/ocr/returns";
import { guessHandwriting } from "../src/elevation/ocr/handwriting";
import { extractText } from "../src/hermes/attachments";
import { digitalPdf, imageJpeg, mixedPdf, scannedPdf } from "./ocr-fixtures";

const PL = [
  "Acme HVAC Services",
  "Profit and Loss 2024",
  "Revenue 1,905,000",
  "Cost of goods sold 820,000",
  "Gross profit 1,085,000",
  "Net income 310,000",
];

describe("scanned document OCR", () => {
  it("reads a photo of a P&L with Tesseract", async () => {
    const jpeg = imageJpeg(PL);
    const read = await readImageDocument(jpeg, { fileName: "acme-pnl.jpg" });
    expect(read.ocr).toBe(true);
    expect(read.text).toMatch(/1,?905,?000|1905000/);
    const preview = await extractImageFinancialPreview("acme-pnl.jpg", jpeg);
    expect(preview.pdfStatus).toBe("ocr");
    expect(preview.rawText).toMatch(/Revenue|1,?905/);
  }, 120_000);

  it("reads a poor multi-page scan longer than 4 pages", async () => {
    const pages = [1, 2, 3, 4, 5, 6].map((page) => [
      `Scan page ${page} of 6`,
      "Northshore Sample LLC",
      `Revenue ${page === 6 ? "2,140,000" : "1,905,000"}`,
      "Net income 310,000",
    ]);
    const pdf = scannedPdf(pages, "poor");
    const read = await readPdfDocument(pdf, { fileName: "poor-scan.pdf", budgetMs: 180_000 });
    expect(read.ocr).toBe(true);
    expect(read.pages.length).toBe(6);
    expect(read.ocrPages).toEqual([1, 2, 3, 4, 5, 6]);
    expect(read.text).toMatch(/Northshore|Sample|Revenue|1,?905|2,?140/i);
    const preview = await extractPdfFinancialPreview("poor-scan.pdf", pdf);
    expect(preview.pdfStatus).not.toBe("needs_ocr");
    const attached = await extractText("poor-scan.pdf", pdf);
    expect(attached.length).toBeGreaterThan(40);
  }, 180_000);

  it("keeps digital text and OCRs only the scanned page of a mixed PDF", async () => {
    const pdf = mixedPdf(
      ["Digital cover", "Acme HVAC Services", "Year ended 2024", "Prepared from the books"],
      PL,
    );
    const read = await readPdfDocument(pdf, { fileName: "mixed.pdf" });
    expect(read.pages).toHaveLength(2);
    expect(read.pages[0]?.ocr).toBe(false);
    expect(read.pages[0]?.text).toMatch(/Digital cover|Acme HVAC/);
    expect(read.pages[1]?.ocr).toBe(true);
    expect(read.ocrPages).toEqual([2]);
    expect(read.pages[1]?.text).toMatch(/Revenue|1,?905/);
  }, 120_000);

  it("does not OCR a clean digital PDF", async () => {
    const pdf = digitalPdf(["Acme HVAC Services profit and loss", "Revenue 1905000", "Net income 310000", "Year ended December 2024"]);
    const read = await readPdfDocument(pdf, { fileName: "digital.pdf" });
    expect(read.ocr).toBe(false);
    expect(read.text).toMatch(/Acme HVAC|Revenue/);
  }, 30_000);

  it("splits two tax returns in one packet and holds a figure that does not tie out", () => {
    const pages = [
      "Form 1120-S U.S. Income Tax Return for an S Corporation 2025\n1a Gross receipts 100,000\n1c Balance 100,000\n2 Cost of goods sold 40,000\n3 Gross profit 60,000\n6 Total income 60,000\n21 Total deductions 10,000\n22 Ordinary business income 50,000",
      "Form 1120S Comparison\n1c Balance 90,000 100,000 10,000 11%",
      "Form 1120-S U.S. Income Tax Return for an S Corporation 2024\n1a Gross receipts 80,000\n1c Balance 80,000\n2 Cost of goods sold 30,000\n3 Gross profit 10,000\n6 Total income 50,000\n21 Total deductions 10,000\n22 Ordinary business income 40,000",
    ];
    const groups = splitReturnPages(pages);
    expect(groups).toHaveLength(2);
    const first = parseBusinessReturn(groups[0]!, { ocr: true });
    const second = parseBusinessReturn(groups[1]!, { ocr: true });
    expect(first.taxYear).toBe(2025);
    expect(second.taxYear).toBe(2024);
    expect(tieOutReturn(first).held).toHaveLength(0);
    expect(tieOutReturn(second).held.some((row) => row.line === "3")).toBe(true);
  });

  it("flags uncertain handwriting instead of inventing a figure", () => {
    const guess = guessHandwriting({
      fileName: "handwritten-notes.jpg",
      text: "rv 19",
      confidence: 0.31,
      ocr: true,
    });
    expect(guess.handwritten).toBe(true);
    expect(guess.uncertain).toBe(true);
    expect(guess.reason).toMatch(/handwritten|hold/i);
  });
});
