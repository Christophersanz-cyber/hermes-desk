import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Footer, Header } from "docx";
import type { CimSection } from "./cim";
import { cimDocumentTitle } from "./cim";
import type { FinancialWorkbook } from "./workbook";
import { workbookExportRows } from "./export-helpers";
import { engagementDealFolder } from "./paths";
import { rejectJDrive } from "./paths";

const NAVY = "0B1F3A";

export type ExportResult = {
  folder: string;
  filePath: string;
};

export function exportsFolder(baseFolder: string, engagementLabel: string): string {
  return path.win32.join(engagementDealFolder(baseFolder, engagementLabel), "Exports");
}

export async function writeWorkbookCsv(workbook: FinancialWorkbook, targetPath: string): Promise<void> {
  rejectJDrive(targetPath);
  const { incomeRows } = workbookExportRows(workbook);
  const lines = incomeRows.map((row) => row.map(escapeCsv).join(","));
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, `${lines.join("\n")}\n`, "utf8");
}

export async function writeWorkbookXlsx(workbook: FinancialWorkbook, targetPath: string): Promise<void> {
  rejectJDrive(targetPath);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const XLSX = require("xlsx") as typeof import("xlsx");
  const { incomeRows } = workbookExportRows(workbook);
  const sheet = XLSX.utils.aoa_to_sheet(incomeRows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Financial Spread");
  await mkdir(path.dirname(targetPath), { recursive: true });
  XLSX.writeFile(book, targetPath);
}

function escapeCsv(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function markdownToParagraphs(text: string): Paragraph[] {
  return text.split(/\n{2,}/).map((block) => {
    const trimmed = block.trim();
    if (!trimmed) return new Paragraph("");
    if (trimmed.startsWith("### ")) {
      return new Paragraph({ text: trimmed.replace(/^###\s+/, ""), heading: HeadingLevel.HEADING_2 });
    }
    if (trimmed.startsWith("#### ")) {
      return new Paragraph({ text: trimmed.replace(/^####\s+/, ""), heading: HeadingLevel.HEADING_3 });
    }
    return new Paragraph({ children: [new TextRun(trimmed)] });
  });
}

export async function writeCimDocx(sections: CimSection[], engagementName: string, targetPath: string): Promise<void> {
  rejectJDrive(targetPath);
  const ordered = [...sections].sort((a, b) => a.sortOrder - b.sortOrder);
  const children: Paragraph[] = [
    new Paragraph({
      children: [new TextRun({ text: cimDocumentTitle(engagementName), bold: true, size: 32, color: NAVY })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
    }),
  ];
  for (const section of ordered) {
    children.push(new Paragraph({ text: section.title, heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 120 } }));
    children.push(...markdownToParagraphs(section.bodyMarkdown || "_Draft section._"));
  }
  const doc = new Document({
    sections: [{
      headers: {
        default: new Header({
          children: [new Paragraph({
            children: [new TextRun({ text: "Elevation HFC · Confidential", color: NAVY, size: 18 })],
            alignment: AlignmentType.RIGHT,
          })],
        }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: "Elevation HFC · Page", color: NAVY, size: 18 })],
          })],
        }),
      },
      children,
    }],
  });
  const buffer = await Packer.toBuffer(doc);
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer);
}

export function buildCimPrintHtml(sections: CimSection[], engagementName: string): string {
  const ordered = [...sections].sort((a, b) => a.sortOrder - b.sortOrder);
  const body = ordered.map((section) => `
    <section class="cim-section">
      <h2>${escapeHtml(section.title)}</h2>
      <div class="cim-body">${simpleMarkdownToHtml(section.bodyMarkdown || "<p><em>Draft section.</em></p>")}</div>
    </section>`).join("");
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<style>
  @page { margin: 18mm 16mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; font-size: 11pt; line-height: 1.45; }
  header { border-bottom: 3px solid #0B1F3A; padding-bottom: 8px; margin-bottom: 18px; }
  header h1 { color: #0B1F3A; font-size: 20pt; margin: 0; }
  header p { color: #475569; margin: 4px 0 0; font-size: 10pt; }
  h2 { color: #0B1F3A; font-size: 14pt; margin-top: 20px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-variant-numeric: tabular-nums; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; }
  th { background: #0B1F3A; color: #fff; text-align: left; }
  td.num { text-align: right; }
</style>
</head><body>
<header><h1>${escapeHtml(cimDocumentTitle(engagementName))}</h1><p>Elevation HFC · Confidential Information Memorandum</p></header>
${body}
</body></html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function simpleMarkdownToHtml(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inTable = false;
  for (const line of lines) {
    if (line.trim().startsWith("|")) {
      if (!inTable) { out.push("<table>"); inTable = true; }
      const cells = line.split("|").map((c) => c.trim()).filter((_, i, arr) => i > 0 && i < arr.length);
      if (cells.every((c) => /^-+$/.test(c.replace(/:/g, "")))) continue;
      const tag = out[out.length - 1] === "<table>" ? "th" : "td";
      out.push(`<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join("")}</tr>`);
      continue;
    }
    if (inTable) { out.push("</table>"); inTable = false; }
    if (line.startsWith("### ")) out.push(`<h3>${escapeHtml(line.slice(4))}</h3>`);
    else if (line.startsWith("#### ")) out.push(`<h4>${escapeHtml(line.slice(5))}</h4>`);
    else if (line.trim()) out.push(`<p>${escapeHtml(line)}</p>`);
  }
  if (inTable) out.push("</table>");
  return out.join("\n");
}

export function defaultExportFileName(kind: "workbook-xlsx" | "workbook-csv" | "cim-docx" | "cim-pdf", engagementLabel: string): string {
  const slug = engagementLabel.replace(/[<>:"/\\|?*]/g, " ").trim().replace(/\s+/g, "_").slice(0, 60) || "Engagement";
  const stamp = new Date().toISOString().slice(0, 10);
  if (kind === "workbook-xlsx") return `${slug}_Financial_Workbook_${stamp}.xlsx`;
  if (kind === "workbook-csv") return `${slug}_Financial_Workbook_${stamp}.csv`;
  if (kind === "cim-docx") return `${slug}_CIM_${stamp}.docx`;
  return `${slug}_CIM_${stamp}.pdf`;
}