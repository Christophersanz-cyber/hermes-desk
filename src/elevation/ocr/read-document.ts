/**
 * Per-page reading of a PDF or image. Digital pages keep their text layer.
 * Scanned pages are drawn (including JBIG2 copier layers) and read with
 * free in-app Tesseract. Page images stay on this computer unless Halo's
 * subscription brain is asked to re-read an uncertain handwritten page.
 */
import { guessHandwriting } from "./handwriting";
import { meaningfulChars, pageNeedsScan } from "./quality";
import { renderImagePng, renderScanPages, type ScanPage } from "./scan-pages";
import { tesseractOcr, type ImageOcr } from "./tesseract";

export type PageRead = {
  page: number;
  text: string;
  ocr: boolean;
  confidence: number | null;
  handwritten: boolean;
  uncertain: boolean;
};

export type DocumentRead = {
  text: string;
  pages: PageRead[];
  ocr: boolean;
  ocrPages: number[];
  confidence: number | null;
  handwritten: boolean;
  uncertain: boolean;
  engine: string;
  note: string;
  sourceKind: "pdf" | "image";
};

export type ReadOptions = {
  maxPages?: number;
  budgetMs?: number;
  ocr?: ImageOcr;
  render?: typeof renderScanPages;
  fileName?: string;
};

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|heic|heif)$/i;

type PdfTextItem = { str?: string; hasEOL?: boolean; transform?: number[] };
type PdfDocProxy = {
  numPages: number;
  getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: PdfTextItem[] }> }>;
  destroy?: () => Promise<void>;
};
type PdfjsModule = {
  getDocument: (src: Record<string, unknown>) => { promise: Promise<PdfDocProxy> };
  GlobalWorkerOptions: { workerSrc: string };
};

function itemsToText(items: PdfTextItem[]): string {
  const placed = items.flatMap((item) => {
    const str = typeof item.str === "string" ? item.str : "";
    if (!str.trim()) return [];
    return [{ str, x: item.transform?.[4] ?? 0, y: item.transform?.[5] ?? 0 }];
  });
  placed.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: string[] = [];
  let bucket: string[] = [];
  let y: number | null = null;
  for (const item of placed) {
    if (y != null && Math.abs(item.y - y) > 2) {
      const line = bucket.join(" ").replace(/\s+/g, " ").trim();
      if (line) lines.push(line);
      bucket = [];
    }
    if (bucket.length === 0) y = item.y;
    bucket.push(item.str);
  }
  if (bucket.length) {
    const line = bucket.join(" ").replace(/\s+/g, " ").trim();
    if (line) lines.push(line);
  }
  return lines.join("\n");
}

async function pdfTextPages(bytes: Uint8Array): Promise<string[]> {
  const { pdfWorkerSrc } = await import("./paths");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs") as unknown as PdfjsModule;
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerSrc();
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
  const pages: string[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(itemsToText(content.items));
    }
  } finally {
    await doc.destroy?.();
  }
  return pages;
}

function finish(pages: PageRead[], sourceKind: DocumentRead["sourceKind"], engine: string, note: string): DocumentRead {
  const ocrPages = pages.filter((page) => page.ocr).map((page) => page.page);
  const ocr = ocrPages.length > 0;
  const confidences = pages.filter((page) => page.ocr && page.confidence != null).map((page) => page.confidence as number);
  const confidence = confidences.length
    ? Math.round((confidences.reduce((sum, value) => sum + value, 0) / confidences.length) * 100) / 100
    : null;
  const handwritten = pages.some((page) => page.handwritten);
  const uncertain = pages.some((page) => page.uncertain);
  const text = pages.map((page) => page.text).join("\n\n");
  return { text, pages, ocr, ocrPages, confidence, handwritten, uncertain, engine, note, sourceKind };
}

export async function readImageDocument(bytes: Uint8Array, options: ReadOptions = {}): Promise<DocumentRead> {
  const ocr = options.ocr ?? tesseractOcr;
  let png: Uint8Array;
  try {
    png = await renderImagePng(bytes);
  } catch {
    return finish(
      [{ page: 1, text: "", ocr: true, confidence: 0, handwritten: false, uncertain: true }],
      "image",
      "tesseract.js (free, in-app)",
      "The photo could not be opened. Figures stay on hold instead of being invented.",
    );
  }
  const read = await ocr(png);
  const guess = guessHandwriting({ fileName: options.fileName, text: read.text, confidence: read.confidence, ocr: true });
  const page: PageRead = {
    page: 1,
    text: read.text.trim(),
    ocr: true,
    confidence: read.confidence,
    handwritten: guess.handwritten,
    uncertain: guess.uncertain,
  };
  const note = guess.reason
    || `Read with free OCR at about ${Math.round(read.confidence * 100)}% confidence. Every figure from this file needs review.`;
  return finish([page], "image", "tesseract.js (free, in-app)", note);
}

export async function readPdfDocument(bytes: Uint8Array, options: ReadOptions = {}): Promise<DocumentRead> {
  const maxPages = options.maxPages ?? 40;
  const deadline = Date.now() + (options.budgetMs ?? 180_000);
  const ocr = options.ocr ?? tesseractOcr;
  let layer: string[];
  try {
    layer = await pdfTextPages(bytes);
  } catch {
    layer = [];
  }
  const scanIndexes = layer
    .map((text, index) => (pageNeedsScan(text) ? index + 1 : 0))
    .filter(Boolean);
  if (!layer.length || scanIndexes.length === layer.length) {
    // Whole file looks scanned, or the text layer could not be opened.
    return ocrPdfPages(bytes, {
      ...options,
      maxPages,
      deadline,
      ocr,
      pageNumbers: undefined,
      fallbackText: layer,
    });
  }
  if (!scanIndexes.length) {
    const pages = layer.map((text, index) => ({
      page: index + 1,
      text,
      ocr: false,
      confidence: 1,
      handwritten: false,
      uncertain: false,
    }));
    return finish(pages, "pdf", "text layer", "");
  }
  const scanned = await ocrPdfPages(bytes, {
    ...options,
    maxPages,
    deadline,
    ocr,
    pageNumbers: scanIndexes,
    fallbackText: layer,
  });
  const byPage = new Map(scanned.pages.map((page) => [page.page, page]));
  const pages: PageRead[] = layer.map((text, index) => {
    const page = index + 1;
    return byPage.get(page) ?? {
      page,
      text,
      ocr: false,
      confidence: 1,
      handwritten: false,
      uncertain: false,
    };
  });
  return finish(pages, "pdf", scanned.engine, scanned.note || "Some pages were digital and some were scanned. Scanned pages were read with free OCR.");
}

async function ocrPdfPages(
  bytes: Uint8Array,
  options: ReadOptions & { deadline: number; ocr: ImageOcr; pageNumbers?: number[]; fallbackText: string[] },
): Promise<DocumentRead> {
  const maxPages = options.maxPages ?? 40;
  const render = options.render ?? renderScanPages;
  const results: PageRead[] = [];
  let engine = "tesseract.js (free, in-app)";
  let note = "";
  try {
    const drawn = await render(bytes, { maxPages, deadline: options.deadline, pages: options.pageNumbers });
    for (const drawnPage of drawn.pages) {
      if (Date.now() > options.deadline) {
        note = `OCR stopped after ${results.length} page(s) to stay within the time limit.`;
        break;
      }
      results.push(await ocrDrawnPage(drawnPage, options));
    }
    if (!note && drawn.stoppedForTime) note = `OCR stopped after ${results.length} page(s) to stay within the time limit.`;
    if (!note && drawn.total > maxPages && !options.pageNumbers) note = `OCR read the first ${maxPages} of ${drawn.total} pages.`;
  } catch (error) {
    engine = `OCR unavailable: ${(error instanceof Error ? error.message : String(error)).slice(0, 120)}`;
  }
  if (!results.length) {
    const leftover = options.fallbackText.join("\n").trim();
    return finish(
      leftover
        ? [{ page: 1, text: leftover, ocr: false, confidence: null, handwritten: false, uncertain: true }]
        : [],
      "pdf",
      engine,
      note || "Scanned PDF with no readable text layer, and OCR could not read the page images. Enter the figures by hand or upload a clearer scan.",
    );
  }
  const confidence = results.reduce((sum, row) => sum + (row.confidence ?? 0), 0) / results.length;
  return finish(
    results,
    "pdf",
    engine,
    note || `Read with free OCR at about ${Math.round(confidence * 100)}% confidence. Every figure from this file needs review.`,
  );
}

async function ocrDrawnPage(drawn: ScanPage, options: ReadOptions & { ocr: ImageOcr }): Promise<PageRead> {
  const read = await options.ocr(drawn.png);
  const guess = guessHandwriting({
    fileName: options.fileName,
    text: read.text,
    confidence: read.confidence,
    ocr: true,
  });
  return {
    page: drawn.page,
    text: read.text.trim(),
    ocr: true,
    confidence: read.confidence,
    handwritten: guess.handwritten,
    uncertain: guess.uncertain,
  };
}

export async function readUploadDocument(name: string, bytes: Buffer, options: ReadOptions = {}): Promise<DocumentRead> {
  if (IMAGE_EXT.test(name)) return readImageDocument(bytes, { ...options, fileName: name });
  if (/\.pdf$/i.test(name)) return readPdfDocument(bytes, { ...options, fileName: name });
  const text = bytes.toString("utf8");
  return finish(
    [{ page: 1, text, ocr: false, confidence: 1, handwritten: false, uncertain: meaningfulChars(text) < 40 }],
    "pdf",
    "text",
    "",
  );
}

export function documentReadNote(read: DocumentRead): string {
  const bits = [read.note];
  if (read.handwritten) bits.push("Handwritten pages are flagged. Uncertain figures are held instead of invented.");
  if (read.ocrPages.length) bits.push(`OCR pages: ${read.ocrPages.join(", ")}.`);
  if (read.confidence != null) bits.push(`OCR confidence ${Math.round(read.confidence * 100)}%.`);
  return bits.filter(Boolean).join(" ");
}

export function joinedDocumentText(read: DocumentRead): string {
  if (!read.pages.length) return read.text;
  return read.pages.map((page, index) => `-- ${index + 1} of ${read.pages.length} --\n${page.text}`.trim()).join("\n\n");
}

export { hasTextLayer } from "./quality";
