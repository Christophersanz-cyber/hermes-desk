/**
 * Draw scanned PDF pages the way a viewer shows them, including JBIG2
 * copier layers and page rotation. Page pictures stay on this computer.
 */
import { createCanvas } from "@napi-rs/canvas";
import { pdfImageDecoderFolder, pdfWasmFolder, pdfWorkerSrc } from "./paths";

export type ScanPage = { page: number; png: Uint8Array };

/** About 220 dpi on a letter page: enough for Tesseract, light on memory. */
const TARGET_LONG_SIDE = 2400;

type PdfPage = {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: Record<string, unknown>) => { promise: Promise<void> };
  cleanup?: () => void;
};
type PdfDoc = {
  numPages: number;
  getPage: (n: number) => Promise<PdfPage>;
  destroy?: () => Promise<void>;
};
type PdfjsModule = {
  getDocument: (src: Record<string, unknown>) => { promise: Promise<PdfDoc> };
  GlobalWorkerOptions: { workerSrc: string };
};

let pdfjsModule: Promise<PdfjsModule> | null = null;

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

export async function renderScanPages(
  bytes: Uint8Array,
  options: { maxPages: number; deadline: number; pages?: number[] },
): Promise<{ pages: ScanPage[]; total: number; stoppedForTime: boolean }> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    wasmUrl: pdfWasmFolder(),
    imageDecoderPath: pdfImageDecoderFolder(),
    useSystemFonts: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    isEvalSupported: false,
    verbosity: 0,
  }).promise;
  try {
    const wanted = options.pages?.length
      ? options.pages.filter((page) => page >= 1 && page <= doc.numPages)
      : Array.from({ length: Math.min(doc.numPages, options.maxPages) }, (_, index) => index + 1);
    const pages: ScanPage[] = [];
    let stoppedForTime = false;
    for (const pageNumber of wanted) {
      if (Date.now() > options.deadline) {
        stoppedForTime = true;
        break;
      }
      if (pages.length >= options.maxPages) break;
      const proxy = await doc.getPage(pageNumber);
      const base = proxy.getViewport({ scale: 1 });
      const scale = TARGET_LONG_SIDE / Math.max(base.width, base.height);
      const viewport = proxy.getViewport({ scale });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext("2d");
      await proxy.render({ canvasContext: context, viewport }).promise;
      pages.push({ page: pageNumber, png: canvas.toBuffer("image/png") });
      proxy.cleanup?.();
    }
    return { pages, total: doc.numPages, stoppedForTime };
  } finally {
    await doc.destroy?.();
  }
}

function looksLikeImage(bytes: Uint8Array): boolean {
  if (bytes.length < 24) return false;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return bytes.length >= 128;
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true;
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return true;
  return false;
}

export async function renderImagePng(bytes: Uint8Array): Promise<Uint8Array> {
  if (!looksLikeImage(bytes)) throw new Error("That photo could not be opened.");
  const { loadImage, createCanvas } = await import("@napi-rs/canvas");
  const image = await loadImage(Buffer.from(bytes));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return canvas.toBuffer("image/png");
}
