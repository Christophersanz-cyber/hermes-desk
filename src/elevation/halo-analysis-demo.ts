import type { ElevationDataResult } from "../shared/elevation";
import type { HaloDealSpread, HaloDeskAnalysis, HaloDeskFact, HaloLandedImport, HaloSpreadDeal } from "../shared/halo-analysis";

const DEAL = "demo-acme-hvac";

function ok<T>(data: T): ElevationDataResult<T> {
  return { ok: true, data };
}

const facts: HaloDeskFact[] = [
  {
    id: "fact-acme-revenue",
    dealId: DEAL,
    businessName: "Acme HVAC Services",
    contactName: "Jordan Hale",
    documentId: "doc-acme-pl",
    documentName: "T12 Profit and Loss.pdf",
    key: "Revenue",
    value: "1200000",
    confidence: 0.94,
    pageNumber: 1,
    excerpt: "Total revenue 1,200,000",
  },
  {
    id: "fact-acme-ebitda",
    dealId: DEAL,
    businessName: "Acme HVAC Services",
    contactName: "Jordan Hale",
    documentId: "doc-acme-pl",
    documentName: "T12 Profit and Loss.pdf",
    key: "EBITDA",
    value: "240000",
    confidence: 0.91,
    pageNumber: 1,
    excerpt: "EBITDA 240,000",
  },
];

const cells = [
  { id: "revenue", label: "Revenue", kind: "source", amount: 1200000, display: "$1,200,000", formula: "Cited fact", sources: [{ documentName: "T12 Profit and Loss.pdf", pageNumber: 1, key: "Revenue", value: "1200000" }] },
  { id: "ebitda", label: "EBITDA", kind: "source", amount: 240000, display: "$240,000", formula: "Cited fact", sources: [{ documentName: "T12 Profit and Loss.pdf", pageNumber: 1, key: "EBITDA", value: "240000" }] },
  { id: "ebitda-margin", label: "EBITDA Margin %", kind: "derived", amount: 20, display: "20.00%", formula: "EBITDA / Revenue", sources: [] },
];

let snapshots: { id: string; createdAt: string; runTraceId: string | null }[] = [{ id: "snap-acme-1", createdAt: "2026-12-20T15:00:00.000Z", runTraceId: "trace-acme-1" }];
let recorded: string | null = "Revenue $1,200,000. Net income Not in the documents. Gross SDE Not in the documents.";

function analysis(): HaloDeskAnalysis {
  return {
    dealId: DEAL,
    businessName: "Acme HVAC Services",
    contactName: "Jordan Hale",
    view: {
      title: "This engagement",
      source: "T12 Profit and Loss.pdf",
      steps: [
        "Listed the files on this engagement.",
        "Read the uploaded profit and loss.",
        "Loaded skills: Read documents, Extract printed figures.",
      ],
      reader: {
        revenue: 1200000,
        netIncome: null,
        grossSde: null,
        revenueSource: "T12 Profit and Loss.pdf, page 1",
        netIncomeSource: "Not in the documents",
        grossSdeSource: "Not in the documents",
      },
      teaser: {
        revenue: 1200000,
        netIncome: null,
        grossSde: null,
        revenueSource: "Operating revenue from the uploaded statement.",
        netIncomeSource: "Not in the documents",
        grossSdeSource: "Not in the documents",
      },
      needsInput: ["Net income is not printed on the uploaded statement."],
      returns: [],
      loadedSkills: [{ id: "skill-read", name: "Read documents" }],
    },
    skills: [
      { id: "skill-read", name: "Read documents", active: true },
      { id: "skill-extract", name: "Extract printed figures", active: true },
      { id: "skill-capacity", name: "Loan capacity and recommended amount", active: false },
    ],
    resources: ["Elevation reading order"],
    memories: ["Acme HVAC prefers figures cited to the uploaded P&L."],
    recordedSummary: recorded,
    readerNote: "Figures come from the document reader, cited facts, built-in skills, knowledge, and memory. Switching Halo's brain does not change these reader figures.",
  };
}

function spread(): HaloDealSpread {
  return {
    dealId: DEAL,
    businessName: "Acme HVAC Services",
    contactName: "Jordan Hale",
    cells,
    model: "document-reader",
    layouts: [
      { id: "shipped-sde_bridge-v1", name: "SDE / EBITDA bridge", version: 1, lines: ["Revenue", "Net income", "Depreciation", "Interest"] },
      { id: "shipped-deal_workbook-v1", name: "Deal workbook", version: 1, lines: ["Revenue", "Net income", "Depreciation", "Interest", "Add-backs"] },
    ],
    layout: { id: "shipped-sde_bridge-v1", name: "SDE / EBITDA bridge", version: 1, lines: ["Revenue", "Net income", "Depreciation", "Interest"] },
    snapshots: [...snapshots],
  };
}

export const haloAnalysisDemo = {
  analysis: (dealId: string) => ok(dealId === DEAL || dealId ? analysis() : analysis()),
  record: () => {
    recorded = "Revenue $1,200,000. Net income Not in the documents. Gross SDE Not in the documents.";
    return ok(analysis());
  },
  facts: (dealId?: string) => ok(dealId ? facts : facts),
  spreads: (): ElevationDataResult<HaloSpreadDeal[]> => ok([{ dealId: DEAL, businessName: "Acme HVAC Services", contactName: "Jordan Hale", cells }]),
  dealSpread: () => ok(spread()),
  saveSpread: () => {
    snapshots = [{ id: `snap-acme-${snapshots.length + 1}`, createdAt: new Date().toISOString(), runTraceId: null }, ...snapshots];
    return ok(spread());
  },
  layout: (layoutId: string) => {
    const next = spread();
    const chosen = next.layouts.find((item) => item.id === layoutId) ?? next.layout;
    return ok({ ...next, layout: chosen });
  },
  land: (): ElevationDataResult<HaloLandedImport> => {
    recorded = "Revenue $1,200,000. Net income Not in the documents. Gross SDE Not in the documents.";
    snapshots = [{ id: `snap-acme-${snapshots.length + 1}`, createdAt: new Date().toISOString(), runTraceId: null }, ...snapshots];
    return ok({ analysis: analysis(), spread: spread(), facts });
  },
};
