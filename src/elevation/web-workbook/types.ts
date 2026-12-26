export type WorkbookBucket =
  | "revenue"
  | "ebitda"
  | "addback"
  | "elimination"
  | "debt"
  | "assumption"
  | "monthly"
  | "loan"
  | "display";

export type WorkbookCompanyKind = "operating" | "real_estate";
export type WorkbookLineStatus = "accepted" | "rejected" | "suggested";

export type WorkbookCompany = {
  id: string;
  workspaceId: string;
  dealId: string;
  code: string;
  name: string;
  kind: WorkbookCompanyKind;
  included: boolean;
  sample: boolean;
  position: number;
  createdAt: string;
};

export type WorkbookLine = {
  id: string;
  workspaceId: string;
  dealId: string;
  companyId: string | null;
  page: string;
  lineKey: string;
  period: string;
  label: string;
  amountCents: number | null;
  textValue: string | null;
  status: WorkbookLineStatus | null;
  sourceLabel: string;
  sourcePage: number | null;
  sourceLine: string;
  highlight: string;
  sourceText: string;
  documentId: string | null;
  bucket: WorkbookBucket;
  sign: number;
  editable: boolean;
  position: number;
};

export type WorkbookFile = {
  id: string;
  workspaceId: string;
  dealId: string;
  companyId: string | null;
  name: string;
  period: string;
  note: string;
  createdAt: string;
};

export type WorkbookLock = {
  workspaceId: string;
  dealId: string;
  locked: boolean;
  updatedBy: string | null;
  updatedAt: string;
};

export type WorkbookAuditEntry = {
  id: string;
  workspaceId: string;
  dealId: string;
  actorId: string | null;
  actorName: string;
  page: string;
  fieldLabel: string;
  action: string;
  oldValue: string;
  newValue: string;
  detail: string;
  seq: number;
  createdAt: string;
};

export type WorkbookPagesSnapshot = {
  dealId: string;
  businessName: string;
  contactName: string;
  companies: WorkbookCompany[];
  lines: WorkbookLine[];
  files: WorkbookFile[];
  audit: WorkbookAuditEntry[];
  lock: WorkbookLock;
};
