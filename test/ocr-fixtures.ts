import { deflateSync } from "node:zlib";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import path from "node:path";

const fontPath = path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts", "LiberationSans-Regular.ttf");
try {
  GlobalFonts.registerFromPath(fontPath, "Liberation Sans");
} catch {
  /* Tests still draw with the default sans font. */
}

export type ScanStyle = "clean" | "poor" | "hand";

function paintPage(lines: string[], style: ScanStyle): Buffer {
  const canvas = createCanvas(style === "poor" ? 900 : 1200, style === "poor" ? 1200 : 1600);
  const context = canvas.getContext("2d");
  context.fillStyle = style === "poor" ? "#cfc6b4" : "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = style === "poor" ? "#2c2c2c" : "#111111";
  context.font = style === "hand" ? "36px Liberation Sans" : style === "poor" ? "30px Liberation Sans" : "36px Liberation Sans";
  lines.forEach((line, index) => {
    const wobble = style === "hand" ? ((index % 3) - 1) * 6 : 0;
    context.fillText(line, 48 + wobble, 80 + index * (style === "poor" ? 46 : 56));
  });
  if (style === "poor") {
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      const noise = ((i * 17) % 29) - 14;
      image.data[i] = Math.max(0, Math.min(255, image.data[i]! + noise));
      image.data[i + 1] = Math.max(0, Math.min(255, image.data[i + 1]! + noise));
      image.data[i + 2] = Math.max(0, Math.min(255, image.data[i + 2]! + noise));
    }
    context.putImageData(image, 0, 0);
  }
  return canvas.toBuffer("image/jpeg", style === "poor" ? 0.38 : 0.72);
}

function jpegSize(jpeg: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset < jpeg.length) {
    if (jpeg[offset] !== 0xff) break;
    const marker = jpeg[offset + 1];
    const size = jpeg.readUInt16BE(offset + 2);
    if (marker && marker >= 0xc0 && marker <= 0xc3) {
      return { height: jpeg.readUInt16BE(offset + 5), width: jpeg.readUInt16BE(offset + 7) };
    }
    offset += 2 + size;
  }
  return { width: 1200, height: 1600 };
}

function pdfFromObjects(objects: string[]): Buffer {
  const parts = ["%PDF-1.4\n"];
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(parts.join(""), "latin1"));
    parts.push(object);
  }
  const xrefAt = Buffer.byteLength(parts.join(""), "latin1");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  parts.push(xref);
  parts.push(`trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  return Buffer.from(parts.join(""), "latin1");
}

function streamObject(id: number, dict: string, data: Buffer): string {
  return `${id} 0 obj << ${dict} /Length ${data.length} >>\nstream\n${data.toString("latin1")}\nendstream\nendobj\n`;
}

export function imageJpeg(lines: string[], style: ScanStyle = "clean"): Buffer {
  return paintPage(lines, style);
}

export function scannedPdf(pages: string[][], style: ScanStyle = "clean"): Buffer {
  const images = pages.map((lines) => paintPage(lines, style));
  const objects: string[] = [];
  const kids: string[] = [];
  let nextId = 3;
  const pageIds: number[] = [];
  const built: Array<{ pageId: number; contentId: number; imageId: number; jpeg: Buffer; width: number; height: number }> = [];
  for (const jpeg of images) {
    const pageId = nextId++;
    const contentId = nextId++;
    const imageId = nextId++;
    const size = jpegSize(jpeg);
    pageIds.push(pageId);
    kids.push(`${pageId} 0 R`);
    built.push({ pageId, contentId, imageId, jpeg, ...size });
  }
  objects.push("1 0 obj << /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(`2 0 obj << /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>\nendobj\n`);
  for (const page of built) {
    objects.push(`${page.pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Contents ${page.contentId} 0 R /Resources << /XObject << /Im0 ${page.imageId} 0 R >> >> >>\nendobj\n`);
    const content = Buffer.from(`q ${page.width} 0 0 ${page.height} 0 0 cm /Im0 Do Q\n`, "latin1");
    objects.push(streamObject(page.contentId, "", content));
    objects.push(streamObject(page.imageId, `/Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, page.jpeg));
  }
  return pdfFromObjects(objects);
}

export function digitalPdf(lines: string[]): Buffer {
  const content = [
    "BT /F1 18 Tf 48 740 Td",
    ...lines.map((line, index) => `${index ? "0 -28 Td " : ""}(${line.replace(/[()\\]/g, "")}) Tj`),
    "ET",
  ].join("\n");
  const stream = Buffer.from(content, "latin1");
  return pdfFromObjects([
    "1 0 obj << /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    streamObject(4, "", stream),
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ]);
}

export function mixedPdf(digitalLines: string[], scannedLines: string[]): Buffer {
  const jpeg = paintPage(scannedLines, "clean");
  const size = jpegSize(jpeg);
  const digital = Buffer.from([
    "BT /F1 18 Tf 48 740 Td",
    ...digitalLines.map((line, index) => `${index ? "0 -28 Td " : ""}(${line.replace(/[()\\]/g, "")}) Tj`),
    "ET",
  ].join("\n"), "latin1");
  const scan = Buffer.from(`q ${size.width} 0 0 ${size.height} 0 0 cm /Im0 Do Q\n`, "latin1");
  return pdfFromObjects([
    "1 0 obj << /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>\nendobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    streamObject(4, "", digital),
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    `6 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.width} ${size.height}] /Contents 7 0 R /Resources << /XObject << /Im0 8 0 R >> >> >>\nendobj\n`,
    streamObject(7, "", scan),
    streamObject(8, `/Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpeg),
  ]);
}

export function deflatedDigitalPdf(text: string): Buffer {
  const raw = Buffer.from(`BT /F1 18 Tf 48 740 Td (${text.replace(/[()\\]/g, "")}) Tj ET\n`, "latin1");
  const stream = deflateSync(raw);
  return pdfFromObjects([
    "1 0 obj << /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    streamObject(4, "/Filter /FlateDecode", stream),
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ]);
}
