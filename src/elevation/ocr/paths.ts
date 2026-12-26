import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function thisModuleFile(): string {
  try {
    return typeof __filename === "string" ? __filename : "";
  } catch {
    return "";
  }
}

function nodeRequire(): NodeRequire {
  const anchors = [
    thisModuleFile(),
    process.argv[1] || "",
    path.join(process.cwd(), "package.json"),
  ].filter(Boolean);
  for (const from of anchors) {
    try {
      return createRequire(from);
    } catch {
      /* packaged app or test runner */
    }
  }
  return createRequire(path.join(process.cwd(), "package.json"));
}

/** Inside an asar package, native and worker files live in the unpacked copy. */
export function unpackedPath(resolved: string): string {
  return resolved.includes(`${path.sep}app.asar${path.sep}`)
    ? resolved.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`)
    : resolved;
}

export function resolvePackageFile(specifier: string): string {
  return unpackedPath(nodeRequire().resolve(specifier));
}

export function pdfWorkerSrc(): string {
  return pathToFileURL(resolvePackageFile("pdfjs-dist/legacy/build/pdf.worker.mjs")).href;
}

export function pdfWasmFolder(): string {
  const worker = resolvePackageFile("pdfjs-dist/legacy/build/pdf.worker.mjs");
  return `${path.join(path.dirname(worker), "..", "..", "wasm")}${path.sep}`;
}

export function pdfImageDecoderFolder(): string {
  const worker = resolvePackageFile("pdfjs-dist/legacy/build/pdf.worker.mjs");
  return `${path.join(path.dirname(worker), "..", "image_decoders")}${path.sep}`;
}

function firstExisting(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

/** Bundled English traineddata so the packaged Windows app can OCR offline. */
export function ocrLangDir(): string {
  const resources = typeof process.resourcesPath === "string" ? process.resourcesPath : "";
  const found = firstExisting([
    resources ? path.join(resources, "ocr") : "",
    path.join(process.cwd(), "resources", "ocr"),
    path.join(__dirname, "..", "..", "..", "resources", "ocr"),
    path.join(__dirname, "..", "..", "resources", "ocr"),
  ]);
  if (!found) throw new Error("Elevate OS could not find the OCR language data.");
  return found;
}

export function tesseractWorkerPath(): string {
  return resolvePackageFile("tesseract.js/src/worker-script/node/index.js");
}

export function tesseractCorePath(): string {
  return path.dirname(resolvePackageFile("tesseract.js-core/package.json"));
}
