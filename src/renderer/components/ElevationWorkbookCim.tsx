import { useCallback, useEffect, useMemo, useState } from "react";
import {
  formatMoney,
  type ElevationCimSection,
  type ElevationEngagementDetail,
  type ElevationDocument,
  type ElevationDocumentReview,
  type ElevationHaloSkillId,
  type ElevationImportFileResult,
  type ElevationImportPreview,
  type ElevationStatementType,
  type ElevationWorkbookBundle,
  type ElevationWorkspaceConfig,
  type CimSectionStatus,
} from "../../shared/elevation";
import type { ElevationHaloLaunch } from "./ElevationHaloPanel";
import { CHOOSE_DRIVE_FOLDER, elevationDriveAction } from "../elevation-drive-action";
import { ElevationDrivePicker, type ElevationDriveFile } from "./ElevationDrivePicker";
import { classifyImportedDocument, isGenericPeriodLabel, routeHaloImport } from "../../elevation/financial-document";
import {
  WORKBOOK_LINE_TARGETS,
  buildFinancialExtractionPrompt,
  parseHaloSpreadJson,
  reviewFromHaloPayload,
} from "../../shared/halo-spread";
import type { ElevationHaloSpreadApplyResult } from "../../shared/elevation";
import { ElevationDocumentReviewPanel } from "./ElevationDocumentReviewPanel";
import { ElevationWorkbookPages } from "./ElevationWorkbookPages";
import type { WorkbookPagesSnapshot } from "../../elevation/web-workbook/types";

type SpreadSummaryView = ElevationHaloSpreadApplyResult["summary"] & { haloFailed?: string; manualFallback?: boolean };

type SubView = "workbook" | "cim";

function workbookSaveNotice(workbook: ElevationWorkbookBundle["workbook"], action = "Saved"): string {
  if (workbook.syncMessage) return workbook.syncMessage;
  if (workbook.syncPending) {
    return action === "Saved"
      ? "Desk copy saved locally. Remote save is pending, and the web workbook was not updated."
      : `${action} on this desk. Remote save is pending, and the web workbook was not updated.`;
  }
  if (workbook.sharedWorkbookSynced === false) {
    return action === "Saved"
      ? "Saved on this desk. The web workbook was not updated."
      : `${action} on this desk. The web workbook was not updated.`;
  }
  return action === "Saved" ? "Saved to workbook." : `${action} to workbook.`;
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function formatRatio(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}x`;
}

function winPath(...parts: string[]): string {
  return parts
    .map((part) => part.replace(/[\\/]+$/g, "").replace(/^[\\/]+/g, ""))
    .filter(Boolean)
    .join("\\");
}

function resolvedIncomeValue(
  bundle: ElevationWorkbookBundle,
  lineKey: string,
  periodId: string,
): number | null {
  const stored = bundle.workbook.cells.income?.[lineKey]?.[periodId] ?? null;
  if (stored !== null) return stored;
  const metrics = bundle.metrics.find((row) => row.periodId === periodId);
  if (!metrics) return null;
  if (lineKey === "gross_profit") return metrics.grossProfit;
  if (lineKey === "net_income") return metrics.netIncome;
  if (lineKey === "ebitda") return metrics.ebitda;
  return null;
}

function resolvedStatementValue(
  bundle: ElevationWorkbookBundle,
  statement: ElevationStatementType,
  lineKey: string,
  periodId: string,
): number | null {
  if (statement === "income") return resolvedIncomeValue(bundle, lineKey, periodId);
  const stored = bundle.workbook.cells[statement]?.[lineKey]?.[periodId] ?? null;
  return stored;
}

export function ElevationWorkbookCim({
  detail,
  config,
  onNotice,
  onAskHalo,
  pendingPreviews,
  pendingPreview,
  onPendingPreviewConsumed,
  onImportResults,
}: {
  detail: ElevationEngagementDetail;
  config: ElevationWorkspaceConfig;
  onNotice: (message: string) => void;
  onOpenSettings: () => void;
  onAskHalo?: (launch: ElevationHaloLaunch) => void;
  pendingPreviews?: ElevationImportPreview[] | null;
  pendingPreview?: ElevationImportPreview | null;
  onPendingPreviewConsumed?: () => void;
  onImportResults?: (results: ElevationImportFileResult[]) => void;
}) {
  const api = window.hermesDesk.elevation;
  const [subView, setSubView] = useState<SubView>("workbook");
  const [statement, setStatement] = useState<ElevationStatementType>("income");
  const [bundle, setBundle] = useState<ElevationWorkbookBundle | null>(null);
  const [cimSections, setCimSections] = useState<ElevationCimSection[]>([]);
  const [activeCimId, setActiveCimId] = useState<string>("");
  const [importPreview, setImportPreview] = useState<ElevationImportPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadAfterExport, setUploadAfterExport] = useState(false);
  const [spreading, setSpreading] = useState(false);
  const [spreadSummaries, setSpreadSummaries] = useState<SpreadSummaryView[]>([]);
  const [documentReviews, setDocumentReviews] = useState<ElevationDocumentReview[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [driveFiles, setDriveFiles] = useState<ElevationDriveFile[]>([]);
  const [driveQuery, setDriveQuery] = useState("");
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [pages, setPages] = useState<WorkbookPagesSnapshot | null>(null);
  const [pagesError, setPagesError] = useState<string | null>(null);

  function applyBundle(next: ElevationWorkbookBundle) {
    setBundle(next);
    if (next.pages) setPages(next.pages);
    setPagesError(next.pagesError ?? null);
  }

  const reload = useCallback(() => {
    if (!api) return;
    setLoading(true);
    void Promise.all([api.workbookLoad(detail.id), api.cimLoad(detail.id)]).then(([workbook, cim]) => {
      if (workbook.ok) {
        setBundle(workbook.data);
        setPages(workbook.data.pages ?? null);
        setPagesError(workbook.data.pagesError ?? null);
        setError(null);
      } else {
        setBundle(null);
        setError(workbook.message);
      }
      if (cim.ok) {
        setCimSections(cim.data);
        setActiveCimId((prev) => prev || cim.data[0]?.id || "");
      }
      setLoading(false);
    });
  }, [api, detail.id]);

  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    const queue = pendingPreviews?.length ? pendingPreviews : pendingPreview ? [pendingPreview] : [];
    if (!queue.length || loading) return;
    void processImportQueue(queue).finally(() => onPendingPreviewConsumed?.());
    // Spread once when Command Center hands off chosen files.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPreviews, pendingPreview, loading]);

  async function loadDriveFiles(query: string) {
    if (!api) return;
    setDriveLoading(true);
    setDriveError(null);
    const listed = await api.listGdriveFiles(query);
    setDriveLoading(false);
    if (!listed.ok) {
      setDriveError(listed.message);
      setDriveFiles([]);
      return;
    }
    setDriveFiles(listed.data);
  }

  function startDriveImport() {
    void api?.gdriveStatus().then((status) => {
      const action = elevationDriveAction(status);
      if (action.kind === "setup") {
        void window.hermesDesk.openSettings("drives");
        onNotice(CHOOSE_DRIVE_FOLDER);
        return;
      }
      if (action.kind === "folder") {
        void api?.workbookImportGdriveFolderFiles(detail.id).then(async (result) => {
          if (!result.ok) {
            onNotice(result.message === "No file was selected." ? "Cancelled" : result.message);
            return;
          }
          await processImportQueue(result.data);
        });
        return;
      }
      setDrivePickerOpen(true);
      setDriveQuery("");
      void loadDriveFiles("");
    });
  }

  const periods = useMemo(
    () => (bundle ? [...bundle.workbook.periods].sort((a, b) => a.sortOrder - b.sortOrder) : []),
    [bundle],
  );

  const lineDefs = useMemo(() => {
    if (!bundle) return [];
    const keys: Record<ElevationStatementType, Array<{ key: string; label: string; editable: boolean }>> = {
      income: [
        { key: "revenue", label: "Revenue", editable: true },
        { key: "cogs", label: "COGS", editable: true },
        { key: "gross_profit", label: "Gross profit", editable: false },
        { key: "operating_expenses", label: "Operating expenses", editable: true },
        { key: "ebitda", label: "EBITDA", editable: true },
        { key: "depreciation", label: "Depreciation", editable: true },
        { key: "interest", label: "Interest", editable: true },
        { key: "taxes", label: "Taxes", editable: true },
        { key: "owner_compensation", label: "Owner compensation", editable: true },
        { key: "net_income", label: "Net income", editable: true },
      ],
      balance: [
        { key: "current_assets", label: "Current assets", editable: true },
        { key: "current_liabilities", label: "Current liabilities", editable: true },
        { key: "working_capital", label: "Working capital", editable: false },
        { key: "total_debt", label: "Total debt", editable: true },
        { key: "cash", label: "Cash", editable: true },
      ],
      cashflow: [
        { key: "cfo", label: "Cash from operations", editable: true },
        { key: "capex", label: "CapEx", editable: true },
        { key: "fcf", label: "Free cash flow", editable: false },
      ],
      debt: [
        { key: "principal", label: "Principal", editable: true },
        { key: "interest", label: "Interest", editable: true },
        { key: "total_debt_service", label: "Total debt service", editable: false },
      ],
      addbacks: [],
    };
    const known = new Set(keys[statement].map((row) => row.key));
    const extra = Object.keys(bundle.workbook.cells[statement] ?? {})
      .filter((key) => !known.has(key))
      .map((key) => ({ key, label: key.replace(/_/g, " "), editable: true }));
    return [...keys[statement], ...extra];
  }, [bundle, statement]);

  function saveCell(lineKey: string, periodId: string, raw: string) {
    if (!api || !bundle) return;
    if (pages && bundle.workbook.locked !== false) {
      onNotice("This page is locked. Turn on editing to change amounts, statuses, file assignments, or company switches.");
      return;
    }
    const cleaned = raw.trim().replace(/[$,]/g, "");
    const value = cleaned === "" ? null : Number(cleaned);
    if (cleaned !== "" && !Number.isFinite(value)) return;
    void api.workbookSaveCell(detail.id, statement, lineKey, periodId, value).then((result) => {
      if (!result.ok) { onNotice(result.message); return; }
      applyBundle(result.data);
      if (result.data.pages) setPages(result.data.pages);
      onNotice(workbookSaveNotice(result.data.workbook));
    });
  }

  const activeCim = cimSections.find((row) => row.id === activeCimId) ?? cimSections[0];

  function launchHalo(skillId: ElevationHaloSkillId, extra?: Partial<ElevationHaloLaunch>) {
    onAskHalo?.({ skillId, returnToTab: "workbook", autoRun: true, ...extra });
  }

  function filingFolder(preview: ElevationImportPreview): string {
    return /appraisal/i.test(preview.sourceName) ? "Appraisals" : "Halo filed documents";
  }

  async function fileNonFinancialDocument(preview: ElevationImportPreview): Promise<ElevationDocument | null> {
    if (!api?.fileImportedDocument) return null;
    const filed = await api.fileImportedDocument(detail.id, preview, filingFolder(preview));
    if (!filed.ok) {
      onNotice(filed.message);
      return null;
    }
    return filed.data;
  }

  async function saveNonFinancialReview(
    preview: ElevationImportPreview,
    filed: ElevationDocument | null,
    payload: ReturnType<typeof reviewFromHaloPayload>,
    brain: string,
  ): Promise<ElevationDocumentReview> {
    const review: ElevationDocumentReview = {
      id: `review-${Date.now().toString(36)}-${preview.sourceName.replace(/[^a-zA-Z0-9]+/g, "").slice(0, 24)}`,
      engagementId: detail.id,
      documentId: filed?.id ?? null,
      documentName: filed?.name ?? preview.sourceName,
      folder: filed?.folder ?? filingFolder(preview),
      documentType: payload.documentType,
      summary: payload.summary,
      facts: payload.facts,
      issues: payload.issues,
      brain,
      createdAt: new Date().toISOString(),
    };
    if (api?.saveDocumentReview) {
      const saved = await api.saveDocumentReview(detail.id, review);
      if (saved.ok) return saved.data;
    }
    return review;
  }

  async function processImportQueue(queue: ElevationImportPreview[]) {
    setSpreadSummaries([]);
    setDocumentReviews([]);
    const results: ElevationImportFileResult[] = [];
    for (const preview of queue) {
      const item = await spreadImportedDocument(preview);
      if (item) results.push(item);
    }
    if (results.length) onImportResults?.(results);
    const nonFinancial = results.filter((row) => row.kind === "non-financial").length;
    const financial = results.filter((row) => row.kind === "financial").length;
    const needsReview = results.filter((row) => row.kind === "needs-review").length;
    if (needsReview) {
      onNotice(`Halo could not map ${needsReview} file${needsReview === 1 ? "" : "s"}. Review ${needsReview === 1 ? "it" : "them"} in the workbook and map the rows.`);
    } else if (nonFinancial && financial) {
      onNotice(`Halo reviewed ${results.length} files. Open Documents for each non-financial summary, and the workbook for the financial spreads.`);
    } else if (nonFinancial) {
      onNotice(`Halo reviewed ${nonFinancial} non-financial document${nonFinancial === 1 ? "" : "s"}. Open Documents to review the summaries.`);
    }
  }

  function flagUnreadDocument(preview: ElevationImportPreview, reason: string, brain: string): ElevationImportFileResult {
    setSpreadSummaries((current) => [...current, {
      countsByStatement: {},
      periods: preview.periodLabels,
      flagged: [],
      skipped: [],
      brain,
      appliedCount: 0,
      haloFailed: reason,
      manualFallback: false,
    }]);
    setManualOpen(true);
    setImportPreview(preview);
    onNotice(reason);
    return { sourceName: preview.sourceName, kind: "needs-review", appliedCount: 0, periods: preview.periodLabels, brain };
  }

  async function spreadImportedDocument(preview: ElevationImportPreview): Promise<ElevationImportFileResult | null> {
    if (!api) return null;
    setImportPreview(preview);
    setManualOpen(false);
    const classified = classifyImportedDocument(preview);
    setSpreading(true);
    const requestId = `${Date.now().toString(36)}-spread`;
    const workbook = bundle?.workbook;
    const result = await api.haloRun(detail.id, {
      requestId,
      skillId: "financial-extraction",
      importPreview: preview,
      customPrompt: buildFinancialExtractionPrompt({
        sourceName: preview.sourceName,
        periodLabels: preview.periodLabels,
        rows: preview.rows,
        rawText: preview.rawText || preview.pdfTextSample,
        reviewNote: preview.reviewNote,
        heldFigures: preview.heldFigures,
        sourcePath: preview.sourcePath,
        handwritten: preview.handwritten,
        workbook: {
          periods: workbook?.periods ?? [],
          cells: workbook?.cells ?? {},
          addBacks: workbook?.addBacks ?? [],
        },
      }),
    });
    setSpreading(false);
    const brain = result.ok ? (result.brainLabel || result.provider) : "";
    if (!result.ok) {
      if (classified.kind === "non-financial") {
        const filed = await fileNonFinancialDocument(preview);
        const review = await saveNonFinancialReview(preview, filed, {
          documentType: /appraisal/i.test(preview.sourceName) ? "Appraisal" : "Non-financial document",
          summary: classified.reason,
          facts: [],
          issues: [{ label: "Halo review", detail: result.message }],
        }, brain);
        setDocumentReviews((current) => [review, ...current.filter((row) => row.id !== review.id)]);
        setImportPreview(null);
        return { sourceName: preview.sourceName, kind: "non-financial", review };
      }
      return flagUnreadDocument(preview, result.message, brain);
    }
    const parsed = parseHaloSpreadJson(result.text);
    if (!parsed.ok) {
      if (classified.kind === "non-financial") {
        const filed = await fileNonFinancialDocument(preview);
        const review = await saveNonFinancialReview(preview, filed, {
          documentType: /appraisal/i.test(preview.sourceName) ? "Appraisal" : "Non-financial document",
          summary: classified.reason,
          facts: [],
          issues: [{ label: "Halo review", detail: parsed.message }],
        }, brain);
        setDocumentReviews((current) => [review, ...current.filter((row) => row.id !== review.id)]);
        setImportPreview(null);
        return { sourceName: preview.sourceName, kind: "non-financial", review };
      }
      return flagUnreadDocument(preview, parsed.message, brain);
    }
    const routed = routeHaloImport({
      classifiedKind: classified.kind,
      documentKind: parsed.payload.documentKind,
      rowCount: parsed.payload.rows.length,
    });
    if (routed.route === "non-financial") {
      const filed = await fileNonFinancialDocument(preview);
      const review = await saveNonFinancialReview(
        preview,
        filed,
        reviewFromHaloPayload(parsed.payload, { sourceName: preview.sourceName, reason: classified.reason }),
        brain,
      );
      setDocumentReviews((current) => [review, ...current.filter((row) => row.documentName !== review.documentName)]);
      setImportPreview(null);
      setManualOpen(false);
      onNotice(filed ? `Halo summarized ${preview.sourceName} and filed it in ${filed.folder}.` : `Halo summarized ${preview.sourceName}.`);
      return { sourceName: preview.sourceName, kind: "non-financial", review };
    }
    if (routed.route === "needs-review") {
      return flagUnreadDocument(preview, routed.reason, brain);
    }
    const applied = await api.workbookApplyHaloSpread(detail.id, parsed.payload, brain, preview.sourceName);
    if (!applied.ok) {
      setSpreadSummaries((current) => [...current, {
        countsByStatement: {},
        periods: preview.periodLabels,
        flagged: parsed.payload.rows.filter((row) => row.confidence !== "high"),
        skipped: parsed.payload.skipped,
        brain,
        appliedCount: 0,
        haloFailed: applied.message,
      }]);
      setManualOpen(true);
      onNotice(applied.message);
      return { sourceName: preview.sourceName, kind: "financial", appliedCount: 0, periods: preview.periodLabels, brain };
    }
    applyBundle(applied.data.bundle);
    setSpreadSummaries((current) => [...current, applied.data.summary]);
    setImportPreview(preview);
    onNotice(applied.data.bundle.workbook.syncPending || applied.data.bundle.workbook.sharedWorkbookSynced === false
      ? (applied.data.bundle.workbook.syncMessage
        ?? (applied.data.bundle.workbook.syncPending
          ? "Halo spread the document into the desk workbook for review. Remote save is pending, and the web workbook was not updated."
          : "Halo spread the document into the desk workbook for review. The web workbook was not updated."))
      : "Halo spread the document into the workbook. Review the summary above the grid.");
    return {
      sourceName: preview.sourceName,
      kind: "financial",
      appliedCount: applied.data.summary.appliedCount,
      periods: applied.data.summary.periods,
      brain,
    };
  }

  if (loading) return <p className="meta">Loading workbook & CIM…</p>;
  if (error && !bundle) {
    return (
      <div className="elevation-error" role="alert">
        <p>{error}</p>
        <button className="text-btn primary" type="button" onClick={reload}>Retry</button>
      </div>
    );
  }

  return (
    <div className="elevation-workbook-cim">
      <nav className="elevation-subtabs" aria-label="Workbook views">
        <button type="button" className={subView === "workbook" ? "on" : ""} onClick={() => setSubView("workbook")}>Financial Workbook</button>
        <button type="button" className={subView === "cim" ? "on" : ""} onClick={() => setSubView("cim")}>CIM Builder</button>
      </nav>
      {bundle?.workbook.syncPending && (
        <p className="elevation-workbook-status" role="status">
          {bundle.workbook.syncMessage ?? "Desk copy saved locally. Remote save is pending, and the web workbook was not updated."} Cached under %APPDATA%\My Bot\elevation\workbooks
        </p>
      )}
      {!bundle?.workbook.syncPending && bundle?.workbook.sharedWorkbookSynced === false && (
        <p className="elevation-workbook-status" role="status">{bundle.workbook.syncMessage ?? "Saved on this desk. The web workbook was not updated."}</p>
      )}
      {bundle && (
        <div className="elevation-workbook-sync" role="group" aria-label="Shared workbook sync">
          <p className="elevation-workbook-status">
            {bundle.workbook.locked === false ? "Shared workbook is in edit mode." : "Shared workbook is locked."}
          </p>
          <button className="text-btn" type="button" onClick={() => {
            void api?.workbookSetLock(detail.id, bundle.workbook.locked === false).then((result) => {
              if (!result.ok) { onNotice(result.message); return; }
              applyBundle(result.data);
              onNotice(result.data.workbook.locked === false ? "Shared workbook unlocked." : "Shared workbook locked.");
            });
          }}>{bundle.workbook.locked === false ? "Lock workbook" : "Unlock workbook"}</button>
          {bundle.workbook.syncConflict && (
            <>
              {bundle.workbook.locked !== false && (
                <p className="elevation-workbook-status">Unlock the workbook before keeping desk figures.</p>
              )}
              <button
                className="text-btn primary"
                type="button"
                disabled={bundle.workbook.locked !== false}
                onClick={() => {
                  void api?.workbookKeepDeskFigures(detail.id).then((result) => {
                    if (!result.ok) { onNotice(result.message); return; }
                    applyBundle(result.data);
                    onNotice(workbookSaveNotice(result.data.workbook, "Desk figures kept"));
                  });
                }}
              >Keep desk figures</button>
              <button className="text-btn" type="button" onClick={() => {
                void api?.workbookUseWebFigures(detail.id).then((result) => {
                  if (!result.ok) { onNotice(result.message); return; }
                  applyBundle(result.data);
                  onNotice("Loaded the newer web workbook figures.");
                });
              }}>Use web figures</button>
            </>
          )}
          {bundle.workbook.needsCompanyChoice && (
            <div className="elevation-workbook-companies" role="group" aria-label="Import company">
              <p className="elevation-workbook-status">Choose the company this document belongs to. A combined total is not written onto one company.</p>
              {(bundle.workbook.companies ?? []).filter((row) => row.included && row.kind !== "real_estate").map((row) => (
                <button
                  key={row.id}
                  className="text-btn"
                  type="button"
                  onClick={() => {
                    void api?.workbookChooseImportCompany(detail.id, row.id).then((result) => {
                      if (!result.ok) { onNotice(result.message); return; }
                      applyBundle(result.data);
                      onNotice(workbookSaveNotice(result.data.workbook, "Company figures saved"));
                    });
                  }}
                >{row.name}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {periods.some((period) => isGenericPeriodLabel(period.label)) && (
        <p className="meta">These columns still use generic names from an older import. Import the financial statement again so Halo can place the real years.</p>
      )}
      {drivePickerOpen && (
        <ElevationDrivePicker
          files={driveFiles}
          loading={driveLoading}
          error={driveError}
          query={driveQuery}
          onQuery={(value) => {
            setDriveQuery(value);
            void loadDriveFiles(value);
          }}
          onCancel={() => setDrivePickerOpen(false)}
          onPick={(files) => {
            setDrivePickerOpen(false);
            void (async () => {
              const previews: ElevationImportPreview[] = [];
              for (const file of files) {
                const result = await api?.workbookImportFromGdrive(detail.id, file.id);
                if (!result?.ok) { onNotice(result?.message ?? "Could not import the Drive file."); continue; }
                previews.push(result.data);
              }
              if (previews.length) await processImportQueue(previews);
            })();
          }}
        />
      )}
      {subView === "workbook" && pagesError ? (
        <div className="elevation-error" role="alert">
          <p>{pagesError}</p>
          <button className="text-btn primary" type="button" onClick={reload}>Retry</button>
        </div>
      ) : null}
      {subView === "workbook" && pages && !pagesError ? (
        <ElevationWorkbookPages
          snapshot={pages}
          onNotice={onNotice}
          onReload={(next) => {
            setPages(next);
            setPagesError(null);
            setBundle((current) => current ? { ...current, pages: next, pagesError: undefined, workbook: { ...current.workbook, locked: next.lock.locked } } : current);
          }}
        />
      ) : null}
      {subView === "workbook" ? (
        <section className="elevation-panel">
          <div className="elevation-toolbar">
            <button className="text-btn primary" type="button" onClick={() => {
              void api?.workbookImportLocalFiles(detail.id).then(async (result) => {
                if (!result.ok) { onNotice(result.message); return; }
                await processImportQueue(result.data);
              });
            }}>Import from C:\</button>
            <button className="text-btn" type="button" onClick={startDriveImport}>Import from Elevation Google Drive</button>
            {!pages && !pagesError ? (
            <select aria-label="Statement" value={statement} onChange={(event) => setStatement(event.target.value as ElevationStatementType)}>
              <option value="income">Income statement</option>
              <option value="balance">Balance sheet</option>
              <option value="cashflow">Cash flow</option>
              <option value="debt">Debt schedule</option>
            </select>
            ) : null}
            <label className="meta elevation-inline-check">
              <input type="checkbox" checked={uploadAfterExport} onChange={(event) => setUploadAfterExport(event.target.checked)} />
              Also upload to Deal Room
            </label>
            <button className="text-btn" type="button" onClick={() => {
              void api?.workbookExport(detail.id, { format: "xlsx", uploadToDocuments: uploadAfterExport }).then((result) => {
                if (!result.ok) { onNotice(result.message); return; }
                onNotice(`Exported to ${result.data.filePath}`);
              });
            }}>Export Excel</button>
            <button className="text-btn" type="button" onClick={() => {
              void api?.workbookExport(detail.id, { format: "csv", uploadToDocuments: uploadAfterExport }).then((result) => {
                if (!result.ok) { onNotice(result.message); return; }
                onNotice(`Exported to ${result.data.filePath}`);
              });
            }}>Export CSV</button>
            <button className="text-btn elevation-halo-shortcut" type="button" onClick={() => launchHalo("sde-ebitda-review", { returnToTab: "workbook", autoRun: true })}>
              Review spreads with Halo
            </button>
            {importPreview?.pdfStatus === "ocr" && (
              <p className="meta">This file was read with OCR. Halo maps the figures and holds anything uncertain.</p>
            )}
          </div>
          <p className="meta">Deal folder · {winPath(config.localWorkingFolder, detail.name, "Exports")}</p>
          {spreading && <p className="elevation-halo-spread-progress" role="status">Halo is identifying and reviewing your document…</p>}
          {documentReviews.length > 0 && (
            <ElevationDocumentReviewPanel reviews={documentReviews} />
          )}
          {spreadSummaries.map((summary, index) => (
            <HaloSpreadSummaryPanel
              key={`spread-${index}-${summary.brain}-${summary.appliedCount}`}
              summary={summary}
              onUndo={() => {
                void api?.workbookUndoImport(detail.id).then((result) => {
                  if (!result.ok) { onNotice(result.message); return; }
                  applyBundle(result.data);
                  setSpreadSummaries([]);
                  setImportPreview(null);
                  onNotice(result.data.workbook.sharedWorkbookSynced === false
                    ? "Import undone on this desk. The web workbook was not updated."
                    : "Import undone. The workbook is restored.");
                });
              }}
            />
          ))}
          {!pages && !pagesError ? (
            <>
          <div className="elevation-fin-table-wrap">
          <table className="elevation-table elevation-fin-table">
            <thead>
              <tr>
                <th>Line item</th>
                {periods.map((period) => <th key={period.id}>{period.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {lineDefs.map((line) => (
                <tr key={line.key}>
                  <td>{line.label}</td>
                  {periods.map((period) => {
                    const value = bundle ? resolvedStatementValue(bundle, statement, line.key, period.id) : null;
                    const canEdit = line.editable && bundle?.workbook.locked !== true;
                    return (
                      <td key={period.id}>
                        {canEdit ? (
                          <input
                            key={`${line.key}-${period.id}-${value ?? "empty"}`}
                            className="elevation-fin-input"
                            defaultValue={value === null ? "" : String(value)}
                            onBlur={(event) => saveCell(line.key, period.id, event.target.value)}
                          />
                        ) : (
                          <span className="elevation-fin-figure">{line.editable ? (value === null ? "" : String(value)) : formatMoney(value)}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <h3>Derived metrics</h3>
          <table className="elevation-table elevation-fin-table">
            <thead>
              <tr>
                <th>Period</th><th>Rev growth</th><th>Gross margin</th><th>EBITDA</th><th>Adj. EBITDA</th><th>SDE</th><th>DSCR</th><th>Valuation range</th>
              </tr>
            </thead>
            <tbody>
              {bundle?.metrics.map((row) => {
                const period = periods.find((p) => p.id === row.periodId)?.label ?? row.periodId;
                const range = row.valuationLow !== null && row.valuationHigh !== null
                  ? `${formatMoney(row.valuationLow)} – ${formatMoney(row.valuationHigh)}`
                  : "—";
                return (
                  <tr key={row.periodId}>
                    <td>{period}</td>
                    <td>{formatPct(row.revenueGrowthPct)}</td>
                    <td>{formatPct(row.grossMarginPct)}</td>
                    <td>{formatMoney(row.ebitda)}</td>
                    <td>{formatMoney(row.adjustedEbitda)}</td>
                    <td>{formatMoney(row.sde)}</td>
                    <td>{formatRatio(row.dscr)}</td>
                    <td>{range}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
            </>
          ) : null}
          {importPreview && (
            <details className="elevation-manual-mapping" open={manualOpen} onToggle={(event) => setManualOpen((event.target as HTMLDetailsElement).open)}>
              <summary>Manual row mapping</summary>
              <ImportPreviewPanel
                preview={importPreview}
                onMapping={(mappings) => setImportPreview({ ...importPreview, mappings })}
                onCancel={() => { setImportPreview(null); setManualOpen(false); }}
                onApply={() => {
                  void api?.workbookApplyImport(detail.id, importPreview).then((result) => {
                    if (!result.ok) { onNotice(result.message); return; }
                    applyBundle(result.data);
                    setImportPreview(null);
                    onNotice(workbookSaveNotice(result.data.workbook, "Import applied"));
                  });
                }}
              />
            </details>
          )}
        </section>
      ) : (
        <div className="elevation-split">
          <section className="elevation-panel">
            <div className="elevation-toolbar">
              <button className="text-btn" type="button" onClick={() => {
                void api?.cimInsertFinancialSummary(detail.id, activeCim?.id ?? "").then((result) => {
                  if (!result.ok) { onNotice(result.message); return; }
                  setCimSections(result.data);
                  onNotice("Financial summary inserted.");
                });
              }}>Insert Financial Summary from Workbook</button>
              <button
                className="text-btn elevation-halo-shortcut"
                type="button"
                disabled={!activeCim}
                onClick={() => launchHalo("cim-section-draft", { cimSectionId: activeCim?.id })}
              >
                Draft section with Halo
              </button>
              <button className="text-btn" type="button" onClick={() => {
                void api?.cimExport(detail.id, { format: "docx", uploadToDocuments: uploadAfterExport }).then((result) => {
                  if (!result.ok) { onNotice(result.message); return; }
                  onNotice(`CIM DOCX saved to ${result.data.filePath}`);
                });
              }}>Export DOCX</button>
              <button className="text-btn" type="button" onClick={() => {
                void api?.cimExport(detail.id, { format: "pdf", uploadToDocuments: uploadAfterExport }).then((result) => {
                  if (!result.ok) { onNotice(result.message); return; }
                  onNotice(`CIM PDF saved to ${result.data.filePath}`);
                  void api?.openLocalFile(result.data.filePath);
                });
              }}>Export PDF</button>
            </div>
            <ul className="elevation-list">
              {[...cimSections].sort((a, b) => a.sortOrder - b.sortOrder).map((section) => (
                <li key={section.id}>
                  <button className="text-btn" type="button" onClick={() => setActiveCimId(section.id)}>{section.title}</button>
                  <span className="elevation-pill">{section.status}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="elevation-panel">
            {activeCim ? (
              <>
                <label className="elevation-field">Title
                  <input value={activeCim.title} onChange={(event) => {
                    const next = { ...activeCim, title: event.target.value };
                    setCimSections((rows) => rows.map((row) => (row.id === next.id ? next : row)));
                  }} />
                </label>
                <label className="elevation-field">Status
                  <select value={activeCim.status} onChange={(event) => {
                    const next = { ...activeCim, status: event.target.value as CimSectionStatus };
                    setCimSections((rows) => rows.map((row) => (row.id === next.id ? next : row)));
                  }}>
                    <option value="draft">draft</option>
                    <option value="review">review</option>
                    <option value="approved">approved</option>
                  </select>
                </label>
                <label className="elevation-field">Body (Markdown)
                  <textarea rows={16} value={activeCim.bodyMarkdown} onChange={(event) => {
                    const next = { ...activeCim, bodyMarkdown: event.target.value };
                    setCimSections((rows) => rows.map((row) => (row.id === next.id ? next : row)));
                  }} />
                </label>
                <button className="text-btn primary" type="button" onClick={() => {
                  void api?.cimSaveSection(detail.id, activeCim).then((result) => {
                    if (!result.ok) { onNotice(result.message); return; }
                    setCimSections(result.data);
                    onNotice("CIM section saved.");
                  });
                }}>Save section</button>
              </>
            ) : <p className="meta">No CIM sections yet.</p>}
          </section>
        </div>
      )}
    </div>
  );
}

function HaloSpreadSummaryPanel({
  summary,
  onUndo,
}: {
  summary: SpreadSummaryView;
  onUndo: () => void;
}) {
  const statements = Object.entries(summary.countsByStatement);
  return (
    <section className="elevation-halo-spread-summary" aria-label="Halo Spread Summary — Review & Edit">
      <h3>Halo Spread Summary — Review & Edit</h3>
      {summary.haloFailed ? <p className="elevation-error" role="alert">{summary.haloFailed}{summary.manualFallback === false ? "" : " Use Manual row mapping below if you want to place the rows yourself."}</p> : null}
      <p>Halo populated {summary.appliedCount} cell(s){summary.brain ? ` · brain ${summary.brain}` : ""}.</p>
      <p>Periods: {summary.periods.length ? summary.periods.join(", ") : "none detected"}</p>
      <ul>
        {statements.map(([statement, count]) => (
          <li key={statement}>{statement}: {count}</li>
        ))}
        {statements.length === 0 && <li>No statement counts yet.</li>}
      </ul>
      {summary.flagged.length > 0 && (
        <>
          <h4>Review medium or low confidence items</h4>
          <ul>
            {summary.flagged.map((row, index) => (
              <li key={`${row.lineKey}-${row.period}-${index}`}>
                {row.label} · {row.period} · {row.value} · {row.confidence}{row.note ? ` · ${row.note}` : ""}
              </li>
            ))}
          </ul>
        </>
      )}
      {summary.skipped.length > 0 && (
        <>
          <h4>Skipped or unmapped rows</h4>
          <ul>
            {summary.skipped.map((row, index) => (
              <li key={`${row.label}-${index}`}>{row.label}{row.reason ? ` · ${row.reason}` : ""}</li>
            ))}
          </ul>
        </>
      )}
      {summary.appliedCount > 0 ? <button className="text-btn" type="button" onClick={onUndo}>Undo import</button> : null}
    </section>
  );
}

function ImportPreviewPanel({
  preview,
  onMapping,
  onCancel,
  onApply,
}: {
  preview: ElevationImportPreview;
  onMapping: (mappings: ElevationImportPreview["mappings"]) => void;
  onCancel: () => void;
  onApply: () => void;
}) {
  return (
    <div className="elevation-import-preview" role="region" aria-label="Import preview">
      <h3>Import preview · {preview.sourceName}</h3>
      {preview.pdfStatus === "ocr" && (
        <p className="meta">{preview.reviewNote || "Read with OCR. Confirm any held figures against the scan."}</p>
      )}
      {preview.pdfStatus === "needs_ocr" && (
        <p className="elevation-error">OCR could not read this file clearly. Halo will still review it, and uncertain figures stay on hold.</p>
      )}
      {preview.heldFigures && preview.heldFigures.length > 0 && (
        <ul className="elevation-ocr-held">
          {preview.heldFigures.slice(0, 12).map((row, index) => (
            <li key={`${row.label}-${index}`}>{row.label}: {row.reason}</li>
          ))}
        </ul>
      )}
      <table className="elevation-table elevation-fin-table">
        <thead><tr><th>Source row</th><th>Extracted values</th><th>Map to statement / line</th><th>Use</th></tr></thead>
        <tbody>
          {preview.rows.map((row) => {
            const mapping = preview.mappings.find((item) => item.rowIndex === row.rowIndex);
            const selected = `${mapping?.statement ?? "income"}:${mapping?.lineKey ?? ""}`;
            return (
              <tr key={row.rowIndex}>
                <td>{row.label}</td>
                <td className="elevation-fin-figure">{row.values.map((value) => value.toLocaleString("en-US")).join(" · ") || "—"}</td>
                <td>
                  <select
                    aria-label={`Map ${row.label}`}
                    value={WORKBOOK_LINE_TARGETS.some((item) => `${item.statement}:${item.key}` === selected) ? selected : ""}
                    onChange={(event) => {
                      const [statement, lineKey] = event.target.value.split(":");
                      const mappings = preview.mappings.map((item) =>
                        item.rowIndex === row.rowIndex ? { ...item, statement: statement as ElevationStatementType, lineKey: lineKey ?? "" } : item);
                      onMapping(mappings);
                    }}
                  >
                    <option value="">Choose a workbook line</option>
                    {WORKBOOK_LINE_TARGETS.map((item) => (
                      <option key={`${item.statement}:${item.key}`} value={`${item.statement}:${item.key}`}>{item.label}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="checkbox"
                    checked={mapping?.enabled ?? false}
                    onChange={(event) => {
                      const mappings = preview.mappings.map((item) =>
                        item.rowIndex === row.rowIndex ? { ...item, enabled: event.target.checked } : item);
                      onMapping(mappings);
                    }}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="elevation-toolbar">
        <button className="text-btn primary" type="button" onClick={onApply}>Apply to spread</button>
        <button className="text-btn" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}