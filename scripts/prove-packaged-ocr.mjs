/**
 * Prove the packaged Windows app can OCR with its unpacked native modules
 * and bundled English traineddata. Uses invented figures only.
 */
import { createRequire } from "node:module";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || "release/win-unpacked");
const unpacked = path.join(root, "resources", "app.asar.unpacked", "node_modules");
const trained = path.join(root, "resources", "ocr", "eng.traineddata");

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!existsSync(trained) || statSync(trained).size < 1_000_000) {
  fail(`Packaged Windows app is missing OCR language data at ${trained}`);
}

const needed = [
  "tesseract.js/src/worker-script/node/index.js",
  "tesseract.js-core",
  "@napi-rs/canvas",
  "pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs",
  "pdfjs-dist/wasm/openjpeg.wasm",
];
for (const item of needed) {
  if (!existsSync(path.join(unpacked, item))) fail(`Packaged Windows app is missing ${item}`);
}

function findNative(dir) {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findNative(next));
    else if (entry.name.endsWith(".node")) found.push(next);
  }
  return found;
}

if (!findNative(path.join(unpacked, "@napi-rs")).length) {
  fail("Packaged Windows app is missing the canvas native module OCR needs.");
}

const require = createRequire(path.join(unpacked, "tesseract.js", "package.json"));
const { createCanvas } = require(path.join(unpacked, "@napi-rs", "canvas"));
const { createWorker } = require(path.join(unpacked, "tesseract.js"));

const canvas = createCanvas(640, 160);
const context = canvas.getContext("2d");
context.fillStyle = "#ffffff";
context.fillRect(0, 0, 640, 160);
context.fillStyle = "#111111";
context.font = "32px sans-serif";
context.fillText("Revenue 1905000", 24, 90);
const png = canvas.toBuffer("image/png");

const worker = await createWorker("eng", 1, {
  langPath: path.join(root, "resources", "ocr"),
  cachePath: path.join(root, "resources", "ocr"),
  gzip: false,
  workerPath: path.join(unpacked, "tesseract.js", "src", "worker-script", "node", "index.js"),
  corePath: path.join(unpacked, "tesseract.js-core"),
  logger: () => {},
});
const result = await worker.recognize(png);
await worker.terminate();
const text = String(result.data.text || "");
if (!/1905000|1,?905,?000/.test(text.replace(/\s/g, ""))) {
  fail(`Packaged OCR did not read the invented figure. Got: ${JSON.stringify(text)}`);
}
console.log("packaged OCR read", JSON.stringify(text.trim()));
