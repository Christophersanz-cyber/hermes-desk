import path from "node:path";
import { extractText, isReadableExtract } from "../hermes/attachments";
import type {
  ElevationBusinessIdentity,
  ElevationDocumentClass,
  ElevationEngagementType,
  ElevationExtractedContact,
  ElevationExtractedOwner,
  ElevationMissingItem,
  ElevationScannedDocument,
} from "../shared/deal-builder";
import { extractImageFinancialPreview, extractPdfFinancialPreview } from "./pdf-extract";
import { readFinancialFileBytes } from "./spreadsheet-read";
import { parsePdfFinancialText, type ImportStagingPreview } from "./workbook-parse";

export const DOCUMENT_CLASS_LABEL: Record<ElevationDocumentClass, string> = {
  tax_return_1120s: "Business Tax Return 1120-S",
  tax_return_1065: "Business Tax Return 1065",
  tax_return_1120: "Business Tax Return 1120",
  schedule_k1: "Schedule K-1",
  profit_and_loss: "P&L / Income Statement",
  balance_sheet: "Balance Sheet",
  bank_statement: "Bank Statement",
  lease: "Lease",
  corporate_docs: "Corporate Docs",
  loan_application: "Loan Application",
  buyer_profile: "Buyer Profile",
  cim_teaser: "CIM / Teaser",
  other: "Other",
};

const FOLDER_FOR_CLASS: Record<ElevationDocumentClass, string> = {
  tax_return_1120s: "Tax Returns",
  tax_return_1065: "Tax Returns",
  tax_return_1120: "Tax Returns",
  schedule_k1: "Tax Returns",
  profit_and_loss: "Financials",
  balance_sheet: "Financials",
  bank_statement: "Financials",
  lease: "Legal & Corporate",
  corporate_docs: "Legal & Corporate",
  loan_application: "Financials",
  buyer_profile: "Operations",
  cim_teaser: "Operations",
  other: "Operations",
};

const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/g;
const EIN_PATTERN = /\b\d{2}-\d{7}\b/g;
const NINE_DIGIT_ID = /\b(?:ssn|tin|ein|itin|social security)[:\s#-]*\d{9}\b/gi;

export function redactTaxIds(text: string): string {
  return text
    .replace(SSN_PATTERN, "***-**-****")
    .replace(EIN_PATTERN, "**-*******")
    .replace(NINE_DIGIT_ID, (match) => match.replace(/\d{9}/, "*********"));
}

export function containsPlainTaxId(text: string): boolean {
  return /\b\d{3}-\d{2}-\d{4}\b/.test(text) || /\b\d{2}-\d{7}\b/.test(text);
}

function extensionOf(name: string): string {
  return path.extname(name).replace(".", "").toLowerCase();
}

function clip(text: string, max = 600): string {
  return redactTaxIds(text.replace(/\s+/g, " ").trim()).slice(0, max);
}

export function classifyDocument(name: string, text: string): ElevationDocumentClass {
  const haystack = `${name}\n${text}`.toLowerCase();
  if (/schedule\s*k-?1|form\s*1065.*k-?1|form\s*1120-?s.*k-?1|partner'?s share|shareholder'?s share/.test(haystack)) {
    return "schedule_k1";
  }
  if (/\b1120-?s\b|s corporation income tax/.test(haystack)) return "tax_return_1120s";
  if (/\bform\s*1065\b|u\.?s\.?\s*return of partnership/.test(haystack)) return "tax_return_1065";
  if (/\bform\s*1120\b|u\.?s\.?\s*corporation income tax/.test(haystack)) return "tax_return_1120";
  if (/profit\s*(and|&)\s*loss|income statement|\bp\s*&\s*l\b|p and l/.test(haystack)) return "profit_and_loss";
  if (/balance sheet|statement of financial position/.test(haystack)) return "balance_sheet";
  if (/bank statement|account statement|beginning balance|ending balance/.test(haystack)) return "bank_statement";
  if (/\blease\b|landlord|tenant|premises/.test(haystack) && /lease|rent/.test(haystack)) return "lease";
  if (/articles of (incorporation|organization)|operating agreement|bylaws|certificate of formation|ein letter/.test(haystack)) {
    return "corporate_docs";
  }
  if (/loan application|sba\s*7\(?a\)?|use of proceeds|borrower/.test(haystack) && /loan|financ/.test(haystack)) {
    return "loan_application";
  }
  if (/buyer profile|acquisition criteria|target criteria|proof of funds/.test(haystack)) return "buyer_profile";
  if (/\bcim\b|confidential information memorandum|\bteaser\b|offering memorandum/.test(haystack)) return "cim_teaser";
  return "other";
}

export function folderForClass(classification: ElevationDocumentClass): string {
  return FOLDER_FOR_CLASS[classification];
}

function firstMatch(text: string, patterns: RegExp[]): string {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = match?.[1]?.replace(/\s+/g, " ").trim() ?? "";
    if (value && value.length >= 3 && value.length <= 160) return value.replace(/[.,;:]+$/, "");
  }
  return "";
}

function moneyAfter(text: string, labels: string[]): number | null {
  for (const label of labels) {
    const pattern = new RegExp(`${label}[^\\n\\d$()-]{0,40}([$]?\\(?-?[\\d,]+(?:\\.\\d+)?\\)?)`, "i");
    const match = text.match(pattern);
    if (!match?.[1]) continue;
    const raw = match[1].replace(/[$,]/g, "").replace(/^\((.+)\)$/, "-$1");
    const value = Number(raw);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

export function extractBusinessIdentity(
  documents: Array<{ name: string; text: string; classification: ElevationDocumentClass }>,
  requestText = "",
  forcedType?: ElevationEngagementType | "auto",
): ElevationBusinessIdentity {
  const sources: string[] = [];
  let businessName = "";
  let legalName = "";
  let entityType = "";
  let industry = "";
  let location = "";
  let revenue: number | null = null;
  let sde: number | null = null;

  for (const doc of documents) {
    const text = doc.text;
    const legal = firstMatch(text, [
      /name of (?:partnership|s corporation|corporation|business)[:\s]+([^\n]+)/i,
      /legal (?:business )?name[:\s]+([^\n]+)/i,
    ]) || (/(?:llc|inc\.?|corp\.?|ltd\.?)/i.test(doc.name)
      ? doc.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim()
      : "");
    if (legal && !legalName) {
      legalName = legal;
      sources.push(doc.name);
    }
    const named = firstMatch(text, [
      /(?:company name|dba|doing business as)[:\s]+([^\n]+)/i,
      /^([A-Z][A-Za-z0-9&.,' -]{3,80}(?:LLC|Inc\.?|Corp\.?|Ltd\.?|LLP|LP))\b/m,
    ]);
    if (named && !businessName) {
      businessName = named;
      if (!sources.includes(doc.name)) sources.push(doc.name);
    }
    if (!entityType) {
      if (/1120-?s|s corporation/i.test(text) || doc.classification === "tax_return_1120s") entityType = "S corporation";
      else if (/form\s*1065|partnership/i.test(text) || doc.classification === "tax_return_1065") entityType = "Partnership";
      else if (/\bllc\b/i.test(`${text} ${doc.name}`)) entityType = "LLC";
      else if (/\binc\.?\b/i.test(`${text} ${doc.name}`)) entityType = "Corporation";
    }
    if (!industry) {
      industry = firstMatch(text, [/industry[:\s]+([^\n]+)/i, /principal business[:\s]+([^\n]+)/i, /naics[:\s]+([^\n]+)/i]);
    }
    if (!location) {
      location = firstMatch(text, [
        /(?:city|location|address)[:\s]+([^\n]+)/i,
        /\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?,\s*[A-Z]{2}(?:\s+\d{5})?)\b/,
      ]);
    }
    if (revenue == null) revenue = moneyAfter(text, ["total revenue", "gross receipts", "sales", "revenue"]);
    if (sde == null) sde = moneyAfter(text, ["seller'?s discretionary earnings", "\\bsde\\b", "ordinary business income", "net income"]);
  }

  if (!businessName) businessName = legalName;
  if (!businessName) {
    const fromFile = documents
      .map((doc) => doc.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "))
      .find((name) => /llc|inc|manufacturing|services|group|partners/i.test(name));
    businessName = fromFile || "New engagement";
  }
  if (!legalName) legalName = businessName;

  const engagementType = detectEngagementType(requestText, documents, forcedType);
  return {
    businessName: businessName.slice(0, 200),
    legalName: legalName.slice(0, 200),
    entityType,
    industry: industry.slice(0, 120),
    location: location.slice(0, 160),
    engagementType,
    revenue,
    sde,
    estimatedValue: sde != null ? Math.round(sde * 4.5) : revenue,
    sources,
  };
}

export function detectEngagementType(
  requestText: string,
  documents: Array<{ name: string; text: string; classification: ElevationDocumentClass }>,
  forcedType?: ElevationEngagementType | "auto",
): ElevationEngagementType {
  if (forcedType && forcedType !== "auto") return forcedType;
  const request = requestText.toLowerCase();
  if (/\b(loan origination|sba|financ(?:e|ing) request|borrower|dscr)\b/.test(request)) return "loan_origination";
  if (/\b(buy[- ]side|acquisition|buyer search|acquire)\b/.test(request)) return "buy_side";
  if (/\b(sell[- ]side|listing|go to market|cim|teaser)\b/.test(request)) return "sell_side";

  const classes = new Set(documents.map((doc) => doc.classification));
  if (classes.has("loan_application")) return "loan_origination";
  if (classes.has("buyer_profile")) return "buy_side";
  if (classes.has("cim_teaser")) return "sell_side";
  const blob = documents.map((doc) => `${doc.name} ${doc.text}`).join("\n").toLowerCase();
  if (/loan application|use of proceeds|sba/.test(blob)) return "loan_origination";
  if (/buyer profile|acquisition criteria/.test(blob)) return "buy_side";
  return "sell_side";
}

function cleanPersonName(value: string): string {
  return value.replace(/\s+/g, " ").replace(/[0-9].*$/, "").replace(/[|,;]+$/, "").trim().slice(0, 120);
}

function percentFrom(text: string): number | null {
  const match = text.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

export function extractK1Owners(name: string, text: string): ElevationExtractedOwner[] {
  const safe = redactTaxIds(text);
  if (!/schedule\s*k-?1|partner'?s name|shareholder'?s name/i.test(`${name}\n${safe}`)) return [];
  const owners: ElevationExtractedOwner[] = [];
  const blocks = safe.split(/(?=schedule\s*k-?1)/i);
  const chunks = blocks.length > 1 ? blocks : [safe];
  for (const chunk of chunks) {
    const person = firstMatch(chunk, [
      /(?:partner'?s|shareholder'?s|owner'?s)\s+name[:\s]+([^\n]+)/i,
      /name of (?:partner|shareholder|owner)[:\s]+([^\n]+)/i,
    ]);
    const cleaned = cleanPersonName(person);
    if (!cleaned || cleaned.split(" ").length < 2) continue;
    const ownership = percentFrom(chunk.match(/(?:profit|loss|capital|ownership|share)[^\n]{0,40}/i)?.[0] ?? chunk) 
      ?? percentFrom(chunk);
    const role = /shareholder/i.test(chunk) ? "Shareholder" : /partner/i.test(chunk) ? "Partner" : "Owner";
    const address = firstMatch(chunk, [
      /(?:mailing )?address[:\s]+([^\n]+)/i,
      /\b(\d{1,6}\s+[A-Za-z0-9 .'-]+,\s*[A-Za-z .]+,\s*[A-Z]{2}\s+\d{5})\b/,
    ]);
    const email = chunk.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
    const phone = chunk.match(/\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/)?.[0] ?? "";
    if (owners.some((row) => row.name.toLowerCase() === cleaned.toLowerCase())) continue;
    owners.push({
      name: cleaned,
      ownershipPercent: ownership,
      role,
      address,
      email,
      phone,
      sourceFile: name,
    });
  }
  return owners;
}

export function extractOtherContacts(name: string, text: string): ElevationExtractedContact[] {
  const safe = redactTaxIds(text);
  const contacts: ElevationExtractedContact[] = [];
  const email = safe.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
  const phone = safe.match(/\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/)?.[0] ?? "";
  const cpa = firstMatch(safe, [/(?:cpa|accountant|tax preparer)[:\s]+([^\n]+)/i]);
  if (cpa) {
    contacts.push({ name: cleanPersonName(cpa) || cpa, role: "CPA", email, phone, sourceFile: name });
  }
  const advisor = firstMatch(safe, [/(?:advisor|attorney|counsel)[:\s]+([^\n]+)/i]);
  if (advisor) {
    contacts.push({ name: cleanPersonName(advisor) || advisor, role: "Advisor", email, phone, sourceFile: name });
  }
  return contacts.filter((row) => row.name.length >= 3);
}

export async function scanDealFile(name: string, filePath: string, bytes: Buffer): Promise<{
  scanned: ElevationScannedDocument;
  text: string;
  preview: ImportStagingPreview | null;
}> {
  const ext = extensionOf(name);
  let text: string;
  let needsOcr = false;
  let preview: ImportStagingPreview | null = null;

  if (ext === "pdf") {
    preview = await extractPdfFinancialPreview(name, bytes);
    text = preview.rawText || await extractText(name, bytes);
    if (preview.pdfStatus === "needs_ocr" || !isReadableExtract(text)) {
      needsOcr = true;
    }
  } else if (ext === "csv" || ext === "xlsx" || ext === "xls") {
    preview = readFinancialFileBytes(name, bytes);
    text = await extractText(name, bytes);
    if (!text && preview.rows.length) {
      text = preview.rows.map((row) => `${row.label} ${row.values.join(" ")}`).join("\n");
    }
  } else if (["png", "jpg", "jpeg", "gif", "webp", "heic", "heif"].includes(ext)) {
    preview = await extractImageFinancialPreview(name, bytes);
    text = preview.rawText || "";
    if (preview.pdfStatus === "needs_ocr" || !isReadableExtract(text) || preview.handwritten) {
      needsOcr = preview.pdfStatus === "needs_ocr" || !isReadableExtract(text);
    }
  } else {
    text = await extractText(name, bytes);
    if (ext === "docx" && !isReadableExtract(text) && text.trim().length < 8) needsOcr = false;
  }

  const redacted = redactTaxIds(text);
  const classification = classifyDocument(name, redacted);
  return {
    scanned: {
      name,
      path: filePath,
      classification,
      classificationLabel: DOCUMENT_CLASS_LABEL[classification],
      folder: folderForClass(classification),
      needsOcr,
      textSample: clip(redacted || (needsOcr ? "Needs OCR — this file looks scanned or image-only." : "")),
      sourceCited: Boolean(redacted),
    },
    text: redacted,
    preview,
  };
}

export function financialPreviewFromText(name: string, text: string): ImportStagingPreview {
  const parsed = parsePdfFinancialText(text, name);
  if (parsed.rows.length) return parsed;
  const rows: ImportStagingPreview["rows"] = [];
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let rowIndex = 0;
  for (const line of lines) {
    const match = line.match(/^([A-Za-z][A-Za-z0-9 &'/-]{2,60}?)\s+\$?\(?-?[\d,]+(?:\.\d+)?\)?$/);
    if (!match) continue;
    const raw = line.slice(match[1]!.length).trim().replace(/[$,]/g, "").replace(/^\((.+)\)$/, "-$1");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    rows.push({ rowIndex: rowIndex += 1, label: match[1]!.trim(), values: [value] });
  }
  return {
    sourceName: name,
    sourceKind: "pdf",
    periodLabels: rows.length ? ["Reported"] : [],
    rows,
    pdfStatus: rows.length ? "text" : parsed.pdfStatus,
    pdfTextSample: text.slice(0, 600),
  };
}

const SELL_SIDE_ITEMS: Array<{ id: string; title: string; group: string; match: ElevationDocumentClass[] }> = [
  { id: "ss_pl", title: "Profit & Loss (full year)", group: "Financials", match: ["profit_and_loss"] },
  { id: "ss_bs", title: "Balance sheet", group: "Financials", match: ["balance_sheet"] },
  { id: "ss_tax", title: "Federal tax returns", group: "Tax Returns", match: ["tax_return_1120s", "tax_return_1065", "tax_return_1120"] },
  { id: "ss_k1", title: "Schedule K-1s", group: "Tax Returns", match: ["schedule_k1"] },
  { id: "ss_org", title: "Organization documents", group: "Legal & Corporate", match: ["corporate_docs"] },
  { id: "ss_cim", title: "CIM source materials", group: "Deal package", match: ["cim_teaser"] },
  { id: "ss_lease", title: "Facility lease", group: "Operations", match: ["lease"] },
];

const BUY_SIDE_ITEMS: Array<{ id: string; title: string; group: string; match: ElevationDocumentClass[] }> = [
  { id: "bs_profile", title: "Buyer acquisition profile", group: "Buy-side", match: ["buyer_profile"] },
  { id: "bs_target", title: "Target overview / CIM", group: "Buy-side", match: ["cim_teaser"] },
  { id: "bs_fin", title: "Target financials", group: "Financials", match: ["profit_and_loss", "tax_return_1120s", "tax_return_1065", "tax_return_1120"] },
  { id: "bs_bs", title: "Target balance sheet", group: "Financials", match: ["balance_sheet"] },
  { id: "bs_funds", title: "Proof of funds or financing letter", group: "Buy-side", match: ["bank_statement"] },
];

const LOAN_ITEMS: Array<{ id: string; title: string; group: string; match: ElevationDocumentClass[] }> = [
  { id: "ln_app", title: "Loan application", group: "Loan", match: ["loan_application"] },
  { id: "ln_tax", title: "Business tax returns", group: "Tax Returns", match: ["tax_return_1120s", "tax_return_1065", "tax_return_1120"] },
  { id: "ln_k1", title: "Owner Schedule K-1s", group: "Tax Returns", match: ["schedule_k1"] },
  { id: "ln_pl", title: "Profit & Loss", group: "Financials", match: ["profit_and_loss"] },
  { id: "ln_bs", title: "Balance sheet", group: "Financials", match: ["balance_sheet"] },
  { id: "ln_bank", title: "Bank statements", group: "Financials", match: ["bank_statement"] },
  { id: "ln_debt", title: "Business debt schedule", group: "Loan", match: [] },
  { id: "ln_org", title: "Organization documents", group: "Legal & Corporate", match: ["corporate_docs"] },
];

export function requiredItemsForType(type: ElevationEngagementType) {
  if (type === "buy_side") return BUY_SIDE_ITEMS;
  if (type === "loan_origination") return LOAN_ITEMS;
  return SELL_SIDE_ITEMS;
}

export function buildMissingItems(
  type: ElevationEngagementType,
  documents: ElevationScannedDocument[],
): ElevationMissingItem[] {
  return requiredItemsForType(type).map((item) => {
    const hits = documents.filter((doc) => item.match.includes(doc.classification));
    const received = hits.length > 0;
    return {
      id: item.id,
      title: item.title,
      group: item.group,
      status: received ? "received" : "requested",
      notes: received
        ? `Received from ${hits.map((doc) => doc.name).join(", ")}`
        : "Still needed for this engagement.",
    };
  });
}

export function typeSpecificNotes(
  type: ElevationEngagementType,
  identity: ElevationBusinessIdentity,
  documents: ElevationScannedDocument[],
): { summary: string; listingHeadline: string; listingDescription: string; cimOverview: string; sectionNote: string } {
  const cited = identity.sources.length ? ` Sources: ${identity.sources.join(", ")}.` : "";
  const revenue = identity.revenue != null ? ` Reported revenue ${identity.revenue.toLocaleString("en-US")} from the uploaded files.` : "";
  const sde = identity.sde != null ? ` Earnings figure ${identity.sde.toLocaleString("en-US")} taken from the uploaded files.` : "";
  const ocr = documents.filter((doc) => doc.needsOcr).map((doc) => doc.name);
  const ocrNote = ocr.length ? ` OCR needed for: ${ocr.join(", ")}.` : "";
  const base = `${identity.businessName}${identity.entityType ? ` (${identity.entityType})` : ""}${identity.location ? ` · ${identity.location}` : ""}.${cited}${revenue}${sde}${ocrNote}`.trim();

  if (type === "buy_side") {
    return {
      summary: `Buy-side engagement for ${identity.businessName}. ${base}`,
      listingHeadline: "",
      listingDescription: "",
      cimOverview: "",
      sectionNote: `Target overview: ${base}\nBuyer acquisition profile: confirm criteria with the client.\nDiligence focus: financial quality, customer concentration, and working capital.`,
    };
  }
  if (type === "loan_origination") {
    return {
      summary: `Loan origination engagement for ${identity.businessName}. ${base}`,
      listingHeadline: "",
      listingDescription: "",
      cimOverview: "",
      sectionNote: `Borrower and business profile: ${base}\nFinancing request / use of proceeds: confirm amount and purpose with the borrower.\nDebt service / DSCR: use only figures present in the uploaded statements.`,
    };
  }
  return {
    summary: `Sell-side engagement for ${identity.businessName}. ${base}`,
    listingHeadline: `${identity.businessName}`.slice(0, 70),
    listingDescription: base.slice(0, 4000),
    cimOverview: `Executive summary draft for ${identity.businessName}. ${base}`,
    sectionNote: `SDE / EBITDA notes: ${sde || "No earnings figure was present in the uploaded files."} CIM financial highlights should cite ${identity.sources.join(", ") || "the filed documents"}.`,
  };
}
