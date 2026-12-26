import { ocrLangDir, tesseractCorePath, tesseractWorkerPath } from "./paths";
import { preprocessForOcr } from "./preprocess";

export type ImageOcr = (png: Uint8Array) => Promise<{ text: string; confidence: number }>;

type TessWorker = {
  recognize: (image: Buffer) => Promise<{ data: { text?: string; confidence?: number } }>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<TessWorker> | null = null;

async function tesseractWorker(): Promise<TessWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      const langPath = ocrLangDir();
      return createWorker("eng", 1, {
        langPath,
        cachePath: langPath,
        gzip: false,
        workerPath: tesseractWorkerPath(),
        corePath: tesseractCorePath(),
        logger: () => {},
      }) as Promise<TessWorker>;
    })();
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

export const tesseractOcr: ImageOcr = async (png) => {
  const worker = await tesseractWorker();
  const prepared = await preprocessForOcr(png);
  const result = await worker.recognize(prepared);
  return {
    text: String(result.data.text ?? ""),
    confidence: Math.max(0, Math.min(1, Number(result.data.confidence || 0) / 100)),
  };
};

export async function releaseOcrWorker(): Promise<void> {
  if (!workerPromise) return;
  const pending = workerPromise;
  workerPromise = null;
  try {
    await (await pending).terminate();
  } catch {
    /* already gone */
  }
}
