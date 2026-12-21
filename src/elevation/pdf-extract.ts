import { parsePdfFinancialText, type ImportStagingPreview } from "./workbook-parse";

type PdfTextItem = { str?: string; hasEOL?: boolean; transform?: number[] };
type PdfDocProxy = { numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: PdfTextItem[] }> }>; destroy?: () => Promise<void> };
type PdfjsModule = {
  getDocument: (src: Record<string, unknown>) => { promise: Promise<PdfDocProxy> };
  GlobalWorkerOptions: { workerSrc: string };
};

let pdfjsModule: Promise<PdfjsModule> | null = null;

function pdfWorkerSrc(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createRequire } = require("node:module") as typeof import("node:module");
  const pdfRequire = createRequire(__filename);
  const resolved = pdfRequire.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
  return `file://${resolved.replace(/\\/g, "/")}`;
}

async function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsModule) {
    pdfjsModule = import("pdfjs-dist/legacy/build/pdf.mjs").then((mod) => {
      const pdfjs = mod as unknown as PdfjsModule;
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerSrc();
      return pdfjs;
    });
  }
  return pdfjsModule;
}

function itemsToText(items: PdfTextItem[]): string {
  let out = "";
  let lastY: number | null = null;
  for (const item of items) {
    const str = typeof item.str === "string" ? item.str : "";
    if (!str) continue;
    const y = item.transform && item.transform.length > 5 ? item.transform[5] : null;
    if (lastY != null && y != null && Math.abs(y - lastY) > 2 && out && !out.endsWith("\n")) out += "\n";
    else if (out && !out.endsWith("\n") && !out.endsWith(" ") && !str.startsWith(" ")) out += " ";
    out += str;
    if (item.hasEOL && !out.endsWith("\n")) out += "\n";
    if (y != null) lastY = y;
  }
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function extractPdfFinancialPreview(name: string, bytes: Buffer): Promise<ImportStagingPreview> {
  try {
    const pdfjs = await loadPdfjs();
    const doc = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0,
    }).promise;
    const chunks: string[] = [];
    try {
      for (let i = 1; i <= doc.numPages; i += 1) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        chunks.push(itemsToText(content.items));
      }
    } finally {
      await doc.destroy?.();
    }
    return parsePdfFinancialText(chunks.join("\n\n"), name);
  } catch {
    return { sourceName: name, sourceKind: "pdf", periodLabels: [], rows: [], pdfStatus: "needs_ocr" };
  }
}