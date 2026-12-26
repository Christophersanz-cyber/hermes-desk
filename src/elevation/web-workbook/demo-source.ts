import { buildTextPdf } from "./pdf-text";

export const DEMO_SOURCE_DOCUMENT_ID = "demo-nps-2025-1120";

const PUMP_RETURN_LINES = [
  "Form 1120-S",
  "Northshore Pump Services, Inc.",
  "Fiscal year 2025",
  "Gross receipts 1,905,000",
  "Net income per books 210,000",
  "Compensation of officers 180,000",
  "Rents 180,000",
  "Charitable contributions 7,500",
  "Depreciation 51,500",
  "Interest expense 22,100",
];

export function demoSourceDocument(): { id: string; name: string; mimeType: string; bytes: Buffer } {
  return {
    id: DEMO_SOURCE_DOCUMENT_ID,
    name: "NPS 2025 1120.pdf",
    mimeType: "application/pdf",
    bytes: buildTextPdf([PUMP_RETURN_LINES]),
  };
}
