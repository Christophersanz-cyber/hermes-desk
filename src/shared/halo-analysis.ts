export type HaloFigureSet = {
  revenue: number | null;
  netIncome: number | null;
  grossSde: number | null;
  revenueSource: string | null;
  netIncomeSource: string | null;
  grossSdeSource: string | null;
};

export type HaloReturnReading = {
  name: string;
  form: string;
  revenue: number | null;
  netIncome: number | null;
  constructed: number | null;
  ocr: boolean;
  note: string;
};

export type HaloAnalysisView = {
  title: string;
  source: string;
  steps: string[];
  reader: HaloFigureSet;
  teaser: HaloFigureSet;
  needsInput: string[];
  returns: HaloReturnReading[];
  loadedSkills: { id: string; name: string }[];
};

export type HaloDeskAnalysis = {
  dealId: string;
  businessName: string;
  contactName: string;
  view: HaloAnalysisView;
  skills: { id: string; name: string; active: boolean }[];
  resources: string[];
  memories: string[];
  recordedSummary: string | null;
  readerNote: string;
};

export type HaloDeskFact = {
  id: string;
  dealId: string | null;
  businessName: string;
  contactName: string;
  documentId: string;
  documentName: string;
  key: string;
  value: string;
  confidence: number;
  pageNumber: number;
  excerpt: string;
};

export type HaloSpreadCell = {
  id: string;
  label: string;
  kind: string;
  amount: number | null;
  display: string;
  formula: string;
  sources: { documentName: string; pageNumber: number; key: string; value: string }[];
};

export type HaloSpreadDeal = {
  dealId: string;
  businessName: string;
  contactName: string;
  cells: HaloSpreadCell[];
};

export type HaloDealSpread = HaloSpreadDeal & {
  model: string;
  layouts: { id: string; name: string; version: number; lines: string[] }[];
  layout: { id: string; name: string; version: number; lines: string[] };
  snapshots: { id: string; createdAt: string; runTraceId: string | null }[];
};

export type HaloLandedImport = {
  analysis: HaloDeskAnalysis;
  spread: HaloDealSpread;
  facts: HaloDeskFact[];
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function figures(value: unknown): HaloFigureSet | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  return {
    revenue: num(row.revenue),
    netIncome: num(row.netIncome),
    grossSde: num(row.grossSde),
    revenueSource: text(row.revenueSource) || null,
    netIncomeSource: text(row.netIncomeSource) || null,
    grossSdeSource: text(row.grossSdeSource) || null,
  };
}

export function parseHaloAnalysis(value: unknown): HaloDeskAnalysis | null {
  if (!value || typeof value !== "object") return null;
  const root = value as Record<string, unknown>;
  const analysis = root.analysis && typeof root.analysis === "object" ? root.analysis as Record<string, unknown> : root;
  const view = analysis.view && typeof analysis.view === "object" ? analysis.view as Record<string, unknown> : null;
  if (!view) return null;
  const reader = figures(view.reader);
  const teaser = figures(view.teaser);
  const dealId = text(analysis.dealId);
  if (!reader || !teaser || !dealId) return null;
  const steps = Array.isArray(view.steps) ? view.steps.map(text).filter(Boolean) : [];
  const needsInput = Array.isArray(view.needsInput) ? view.needsInput.map(text).filter(Boolean) : [];
  const returns = Array.isArray(view.returns) ? view.returns.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const name = text(row.name);
    if (!name) return [];
    return [{
      name,
      form: text(row.form),
      revenue: num(row.revenue),
      netIncome: num(row.netIncome),
      constructed: num(row.constructed),
      ocr: row.ocr === true,
      note: text(row.note),
    }];
  }) : [];
  const loadedSkills = Array.isArray(view.loadedSkills) ? view.loadedSkills.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    return text(row.id) && text(row.name) ? [{ id: text(row.id), name: text(row.name) }] : [];
  }) : [];
  const skills = Array.isArray(analysis.skills) ? analysis.skills.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    return text(row.id) && text(row.name) ? [{ id: text(row.id), name: text(row.name), active: row.active === true }] : [];
  }) : [];
  return {
    dealId,
    businessName: text(analysis.businessName),
    contactName: text(analysis.contactName),
    view: {
      title: text(view.title) || "Analysis",
      source: text(view.source),
      steps,
      reader,
      teaser,
      needsInput,
      returns,
      loadedSkills,
    },
    skills,
    resources: Array.isArray(analysis.resources) ? analysis.resources.map(text).filter(Boolean) : [],
    memories: Array.isArray(analysis.memories) ? analysis.memories.map(text).filter(Boolean) : [],
    recordedSummary: text(analysis.recordedSummary) || null,
    readerNote: text(analysis.readerNote),
  };
}

export function parseHaloFacts(value: unknown): HaloDeskFact[] | null {
  if (!value || typeof value !== "object") return null;
  const root = value as Record<string, unknown>;
  if (!Array.isArray(root.facts)) return null;
  const facts = root.facts.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = text(row.id);
    const key = text(row.key);
    if (!id || !key) return [];
    return [{
      id,
      dealId: text(row.dealId) || null,
      businessName: text(row.businessName),
      contactName: text(row.contactName),
      documentId: text(row.documentId),
      documentName: text(row.documentName),
      key,
      value: text(row.value),
      confidence: typeof row.confidence === "number" ? row.confidence : 0,
      pageNumber: typeof row.pageNumber === "number" ? row.pageNumber : 0,
      excerpt: text(row.excerpt),
    }];
  });
  return facts;
}

function parseCell(value: unknown): HaloSpreadCell | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  const label = text(row.label);
  if (!id || !label) return null;
  const sources = Array.isArray(row.sources) ? row.sources.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const source = item as Record<string, unknown>;
    return [{
      documentName: text(source.documentName),
      pageNumber: typeof source.pageNumber === "number" ? source.pageNumber : 0,
      key: text(source.key),
      value: text(source.value),
    }];
  }) : [];
  return {
    id,
    label,
    kind: text(row.kind),
    amount: num(row.amount),
    display: text(row.display) || "Not cited",
    formula: text(row.formula),
    sources,
  };
}

function parseLayout(value: unknown): { id: string; name: string; version: number; lines: string[] } | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  const name = text(row.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    version: typeof row.version === "number" ? row.version : 1,
    lines: Array.isArray(row.lines) ? row.lines.map(text).filter(Boolean) : [],
  };
}

export function parseHaloSpreadDeal(value: unknown): HaloSpreadDeal | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const dealId = text(row.dealId);
  if (!dealId || !Array.isArray(row.cells)) return null;
  const cells = row.cells.map(parseCell);
  if (cells.some((cell) => !cell)) return null;
  return {
    dealId,
    businessName: text(row.businessName),
    contactName: text(row.contactName),
    cells: cells as HaloSpreadCell[],
  };
}

export function parseHaloDealSpread(value: unknown): HaloDealSpread | null {
  const base = parseHaloSpreadDeal(value && typeof value === "object" && "spread" in (value as object) ? (value as { spread: unknown }).spread : value);
  const row = value && typeof value === "object" && "spread" in (value as object)
    ? (value as { spread: Record<string, unknown> }).spread
    : value as Record<string, unknown>;
  if (!base || !row || typeof row !== "object") return null;
  const layout = parseLayout(row.layout);
  if (!layout) return null;
  const layouts = Array.isArray(row.layouts) ? row.layouts.map(parseLayout).filter((item): item is NonNullable<typeof item> => Boolean(item)) : [];
  const snapshots = Array.isArray(row.snapshots) ? row.snapshots.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const snap = item as Record<string, unknown>;
    const id = text(snap.id);
    if (!id) return [];
    return [{ id, createdAt: text(snap.createdAt), runTraceId: text(snap.runTraceId) || null }];
  }) : [];
  return { ...base, model: text(row.model), layouts, layout, snapshots };
}

export function parseHaloSpreadList(value: unknown): HaloSpreadDeal[] | null {
  if (!value || typeof value !== "object") return null;
  const root = value as Record<string, unknown>;
  if (!Array.isArray(root.spreads)) return null;
  const rows = root.spreads.map(parseHaloSpreadDeal);
  if (rows.some((row) => !row)) return null;
  return rows as HaloSpreadDeal[];
}

export function parseHaloLanded(value: unknown): HaloLandedImport | null {
  if (!value || typeof value !== "object") return null;
  const root = value as Record<string, unknown>;
  const analysis = parseHaloAnalysis({ analysis: root.analysis });
  const spread = parseHaloDealSpread(root.spread);
  const facts = parseHaloFacts({ facts: root.facts });
  if (!analysis || !spread || !facts) return null;
  return { analysis, spread, facts };
}

export function figureLabel(amount: number | null, source: string | null): string {
  if (amount == null) return source || "Not in the documents";
  const body = Math.abs(Math.round(amount)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${amount < 0 ? "-" : ""}$${body}${source ? ` · ${source}` : ""}`;
}
