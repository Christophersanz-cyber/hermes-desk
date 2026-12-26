import path from "node:path";
import type { ElevationHaloRunProgress } from "../shared/elevation";
import type {
  ElevationDealBuildResult,
  ElevationDealBuildSummary,
  ElevationDealBuilderRequest,
  ElevationEngagementType,
  ElevationExtractedContact,
  ElevationExtractedOwner,
  ElevationScannedDocument,
} from "../shared/deal-builder";
import { engagementTypeToSide } from "../shared/deal-builder";
import {
  buildMissingItems,
  extractBusinessIdentity,
  extractK1Owners,
  extractOtherContacts,
  financialPreviewFromText,
  scanDealFile,
  typeSpecificNotes,
} from "./deal-builder-extract";
import { suggestImportMappings } from "./workbook-parse";
import type { ElevationImportPreview } from "../shared/elevation";

export type DealBuilderHost = {
  readFile: (filePath: string) => Promise<Buffer>;
  createEngagement: (input: {
    name: string;
    side: string;
    summary: string;
    value: number | null;
    stage: string;
  }) => Promise<{ id: string; name: string }>;
  uploadDocument: (engagementId: string, input: { name: string; folder: string; bytes: Buffer }) => Promise<void>;
  saveContact: (engagementId: string, contact: {
    name: string;
    role: string;
    phone: string;
    email: string;
    notes: string;
  }) => Promise<void>;
  applyWorkbookPreview: (engagementId: string, preview: ElevationImportPreview) => Promise<number>;
  saveListing: (engagementId: string, draft: { listing_headline: string; business_description: string }) => Promise<void>;
  saveCimDraft: (engagementId: string, markdown: string) => Promise<void>;
  addDealNote: (engagementId: string, note: string) => Promise<void>;
  syncMissingItems: (engagementId: string, items: Array<{ id: string; title: string; group: string; status: "requested" | "received"; notes: string }>) => Promise<void>;
};

export async function runDealBuild(
  host: DealBuilderHost,
  request: ElevationDealBuilderRequest,
  progress?: ElevationHaloRunProgress,
): Promise<ElevationDealBuildResult> {
  const files = request.files.filter((file) => file.name && file.path);
  if (!files.length) return { ok: false, message: "Drop at least one document so Halo can build the engagement." };

  const startedAt = new Date().toISOString();
  progress?.onStarted?.(startedAt);
  const thoughts: string[] = [];
  const think = (line: string) => {
    thoughts.push(line);
    progress?.onThinking?.(thoughts.join("\n"));
  };

  try {
    progress?.onStep?.("Scan & Classify Documents", `${files.length} file(s)`);
    think("Reading every dropped file and classifying tax returns, K-1s, financials, and supporting documents.");

    const scanned: ElevationScannedDocument[] = [];
    const texts: Array<{ name: string; text: string; classification: ElevationScannedDocument["classification"] }> = [];
    const owners: ElevationExtractedOwner[] = [];
    const contacts: ElevationExtractedContact[] = [];
    const previews: ElevationImportPreview[] = [];
    const fileBytes = new Map<string, Buffer>();

    for (const file of files) {
      progress?.onStep?.(`Scanning ${file.name}`);
      const bytes = await host.readFile(file.path);
      fileBytes.set(file.path, bytes);
      const result = await scanDealFile(file.name, file.path, bytes);
      scanned.push(result.scanned);
      texts.push({ name: file.name, text: result.text, classification: result.scanned.classification });
      if (result.scanned.needsOcr) {
        think(`${file.name} is still unclear after OCR. Halo will file it and hold uncertain figures.`);
      } else {
        think(`${file.name} classified as ${result.scanned.classificationLabel}.`);
      }
      owners.push(...extractK1Owners(file.name, result.text));
      contacts.push(...extractOtherContacts(file.name, result.text));
      if (result.preview && result.preview.rows.length) {
        previews.push({ ...result.preview, mappings: suggestImportMappings(result.preview) });
      } else if (result.text && /revenue|sales|net income|cogs|gross profit/i.test(result.text)) {
        const fromText = financialPreviewFromText(file.name, result.text);
        if (fromText.rows.length) previews.push({ ...fromText, mappings: suggestImportMappings(fromText) });
      }
    }

    const identity = extractBusinessIdentity(texts, request.instructions ?? "", request.engagementType);
    think(`Primary business: ${identity.businessName}. Engagement type: ${identity.engagementType}.`);
    if (owners.length) think(`Found ${owners.length} K-1 owner contact(s). Tax IDs were omitted.`);

    progress?.onStep?.("Create Engagement Record", identity.businessName);
    const notes = typeSpecificNotes(identity.engagementType, identity, scanned);
    const created = await host.createEngagement({
      name: identity.businessName,
      side: engagementTypeToSide(identity.engagementType),
      summary: notes.summary,
      value: identity.estimatedValue,
      stage: "Intake",
    });
    think(`Created engagement ${created.name}.`);

    progress?.onStep?.("File Documents into Data Room", `${scanned.length} file(s)`);
    for (const doc of scanned) {
      const bytes = fileBytes.get(doc.path);
      if (!bytes) continue;
      await host.uploadDocument(created.id, { name: doc.name, folder: doc.folder, bytes });
      think(`Filed ${doc.name} in ${doc.folder}.`);
    }

    progress?.onStep?.("Create Contacts & Owners");
    const seen = new Set<string>();
    let contactsAdded = 0;
    for (const owner of owners) {
      const key = owner.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const roleBits = [owner.role, owner.ownershipPercent != null ? `${owner.ownershipPercent}% owner` : ""].filter(Boolean);
      await host.saveContact(created.id, {
        name: owner.name,
        role: roleBits.join(" · ") || "Owner",
        phone: owner.phone,
        email: owner.email,
        notes: [owner.address, `Source: ${owner.sourceFile}`].filter(Boolean).join(" · "),
      });
      contactsAdded += 1;
    }
    for (const contact of contacts) {
      const key = contact.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      await host.saveContact(created.id, {
        name: contact.name,
        role: contact.role,
        phone: contact.phone,
        email: contact.email,
        notes: `Source: ${contact.sourceFile}`,
      });
      contactsAdded += 1;
    }
    think(contactsAdded ? `Saved ${contactsAdded} contact(s).` : "No owner or advisor contacts were present in the files.");

    progress?.onStep?.("Populate Financial Workbook");
    let financialLines = 0;
    for (const preview of previews) {
      financialLines += await host.applyWorkbookPreview(created.id, preview);
      think(`Mapped figures from ${preview.sourceName} into the workbook. No numbers were invented.`);
    }
    if (!previews.length) think("No workbook figures were present in the uploaded files.");

    progress?.onStep?.("Build Type-Specific Sections", identity.engagementType);
    if (identity.engagementType === "sell_side") {
      await host.saveListing(created.id, {
        listing_headline: notes.listingHeadline,
        business_description: notes.listingDescription,
      });
      await host.saveCimDraft(created.id, notes.cimOverview);
    }
    await host.addDealNote(created.id, notes.sectionNote);
    think("Wrote type-specific draft notes from the scanned documents.");

    progress?.onStep?.("Audit & Create/Update Missing Items List");
    const missingItems = buildMissingItems(identity.engagementType, scanned);
    await host.syncMissingItems(created.id, missingItems);
    const missingCount = missingItems.filter((item) => item.status === "requested").length;
    const receivedCount = missingItems.filter((item) => item.status === "received").length;
    think(`${receivedCount} required item(s) received. ${missingCount} still missing.`);

    const summary: ElevationDealBuildSummary = {
      engagementId: created.id,
      engagementName: created.name,
      engagementType: identity.engagementType,
      side: engagementTypeToSide(identity.engagementType),
      filesFiled: scanned.length,
      contactsAdded,
      owners,
      financialLines,
      missingItems,
      missingCount,
      receivedCount,
      ocrFlags: scanned.filter((doc) => doc.needsOcr).map((doc) => doc.name),
      notes: [
        identity.legalName !== identity.businessName ? `Legal name: ${identity.legalName}` : "",
        identity.industry ? `Industry: ${identity.industry}` : "",
        identity.location ? `Location: ${identity.location}` : "",
      ].filter(Boolean),
    };

    const summaryText = [
      `Built ${summary.engagementName} as a ${labelType(summary.engagementType)} engagement.`,
      `Filed ${summary.filesFiled} document(s).`,
      `Added ${summary.contactsAdded} contact(s).`,
      `Mapped ${summary.financialLines} financial line(s).`,
      `${summary.missingCount} missing item(s) remain.`,
    ].join(" ");
    progress?.onDelta?.(summaryText);
    progress?.onFinished?.(new Date().toISOString());
    return { ok: true, summary };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Halo could not build this engagement.";
    progress?.onFinished?.(new Date().toISOString());
    return { ok: false, message: message.slice(0, 280) };
  }
}

function labelType(type: ElevationEngagementType): string {
  if (type === "buy_side") return "Buy-Side";
  if (type === "loan_origination") return "Loan Origination";
  return "Sell-Side";
}

export function basenameOf(filePath: string): string {
  return path.basename(filePath);
}
