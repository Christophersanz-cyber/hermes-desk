import type { ElevationHaloAttachment, ElevationHaloStep } from "./elevation";

export type ElevationEngagementType = "sell_side" | "buy_side" | "loan_origination";

export type ElevationDocumentClass =
  | "tax_return_1120s"
  | "tax_return_1065"
  | "tax_return_1120"
  | "schedule_k1"
  | "profit_and_loss"
  | "balance_sheet"
  | "bank_statement"
  | "lease"
  | "corporate_docs"
  | "loan_application"
  | "buyer_profile"
  | "cim_teaser"
  | "other";

export type ElevationDealBuilderFile = ElevationHaloAttachment;

export type ElevationDealBuilderRequest = {
  requestId: string;
  files: ElevationDealBuilderFile[];
  engagementType?: ElevationEngagementType | "auto";
  instructions?: string;
};

export type ElevationExtractedOwner = {
  name: string;
  ownershipPercent: number | null;
  role: string;
  address: string;
  email: string;
  phone: string;
  sourceFile: string;
};

export type ElevationExtractedContact = {
  name: string;
  role: string;
  email: string;
  phone: string;
  sourceFile: string;
};

export type ElevationScannedDocument = {
  name: string;
  path: string;
  classification: ElevationDocumentClass;
  classificationLabel: string;
  folder: string;
  needsOcr: boolean;
  textSample: string;
  sourceCited: boolean;
};

export type ElevationBusinessIdentity = {
  businessName: string;
  legalName: string;
  entityType: string;
  industry: string;
  location: string;
  engagementType: ElevationEngagementType;
  revenue: number | null;
  sde: number | null;
  estimatedValue: number | null;
  sources: string[];
};

export type ElevationMissingItem = {
  id: string;
  title: string;
  group: string;
  status: "requested" | "received";
  notes: string;
};

export type ElevationDealBuildSummary = {
  engagementId: string;
  engagementName: string;
  engagementType: ElevationEngagementType;
  side: string;
  filesFiled: number;
  contactsAdded: number;
  owners: ElevationExtractedOwner[];
  financialLines: number;
  missingItems: ElevationMissingItem[];
  missingCount: number;
  receivedCount: number;
  ocrFlags: string[];
  notes: string[];
};

export type ElevationDealBuildResult =
  | { ok: true; summary: ElevationDealBuildSummary }
  | { ok: false; message: string };

export type ElevationDealBuildStreamPayload = {
  requestId: string;
  text: string;
  thinking?: string;
  steps?: ElevationHaloStep[];
  startedAt?: string;
  finishedAt?: string;
  summary?: ElevationDealBuildSummary;
};

export const ENGAGEMENT_TYPE_LABEL: Record<ElevationEngagementType, string> = {
  sell_side: "Sell-Side",
  buy_side: "Buy-Side",
  loan_origination: "Loan Origination",
};

export function engagementTypeToSide(type: ElevationEngagementType): string {
  if (type === "buy_side") return "buy";
  if (type === "loan_origination") return "loan";
  return "sell";
}

export function sideToEngagementType(side: string): ElevationEngagementType {
  const value = side.trim().toLowerCase();
  if (value === "buy" || value === "buy_side" || value === "buy-side") return "buy_side";
  if (value === "loan" || value === "loan_origination" || value === "loan-origination") return "loan_origination";
  return "sell_side";
}

export function looksLikeCreateEngagementRequest(text: string): boolean {
  const value = text.trim().toLowerCase();
  if (!value) return false;
  return /\b(create|start|open|build|new)\b[\s\S]{0,40}\b(engagement|deal|client)\b/.test(value)
    || /\bnew deal\b/.test(value)
    || /\b(sell[- ]side|buy[- ]side|loan origination)\b[\s\S]{0,40}\b(engagement|deal)\b/.test(value);
}
