function escapePdfText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function contentForLines(lines: string[]): string {
  const parts = ["BT", "/F1 12 Tf", "72 740 Td"];
  lines.forEach((line, index) => {
    if (index > 0) parts.push("0 -18 Td");
    parts.push(`(${escapePdfText(line)}) Tj`);
  });
  parts.push("ET");
  return parts.join("\n");
}

function assemblePdf(bodies: Map<number, Buffer>, count: number): Buffer {
  const header = Buffer.from("%PDF-1.4\n");
  const chunks: Buffer[] = [header];
  const offsets: number[] = [];
  let cursor = header.length;
  for (let num = 1; num <= count; num += 1) {
    offsets[num] = cursor;
    const body = bodies.get(num);
    if (!body) throw new Error(`Missing PDF object ${num}`);
    const piece = Buffer.concat([Buffer.from(`${num} 0 obj\n`), body, Buffer.from("\nendobj\n")]);
    chunks.push(piece);
    cursor += piece.length;
  }
  let xref = `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let num = 1; num <= count; num += 1) {
    xref += `${String(offsets[num]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`;
  chunks.push(Buffer.from(xref));
  return Buffer.concat(chunks);
}

/** Build a small, valid text PDF for workbook CIM export and invented demo source pages. */
export function buildTextPdf(pages: string[][]): Buffer {
  const pageLines = pages.length > 0 ? pages : [["Workbook summary"]];
  const fontId = 3 + pageLines.length * 2;
  const bodies = new Map<number, Buffer>();
  const kids = pageLines.map((_, index) => `${3 + index * 2} 0 R`).join(" ");
  bodies.set(1, Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"));
  bodies.set(2, Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pageLines.length} >>`));
  pageLines.forEach((lines, index) => {
    const pageId = 3 + index * 2;
    const contentId = pageId + 1;
    const stream = contentForLines(lines);
    bodies.set(pageId, Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`));
    bodies.set(contentId, Buffer.from(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`));
  });
  bodies.set(fontId, Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"));
  return assemblePdf(bodies, fontId);
}
