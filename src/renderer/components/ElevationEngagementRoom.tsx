import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ElevationWorkbookCim } from "./ElevationWorkbookCim";
import { ElevationDealPackage } from "./ElevationDealPackage";
import { ElevationHaloPanel, type ElevationHaloLaunch } from "./ElevationHaloPanel";
import { ElevationNdaPanel } from "./ElevationNdaPanel";
import { ElevationClientQuestions } from "./ElevationClientQuestions";
import { ELEVATION_DEAL_HUBS, dealHubForTab, type ElevationDealTab } from "../elevation-nav";
import type { WebOsEnvelopePanel, WebOsQuestionThread } from "../../shared/web-os-desktop";
import type { ElevationCimSection, ElevationDocumentReview, ElevationImportFileResult, ElevationImportPreview } from "../../shared/elevation";
import {
  ELEVATION_CLIENT_PORTAL_URL,
  formatMoney,
  type ElevationChecklistItem,
  type ElevationChecklistStatus,
  type ElevationContact,
  type ElevationDocument,
  type ElevationEngagementDetail,
  type ElevationPortalState,
  type ElevationWorkspaceConfig,
} from "../../shared/elevation";
import { CHOOSE_DRIVE_FOLDER, elevationDriveAction } from "../elevation-drive-action";
import { ElevationDrivePicker, type ElevationDriveFile } from "./ElevationDrivePicker";
import { ElevationDocumentReviewPanel } from "./ElevationDocumentReviewPanel";
import { ElevationDealLoans } from "./ElevationLoanSuite";
import { ElevationCitedFacts, ElevationDealAnalysis, ElevationDealSpread } from "./ElevationHaloAnalysis";
import { ElevationOwnership } from "./ElevationOwnership";
import { ElevationBuyers } from "./ElevationBuyers";
import { ElevationCollaborators } from "./ElevationCollaborators";
import {
  CLIENT_LINK_COPY,
  SEND_RESEND_HOLD_MS,
  clientLinkStatusLabel,
  formatClientLinkExpiry,
  looksLikeEmail,
  realContactName,
  sendButtonLabel,
  sendFailureMessage,
  sendingToCopy,
  sentToCopy,
  type ClientLinkSnapshot,
  type ClientLinkWebsiteCode,
  type PortalEmailRole,
} from "../../shared/client-link";

const EMPTY_WORKBOOK_PREVIEWS: ElevationImportPreview[] = [];

type DealTab = ElevationDealTab;

function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="elevation-error" role="alert">
      <p>{message}</p>
      <button className="text-btn primary" type="button" onClick={onRetry}>Retry</button>
    </div>
  );
}

function loadErrorCode(result: { code: string; websiteCode?: ClientLinkWebsiteCode | null }): ClientLinkWebsiteCode | string {
  return result.websiteCode ?? result.code;
}

function useDealLoad<T>(enabled: boolean, loader: () => Promise<{ ok: true; data: T } | { ok: false; code: string; websiteCode?: ClientLinkWebsiteCode | null; message: string; retryable: boolean }>, deps: unknown[]): {
  data: T | null;
  error: string | null;
  errorCode: ClientLinkWebsiteCode | string | null;
  reload: () => void;
  loading: boolean;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<ClientLinkWebsiteCode | string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setLoading(true);
    void loader().then((result) => {
      if (!live) return;
      if (result.ok) {
        setData(result.data);
        setError(null);
        setErrorCode(null);
      } else {
        setData(null);
        setError(result.message);
        setErrorCode(loadErrorCode(result));
      }
      setLoading(false);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, tick, ...deps]);
  return { data, error, errorCode, reload, loading };
}

export function ElevationEngagementRoom({
  detail,
  config,
  onBack,
  onOpenSettings,
  onRefreshDetail,
  onArchive,
  onRestore,
  onDelete,
  initialTab = "overview",
  tab: controlledTab,
  onTabChange,
  focusInvitationId = null,
  pendingWorkbookPreviews = EMPTY_WORKBOOK_PREVIEWS,
  pendingWorkbookPreview = null,
  onPendingWorkbookPreviewConsumed,
}: {
  detail: ElevationEngagementDetail;
  config: ElevationWorkspaceConfig;
  onBack: () => void;
  onOpenSettings: () => void;
  onRefreshDetail: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
  onDelete?: () => void;
  initialTab?: DealTab;
  tab?: DealTab;
  onTabChange?: (tab: DealTab) => void;
  focusInvitationId?: string | null;
  pendingWorkbookPreviews?: ElevationImportPreview[];
  pendingWorkbookPreview?: ElevationImportPreview | null;
  onPendingWorkbookPreviewConsumed?: () => void;
}) {
  const api = window.hermesDesk.elevation;
  const [internalTab, setInternalTab] = useState<DealTab>(initialTab);
  const tab = controlledTab ?? internalTab;
  const setTab = (next: DealTab) => {
    if (onTabChange) onTabChange(next);
    else setInternalTab(next);
  };
  const [notice, setNotice] = useState("");
  const [haloLaunch, setHaloLaunch] = useState<ElevationHaloLaunch | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [docFolder, setDocFolder] = useState("Advisor uploads");
  const [linkAction, setLinkAction] = useState<"create" | "replace" | null>(null);
  const [hiddenLink, setHiddenLink] = useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [driveFiles, setDriveFiles] = useState<ElevationDriveFile[]>([]);
  const [driveQuery, setDriveQuery] = useState("");
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [lastImportResults, setLastImportResults] = useState<ElevationImportFileResult[]>([]);
  const [focusDocumentId, setFocusDocumentId] = useState<string | null>(null);
  const liveDealId = useRef(detail.id);
  const linkActionLock = useRef(false);
  liveDealId.current = detail.id;
  useEffect(() => {
    liveDealId.current = detail.id;
    linkActionLock.current = false;
    setLinkAction(null);
    setHiddenLink(false);
    if (!controlledTab) setInternalTab(initialTab);
    return () => { liveDealId.current = ""; };
  }, [detail.id, initialTab, controlledTab]);
  const documents = useDealLoad(tab === "documents" || tab === "checklist", () => api?.documents(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const documentReviews = useDealLoad(tab === "documents", () => api?.documentReviews(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const checklist = useDealLoad(tab === "checklist", () => api?.checklist(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const contacts = useDealLoad(tab === "contacts" || tab === "portal", () => api?.contacts(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const portal = useDealLoad(tab === "portal", () => api?.portalState(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const envelopes = useDealLoad(tab === "portal", () => api?.listNdaEnvelopes(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const clientLink = useDealLoad(tab === "portal", () => api?.clientLink({ action: "get", dealId: detail.id }) ?? Promise.resolve({ ok: false, code: "error", websiteCode: null, message: "Unavailable", retryable: false }), [detail.id, tab]);
  const audit = useDealLoad(tab === "audit", () => api?.auditLog(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const gates = useDealLoad(tab === "approvals" || tab === "halo", () => api?.approvalGates() ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const cimForHalo = useDealLoad(tab === "halo", () => api?.cimLoad(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const questions = useDealLoad(tab === "questions", () => api?.listQuestions(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const intake = useDealLoad(tab === "overview", () => api?.sellerIntake(detail.id) ?? Promise.resolve({ ok: false, code: "error", message: "Unavailable", retryable: false }), [detail.id, tab]);
  const hub = dealHubForTab(tab);
  const hubMeta = ELEVATION_DEAL_HUBS.find((item) => item.id === hub);

  const savedFolder = `${config.localWorkingFolder}\\${detail.name}`;

  function renderTab(): ReactNode {
    if (tab === "overview") {
      return (
        <section className="elevation-panel">
          <p>{detail.summary || "No summary yet."}</p>
          <p className="meta">Stage · {detail.stage}</p>
          <p className="meta">Value · {formatMoney(detail.value)}</p>
          <p className="meta">Client · {detail.clientName || "—"}</p>
          <p className="meta">Closing · {detail.closingDate || "Not set"} ({detail.closingStatus})</p>
          <p className="meta">Next · {detail.nextStep || "—"}</p>
          <SellerIntakeView intake={intake.data} loading={intake.loading} error={intake.error} onRetry={intake.reload} />
          <ElevationCitedFacts dealId={detail.id} />
        </section>
      );
    }
    if (tab === "analysis") {
      return <ElevationDealAnalysis dealId={detail.id} />;
    }
    if (tab === "spread") {
      return <ElevationDealSpread dealId={detail.id} />;
    }
    if (tab === "ownership") {
      return <ElevationOwnership dealId={detail.id} />;
    }
    if (tab === "collaborators") {
      return <ElevationCollaborators dealId={detail.id} />;
    }
    if (tab === "buyers") {
      return <ElevationBuyers dealId={detail.id} />;
    }
    if (tab === "loans") {
      return <ElevationDealLoans dealId={detail.id} />;
    }
    if (tab === "workbook") {
      return (
        <ElevationWorkbookCim
          detail={detail}
          config={config}
          onNotice={setNotice}
          onOpenSettings={onOpenSettings}
          pendingPreviews={pendingWorkbookPreviews}
          pendingPreview={pendingWorkbookPreview}
          onPendingPreviewConsumed={onPendingWorkbookPreviewConsumed}
          onImportResults={(results) => {
            setLastImportResults(results);
            if (results.some((row) => row.kind === "non-financial")) {
              setTab("documents");
            }
          }}
          onAskHalo={(launch) => {
            setHaloLaunch({ ...launch, returnToTab: "workbook" });
            setTab("halo");
          }}
        />
      );
    }
    if (tab === "package") {
      return (
        <ElevationDealPackage
          detail={detail}
          onNotice={setNotice}
          onOpenCim={() => setTab("workbook")}
        />
      );
    }
    if (tab === "halo") {
      return (
        <ElevationHaloPanel
          detail={detail}
          launch={haloLaunch}
          cimSections={cimForHalo.data ?? []}
          onNotice={setNotice}
          onBackToWorkbook={() => {
            setTab("workbook");
          }}
          onApplyCim={(sectionId, markdown) => {
            const section = (cimForHalo.data ?? []).find((row) => row.id === sectionId);
            if (!section || !api) return;
            const next: ElevationCimSection = {
              ...section,
              bodyMarkdown: section.bodyMarkdown.trim()
                ? `${section.bodyMarkdown.trim()}\n\n${markdown}`
                : markdown,
            };
            void api.cimSaveSection(detail.id, next).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              cimForHalo.reload();
              setNotice("Halo draft appended to CIM section.");
            });
          }}
        />
      );
    }
    if (tab === "documents") {
      return (
        <DocumentsTab
          rows={documents.data ?? []}
          loading={documents.loading}
          error={documents.error}
          reviews={(() => {
            const persisted = documentReviews.data ?? [];
            const fromBatch = lastImportResults.flatMap((row) => row.review ? [row.review] : []);
            return [...fromBatch, ...persisted.filter((row) => !fromBatch.some((item) => item.id === row.id || item.documentName === row.documentName))];
          })()}
          financialResults={lastImportResults.filter((row) => row.kind === "financial" || row.kind === "needs-review")}
          focusDocumentId={focusDocumentId}
          onOpenDocument={(review) => {
            setFocusDocumentId(review.documentId);
            const row = (documents.data ?? []).find((item) => item.id === review.documentId || item.name === review.documentName);
            if (row) {
              setFocusDocumentId(row.id);
              document.getElementById(`document-row-${row.id}`)?.scrollIntoView({ block: "nearest" });
            }
          }}
          onOpenWorkbook={() => setTab("workbook")}
          onRefresh={() => { documents.reload(); documentReviews.reload(); }}
          folder={docFolder}
          onFolder={setDocFolder}
          savedFolder={savedFolder}
          onUploadLocal={() => {
            void api?.uploadDocumentsFromLocal(detail.id, docFolder).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(`Uploaded ${result.data.length} file(s) to Supabase.`);
              documents.reload();
              checklist.reload();
            });
          }}
          onSaveLocal={(documentId) => {
            void api?.saveDocumentToLocal(detail.id, documentId).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(`Saved to ${result.data.file}`);
            });
          }}
          onGdrive={() => {
            void api?.gdriveStatus().then((status) => {
              const action = elevationDriveAction(status);
              if (action.kind === "setup") {
                void window.hermesDesk.openSettings("drives");
                setNotice(CHOOSE_DRIVE_FOLDER);
                return;
              }
              if (action.kind === "folder") {
                void api?.importLocalFilesToDataRoom(detail.id).then((result) => {
                  if (!result.ok) { setNotice(result.message); return; }
                  if (result.cancelled) { setNotice("Cancelled"); return; }
                  setNotice(`Imported ${result.imported} file(s) from ${action.path}.`);
                  documents.reload();
                });
                return;
              }
              setDrivePickerOpen(true);
              setDriveQuery("");
              setDriveLoading(true);
              setDriveError(null);
              void api?.listGdriveFiles("").then((listed) => {
                setDriveLoading(false);
                if (!listed.ok) { setDriveError(listed.message); setDriveFiles([]); return; }
                setDriveFiles(listed.data);
              });
            });
          }}
        />
      );
    }
    if (tab === "questions") {
      return (
        <section className="elevation-panel">
          <h3>Client Questions</h3>
          <ElevationClientQuestions
            threads={(questions.data ?? []) as WebOsQuestionThread[]}
            loading={questions.loading}
            error={questions.error}
            onRetry={questions.reload}
            onReply={async (dealId, reply) => {
              const result = await api?.replyQuestion(dealId, reply);
              if (!result?.ok) return { ok: false, message: result?.message ?? "The reply could not be sent." };
              questions.reload();
              return { ok: true };
            }}
          />
        </section>
      );
    }
    if (tab === "contacts") {
      if (contacts.error) return <ErrorPanel message={contacts.error} onRetry={contacts.reload} />;
      return (
        <ContactsTab
          detail={detail}
          rows={contacts.data ?? []}
          loading={contacts.loading}
          onSave={(patch) => {
            void api?.updateClosing(detail.id, patch).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              onRefreshDetail();
              setNotice("Closing details saved.");
            });
          }}
          onSaveContact={(contact) => {
            void api?.saveContact(detail.id, contact).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              contacts.reload();
              setNotice("Contact saved.");
            });
          }}
          onDelete={(id) => {
            void api?.deleteContact(id).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              contacts.reload();
            });
          }}
        />
      );
    }
    if (tab === "checklist") {
      if (checklist.error) return <ErrorPanel message={checklist.error} onRetry={checklist.reload} />;
      return (
        <ChecklistTab
          rows={checklist.data ?? []}
          loading={checklist.loading}
          onSave={(itemId, status, notes) => {
            void api?.saveChecklistItem(detail.id, itemId, status, notes).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              checklist.reload();
            });
          }}
          onAdd={(title, group) => {
            void api?.addChecklistItem(detail.id, title, group).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              checklist.reload();
            });
          }}
        />
      );
    }
    if (tab === "portal") {
      return (
        <>
        <ElevationNdaPanel
          dealId={detail.id}
          businessName={detail.name}
          contacts={contacts.data ?? []}
          envelopes={(envelopes.data ?? { envelopes: [], legacySignedAccesses: [] }) as WebOsEnvelopePanel}
          loading={envelopes.loading}
          error={envelopes.error}
          onReload={() => { envelopes.reload(); documents.reload(); }}
          onNotice={setNotice}
        />
        <PortalTab
          key={detail.id}
          focusInvitationId={focusInvitationId}
          detail={detail}
          state={portal.data}
          loading={portal.loading}
          accessError={portal.error}
          snapshot={clientLink.data}
          linkLoading={clientLink.loading}
          linkError={clientLink.error}
          hiddenLink={hiddenLink || clientLink.errorCode === "exists"}
          busy={linkAction !== null}
          busyLabel={linkAction === "replace" ? CLIENT_LINK_COPY.replacing : linkAction === "create" ? CLIENT_LINK_COPY.creating : ""}
          onRefresh={() => { portal.reload(); clientLink.reload(); }}
          onOpenLive={() => void api?.openPortal()}
          onToggle={(accessId, revoked) => {
            void api?.setPortalAccess(accessId, revoked).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              portal.reload();
            });
          }}
          onCreate={(email, contactName) => {
            if (linkActionLock.current) return;
            const dealId = detail.id;
            linkActionLock.current = true;
            setLinkAction("create");
            void api?.clientLink({ action: "create", dealId, email, contactName, organization: detail.name }).then((result) => {
              if (liveDealId.current !== dealId) return;
              linkActionLock.current = false;
              setLinkAction(null);
              if (!result.ok) {
                if (result.websiteCode === "exists") setHiddenLink(true);
                setNotice(result.message);
                return;
              }
              setHiddenLink(false);
              setNotice(CLIENT_LINK_COPY.created);
              clientLink.reload();
              portal.reload();
            }).catch(() => {
              if (liveDealId.current !== dealId) return;
              linkActionLock.current = false;
              setLinkAction(null);
              setNotice(CLIENT_LINK_COPY.generic);
            });
          }}
          onReplace={(email, contactName) => {
            if (linkActionLock.current) return;
            const dealId = detail.id;
            linkActionLock.current = true;
            setLinkAction("replace");
            void api?.clientLink({ action: "replace", dealId, email, contactName, organization: detail.name }).then((result) => {
              if (liveDealId.current !== dealId) return;
              linkActionLock.current = false;
              setLinkAction(null);
              if (!result.ok) { setNotice(result.message); return; }
              setHiddenLink(false);
              setNotice(CLIENT_LINK_COPY.replaced);
              clientLink.reload();
              portal.reload();
            }).catch(() => {
              if (liveDealId.current !== dealId) return;
              linkActionLock.current = false;
              setLinkAction(null);
              setNotice(CLIENT_LINK_COPY.generic);
            });
          }}
          onCopyLink={(url) => {
            void api?.copyClientLink(url).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(CLIENT_LINK_COPY.copiedLink);
            });
          }}
          onOpenLink={(url) => {
            void api?.openClientLink(url).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(CLIENT_LINK_COPY.opened);
            });
          }}
          onCopyDraft={(draft) => {
            void api?.copyClientLinkDraft(draft).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(CLIENT_LINK_COPY.copiedDraft);
            });
          }}
          onSendPortalEmail={async (input) => {
            try {
              const result = await (api?.sendPortalEmail(input) ?? Promise.resolve({ ok: false as const, code: "error" as const, websiteCode: null, message: CLIENT_LINK_COPY.sendFailed, retryable: false }));
              if (!result.ok) {
                setNotice(result.message);
                return result;
              }
              setNotice(sentToCopy(result.to));
              clientLink.reload();
              portal.reload();
              return result;
            } catch (error) {
              const message = sendFailureMessage(error);
              setNotice(message);
              return { ok: false as const, message };
            }
          }}
        />
        </>
      );
    }
    if (tab === "audit") {
      if (audit.error) return <ErrorPanel message={audit.error} onRetry={audit.reload} />;
      return <AuditTab rows={audit.data ?? []} loading={audit.loading} />;
    }
    if (tab === "approvals") {
      if (gates.error) return <ErrorPanel message={gates.error} onRetry={gates.reload} />;
      return (
        <ApprovalsTab
          rows={gates.data ?? []}
          loading={gates.loading}
          onDecide={(workflowId, gateId, decision, note) => {
            void api?.decideApprovalGate(workflowId, gateId, decision, note).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              gates.reload();
              setNotice(`Gate ${decision}.`);
            });
          }}
        />
      );
    }
    return null;
  }

  return (
    <div className="elevation-deal-room">
      <header className="elevation-deal-head">
        <div>
          <button className="text-btn elevation-deal-back" type="button" onClick={onBack}>← Engagements / {detail.name}</button>
          <p className="meta">{detail.clientName || "Client"} · {detail.stage} · {formatMoney(detail.value)}</p>
        </div>
        <div className="elevation-deal-actions">
          <button
            className="text-btn elevation-deal-menu-btn"
            type="button"
            aria-label="Deal actions"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >•••</button>
          {menuOpen ? (
            <div className="elevation-deal-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); void api?.openFolder(savedFolder); }}>
                Open local deal folder
                <span className="meta">{savedFolder}</span>
              </button>
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setTab("approvals"); }}>Approvals</button>
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setTab("audit"); }}>Audit Log</button>
              {detail.archived ? (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onRestore?.(); }}>Restore</button>
              ) : (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onArchive?.(); }}>Archive</button>
              )}
              <button type="button" role="menuitem" className="danger" onClick={() => { setMenuOpen(false); onDelete?.(); }}>Delete engagement</button>
            </div>
          ) : null}
        </div>
      </header>
      <nav className="elevation-subtabs" aria-label="Engagement sections">
        {ELEVATION_DEAL_HUBS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={hub === item.id ? "on" : ""}
            onClick={() => setTab(item.tabs[0]!.id)}
          >{item.label}</button>
        ))}
      </nav>
      {hubMeta && hubMeta.tabs.length > 1 ? (
        <div className="elevation-view-toggle elevation-hub-switch" role="tablist" aria-label={`${hubMeta.label} views`}>
          {hubMeta.tabs.map((item) => (
            <button key={item.id} type="button" className={tab === item.id ? "on" : ""} onClick={() => setTab(item.id)}>{item.label}</button>
          ))}
        </div>
      ) : null}
      {tab === "approvals" || tab === "audit" ? (
        <p className="meta">{tab === "approvals" ? "Approvals" : "Audit Log"} · opened from the deal menu</p>
      ) : null}
      {notice && <p className="elevation-notice" role="status">{notice}</p>}
      {drivePickerOpen && (
        <ElevationDrivePicker
          files={driveFiles}
          loading={driveLoading}
          error={driveError}
          query={driveQuery}
          onQuery={(value) => {
            setDriveQuery(value);
            setDriveLoading(true);
            void api?.listGdriveFiles(value).then((listed) => {
              setDriveLoading(false);
              if (!listed.ok) { setDriveError(listed.message); setDriveFiles([]); return; }
              setDriveError(null);
              setDriveFiles(listed.data);
            });
          }}
          onCancel={() => setDrivePickerOpen(false)}
          onPick={(files) => {
            setDrivePickerOpen(false);
            void (async () => {
              const imported: string[] = [];
              for (const file of files) {
                const result = await api?.importDocumentFromGdrive(detail.id, docFolder, file.id);
                if (!result?.ok) { setNotice(result?.message ?? "Could not import the Drive file."); continue; }
                imported.push(result.data.name);
              }
              if (imported.length) {
                setNotice(`Imported ${imported.join(", ")} from Google Drive.`);
                documents.reload();
              }
            })();
          }}
        />
      )}
      <div className="elevation-deal-body">{renderTab()}</div>
    </div>
  );
}

function DocumentManageButtons({ documentId, name, folder, onDone }: { documentId: string; name: string; folder: string; onDone: () => void }) {
  const api = window.hermesDesk.elevation;
  const [mode, setMode] = useState<"rename" | "move" | "delete" | "">("");
  const [value, setValue] = useState(name);
  const [nextFolder, setNextFolder] = useState(folder);
  if (!mode) {
    return (
      <>
        <button className="text-btn" type="button" onClick={() => { setMode("rename"); setValue(name); }}>Rename</button>
        <button className="text-btn" type="button" onClick={() => { setMode("move"); setNextFolder(folder); }}>Move</button>
        <button className="text-btn" type="button" onClick={() => { setMode("delete"); setValue(""); }}>Delete</button>
      </>
    );
  }
  return (
    <span className="elevation-row-actions">
      {mode === "rename" ? <input aria-label="New document name" value={value} onChange={(event) => setValue(event.target.value)} /> : null}
      {mode === "move" ? (
        <select aria-label="Move document folder" value={nextFolder} onChange={(event) => setNextFolder(event.target.value)}>
          {["Financials", "Legal", "Tax", "Outreach"].map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      ) : null}
      {mode === "delete" ? <input aria-label="Confirm document name" placeholder={`Type ${name}`} value={value} onChange={(event) => setValue(event.target.value)} /> : null}
      <button className="text-btn primary" type="button" onClick={() => {
        const task = mode === "rename"
          ? api?.renameDocument(documentId, value)
          : mode === "move"
            ? api?.moveDocument(documentId, nextFolder)
            : api?.deleteDocument(documentId, value);
        void task?.then((result) => {
          if (result.ok) { setMode(""); onDone(); }
        });
      }}>{mode === "delete" ? "Delete document" : mode === "move" ? "Move document" : "Save name"}</button>
      <button className="text-btn" type="button" onClick={() => setMode("")}>Cancel</button>
    </span>
  );
}

function DocumentsTab({
  rows, loading, error, reviews, financialResults, focusDocumentId, onOpenDocument, onOpenWorkbook, onRefresh, folder, onFolder, savedFolder, onUploadLocal, onSaveLocal, onGdrive,
}: {
  rows: ElevationDocument[];
  loading: boolean;
  error: string | null;
  reviews: ElevationDocumentReview[];
  financialResults: ElevationImportFileResult[];
  focusDocumentId: string | null;
  onOpenDocument: (review: ElevationDocumentReview) => void;
  onOpenWorkbook: () => void;
  onRefresh: () => void;
  folder: string;
  onFolder: (value: string) => void;
  savedFolder: string;
  onUploadLocal: () => void;
  onSaveLocal: (id: string) => void;
  onGdrive: () => void;
}) {
  return (
    <section className="elevation-panel">
      <div className="elevation-toolbar">
        <button className="text-btn primary" type="button" onClick={onUploadLocal}>Upload</button>
        <button className="text-btn" type="button" onClick={onGdrive}>Sync Elevation Google Drive</button>
        <button className="text-btn" type="button" onClick={onRefresh}>Refresh</button>
        <input aria-label="Upload folder" value={folder} onChange={(event) => onFolder(event.target.value)} />
      </div>
      <p className="elevation-client-link-copy">Export target · {savedFolder}</p>
      <ElevationDocumentReviewPanel
        reviews={reviews}
        financialResults={financialResults}
        onOpenDocument={onOpenDocument}
        onOpenWorkbook={onOpenWorkbook}
      />
      {error ? <ErrorPanel message={error} onRetry={onRefresh} /> : loading ? <p className="elevation-client-link-copy">Loading documents…</p> : (
        <table className="elevation-table">
          <thead><tr><th>Name</th><th>Folder</th><th>Size</th><th></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} id={`document-row-${row.id}`} className={focusDocumentId === row.id ? "elevation-document-row-focus" : undefined}>
                <td>{row.name}</td>
                <td>{row.folder}</td>
                <td>{row.byteSize ? `${Math.round(row.byteSize / 1024)} KB` : "—"}</td>
                <td>
                  <button className="text-btn" type="button" onClick={() => onSaveLocal(row.id)}>Save to C:\</button>
                  {row.id.startsWith("nda-envelope-") ? null : <DocumentManageButtons documentId={row.id} name={row.name} folder={row.folder} onDone={onRefresh} />}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4}>No documents yet.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ContactsTab({
  detail, rows, loading, onSave, onSaveContact, onDelete,
}: {
  detail: ElevationEngagementDetail;
  rows: ElevationContact[];
  loading: boolean;
  onSave: (patch: { closingDate?: string | null; closingStatus?: string; milestones?: string }) => void;
  onSaveContact: (contact: ElevationContact) => void;
  onDelete: (id: string) => void;
}) {
  const [closingDate, setClosingDate] = useState(detail.closingDate ?? "");
  const [closingStatus, setClosingStatus] = useState(detail.closingStatus ?? detail.stage);
  const [milestones, setMilestones] = useState(detail.milestones ?? "");
  const [draft, setDraft] = useState<ElevationContact>({ id: "", entityId: "", name: "", role: "Contact", phone: "", email: "", notes: "" });
  return (
    <div className="elevation-split">
      <section className="elevation-panel">
        <h3>Closing</h3>
        <label className="elevation-field">Target closing date<input type="date" value={closingDate} onChange={(event) => setClosingDate(event.target.value)} /></label>
        <label className="elevation-field">Closing status<input value={closingStatus} onChange={(event) => setClosingStatus(event.target.value)} /></label>
        <label className="elevation-field">Key milestones<textarea rows={4} value={milestones} onChange={(event) => setMilestones(event.target.value)} /></label>
        <button className="text-btn primary" type="button" onClick={() => onSave({ closingDate: closingDate || null, closingStatus, milestones })}>Save closing details</button>
      </section>
      <section className="elevation-panel">
        <h3>Deal contacts</h3>
        {loading ? <p className="meta">Loading contacts…</p> : (
          <table className="elevation-table">
            <thead><tr><th>Name</th><th>Role</th><th>Phone</th><th>Email</th><th></th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td><td>{row.role}</td><td>{row.phone}</td><td>{row.email}</td>
                  <td><button className="text-btn" type="button" onClick={() => setDraft(row)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="elevation-toolbar">
          <input placeholder="Name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          <input placeholder="Role" value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value })} />
          <input placeholder="Phone" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} />
          <input placeholder="Email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} />
          <button className="text-btn primary" type="button" onClick={() => onSaveContact(draft)} disabled={!draft.name.trim()}>Save contact</button>
          {draft.id ? <button className="text-btn" type="button" onClick={() => onDelete(draft.id)}>Remove</button> : null}
        </div>
      </section>
    </div>
  );
}

function ChecklistTab({
  rows, loading, onSave, onAdd,
}: {
  rows: ElevationChecklistItem[];
  loading: boolean;
  onSave: (itemId: string, status: ElevationChecklistStatus, notes: string) => void;
  onAdd: (title: string, group: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [group, setGroup] = useState("Custom");
  return (
    <section className="elevation-panel">
      <ChecklistToolbar title={title} group={group} onTitle={setTitle} onGroup={setGroup} onAdd={() => { onAdd(title, group); setTitle(""); }} />
      {loading ? <p className="meta">Loading checklist…</p> : (
        <table className="elevation-table">
          <thead><tr><th>Item</th><th>Group</th><th>Status</th><th>Notes</th><th></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.title}</td>
                <td>{row.group}</td>
                <td><span className="elevation-pill">{row.status}</span></td>
                <td>{row.notes || "—"}</td>
                <td>
                  <select defaultValue={row.status} onChange={(event) => onSave(row.id, event.target.value as ElevationChecklistStatus, row.notes)}>
                    <option value="requested">requested</option>
                    <option value="uploaded">uploaded</option>
                    <option value="approved">approved</option>
                    <option value="waived">waived</option>
                  </select>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5}>No checklist items yet.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ChecklistToolbar({ title, group, onTitle, onGroup, onAdd }: {
  title: string;
  group: string;
  onTitle: (value: string) => void;
  onGroup: (value: string) => void;
  onAdd: () => void;
}) {
  return (
    <div className="elevation-toolbar">
      <input placeholder="New checklist item" value={title} onChange={(event) => onTitle(event.target.value)} />
      <input placeholder="Group" value={group} onChange={(event) => onGroup(event.target.value)} />
      <button className="text-btn" type="button" disabled={!title.trim()} onClick={onAdd}>Add item</button>
    </div>
  );
}

function PortalTab({
  detail, state, loading, accessError, snapshot, linkLoading, linkError, hiddenLink, busy, busyLabel, onRefresh, onOpenLive, onToggle, onCreate, onReplace, onCopyLink, onOpenLink, onCopyDraft, onSendPortalEmail,
  focusInvitationId = null,
}: {
  detail: ElevationEngagementDetail;
  state: ElevationPortalState | null;
  loading: boolean;
  accessError: string | null;
  snapshot: ClientLinkSnapshot | null;
  linkLoading: boolean;
  linkError: string | null;
  hiddenLink: boolean;
  busy: boolean;
  busyLabel: string;
  onRefresh: () => void;
  onOpenLive: () => void;
  onToggle: (accessId: string, revoked: boolean) => void;
  onCreate: (email: string, contactName: string) => void;
  onReplace: (email: string, contactName: string) => void;
  onCopyLink: (url: string) => void;
  onOpenLink: (url: string) => void;
  onCopyDraft: (draft: NonNullable<ClientLinkSnapshot["draft"]>) => void;
  onSendPortalEmail: (input: { dealId: string; kind: "portal_link" | "nda_signing"; email: string; recipientName?: string; role: PortalEmailRole }) => Promise<{ ok: true; to: string; url?: string } | { ok: false; message: string }>;
  focusInvitationId?: string | null;
}) {
  const [email, setEmail] = useState(detail.contactEmail ?? "");
  const [emailEdited, setEmailEdited] = useState(false);
  const [contactName, setContactName] = useState(realContactName(detail.clientName));
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [sending, setSending] = useState<"portal_link" | "nda_signing" | null>(null);
  const [portalSentTo, setPortalSentTo] = useState("");
  const [portalSentUrl, setPortalSentUrl] = useState("");
  const [portalError, setPortalError] = useState("");
  const [portalHold, setPortalHold] = useState(false);
  const [ndaEmail, setNdaEmail] = useState(detail.contactEmail ?? "");
  const [ndaRole, setNdaRole] = useState<PortalEmailRole>("buyer");
  const [ndaSentTo, setNdaSentTo] = useState("");
  const [ndaSentUrl, setNdaSentUrl] = useState("");
  const [ndaError, setNdaError] = useState("");
  const [ndaHold, setNdaHold] = useState(false);
  const previousLinkEmail = useRef<string | null>(null);
  const sendLock = useRef(false);
  const portalHoldTimer = useRef<number | null>(null);
  const ndaHoldTimer = useRef<number | null>(null);
  const link = snapshot?.link ?? null;
  const draft = snapshot?.draft ?? null;
  const emailChanged = Boolean(link && email.trim().toLowerCase() !== link.email.trim().toLowerCase());
  const needsReplace = Boolean(hiddenLink || (link && (link.status !== "active" || emailChanged)));
  const sendBusy = busy || sending !== null;
  const portalPhase = sending === "portal_link" ? "sending" : portalSentTo ? "sent" : "idle";
  useEffect(() => {
    if (!focusInvitationId) return;
    const row = document.querySelector(".elevation-invitation-focus");
    row?.scrollIntoView({ block: "nearest" });
  }, [focusInvitationId, state?.invitations]);
  const ndaPhase = sending === "nda_signing" ? "sending" : ndaSentTo ? "sent" : "idle";
  const portalButtonDisabled = sendBusy || (portalHold && Boolean(portalSentTo));
  const ndaButtonDisabled = sendBusy || (ndaHold && Boolean(ndaSentTo));

  useEffect(() => {
    const next = link?.email ?? null;
    if (!next) {
      previousLinkEmail.current = null;
      return;
    }
    const replaced = previousLinkEmail.current !== null && previousLinkEmail.current !== next;
    previousLinkEmail.current = next;
    if (!emailEdited || replaced) {
      setEmail(next);
      if (replaced) setEmailEdited(false);
    }
  }, [emailEdited, link?.email]);

  function submitLink() {
    if (busy || !looksLikeEmail(email)) return;
    if (needsReplace) {
      setConfirmReplace(true);
      return;
    }
    onCreate(email.trim(), contactName.trim());
  }

  useEffect(() => () => {
    if (portalHoldTimer.current) window.clearTimeout(portalHoldTimer.current);
    if (ndaHoldTimer.current) window.clearTimeout(ndaHoldTimer.current);
  }, []);

  function holdSent(kind: "portal" | "nda") {
    if (kind === "portal") {
      setPortalHold(true);
      if (portalHoldTimer.current) window.clearTimeout(portalHoldTimer.current);
      portalHoldTimer.current = window.setTimeout(() => setPortalHold(false), SEND_RESEND_HOLD_MS);
      return;
    }
    setNdaHold(true);
    if (ndaHoldTimer.current) window.clearTimeout(ndaHoldTimer.current);
    ndaHoldTimer.current = window.setTimeout(() => setNdaHold(false), SEND_RESEND_HOLD_MS);
  }

  async function sendPortalLink() {
    if (sendLock.current || sendBusy || portalButtonDisabled) return;
    if (!looksLikeEmail(email)) {
      setPortalSentTo("");
      setPortalSentUrl("");
      setPortalError(CLIENT_LINK_COPY.needEmail);
      return;
    }
    sendLock.current = true;
    setSending("portal_link");
    setPortalSentTo("");
    setPortalSentUrl("");
    setPortalError("");
    setPortalHold(false);
    try {
      const result = await onSendPortalEmail({
        dealId: detail.id,
        kind: "portal_link",
        email: email.trim(),
        recipientName: contactName.trim() || undefined,
        role: "client",
      });
      if (!result.ok) {
        setPortalError(result.message || CLIENT_LINK_COPY.sendFailed);
        return;
      }
      setPortalSentTo(result.to);
      setPortalSentUrl(result.url ?? "");
      holdSent("portal");
    } catch (error) {
      setPortalError(sendFailureMessage(error));
    } finally {
      sendLock.current = false;
      setSending(null);
    }
  }

  async function sendNdaLink() {
    if (sendLock.current || sendBusy || ndaButtonDisabled) return;
    if (!looksLikeEmail(ndaEmail)) {
      setNdaSentTo("");
      setNdaSentUrl("");
      setNdaError(CLIENT_LINK_COPY.needRecipient);
      return;
    }
    sendLock.current = true;
    setSending("nda_signing");
    setNdaSentTo("");
    setNdaSentUrl("");
    setNdaError("");
    setNdaHold(false);
    try {
      const result = await onSendPortalEmail({
        dealId: detail.id,
        kind: "nda_signing",
        email: ndaEmail.trim(),
        recipientName: contactName.trim() || undefined,
        role: ndaRole,
      });
      if (!result.ok) {
        setNdaError(result.message || CLIENT_LINK_COPY.sendFailed);
        return;
      }
      setNdaSentTo(result.to);
      setNdaSentUrl(result.url ?? "");
      holdSent("nda");
    } catch (error) {
      setNdaError(sendFailureMessage(error));
    } finally {
      sendLock.current = false;
      setSending(null);
    }
  }

  return (
    <div className="elevation-portal-stack">
      <section className="elevation-panel elevation-client-link">
        <div className="elevation-toolbar">
          <h3>Client upload link</h3>
          <button className="text-btn" type="button" onClick={onRefresh}>Refresh</button>
        </div>
        <p className="elevation-client-link-copy">{CLIENT_LINK_COPY.anyone}</p>
        <p className="elevation-client-link-copy">{CLIENT_LINK_COPY.sendYourself}</p>
        <label className="elevation-field">Client email
          <input aria-label="Client email" type="email" value={email} disabled={sendBusy} onChange={(event) => { setEmailEdited(true); setEmail(event.target.value); setPortalSentTo(""); setPortalSentUrl(""); setPortalError(""); setPortalHold(false); }} />
        </label>
        <label className="elevation-field">Contact name
          <input aria-label="Contact name" value={contactName} disabled={sendBusy} onChange={(event) => setContactName(event.target.value)} />
        </label>
        {linkLoading ? <p className="elevation-client-link-copy">Loading the client upload link…</p> : null}
        {busy && busyLabel ? <p className="elevation-client-link-copy" role="status">{busyLabel}</p> : null}
        {linkError && !hiddenLink ? <p className="elevation-client-link-error" role="alert">{linkError}</p> : null}
        {hiddenLink && !link ? <p className="elevation-client-link-error" role="alert">{CLIENT_LINK_COPY.exists}</p> : null}
        {!linkLoading && !linkError && !hiddenLink && !link ? <p className="elevation-client-link-copy">{CLIENT_LINK_COPY.none}</p> : null}
        {link ? (
          <div className="elevation-client-link-status">
            <p className="elevation-client-link-copy">Link for {link.email}</p>
            <p className="elevation-client-link-copy">Expires {formatClientLinkExpiry(link.expiresAt)}</p>
            <p className="elevation-client-link-copy">Status · {clientLinkStatusLabel(link.status)}</p>
            <p className="elevation-client-link-url">{portalSentUrl || link.url}</p>
            <div className="elevation-toolbar">
              {link.status === "active" ? <button className="text-btn primary" type="button" onClick={() => onCopyLink(portalSentUrl || link.url)}>Copy link</button> : null}
              {link.status === "active" ? <button className="text-btn primary" type="button" disabled={portalButtonDisabled} onClick={() => void sendPortalLink()}>{sendButtonLabel(CLIENT_LINK_COPY.sendPortal, portalPhase)}</button> : null}
              <button className="text-btn" type="button" onClick={() => onOpenLink(portalSentUrl || link.url)}>Open client view</button>
              {draft ? <button className="text-btn" type="button" onClick={() => onCopyDraft(draft)}>Copy email text</button> : null}
            </div>
            {link.status === "active" ? (
              <div className="elevation-send-feedback">
                {sending === "portal_link" ? <p className="elevation-send-banner" role="status">{sendingToCopy(email)}</p> : null}
                {portalSentTo ? <p className="elevation-send-banner elevation-send-confirm" role="status">{sentToCopy(portalSentTo)}</p> : null}
                {portalError ? <p className="elevation-send-banner elevation-send-error" role="alert">{portalError}</p> : null}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="elevation-toolbar">
          {!link && !hiddenLink ? (
            <button className="text-btn primary" type="button" disabled={sendBusy || !looksLikeEmail(email)} onClick={submitLink}>Create link</button>
          ) : (!link && hiddenLink) || (link && (link.status !== "active" || emailChanged)) ? (
            <button className="text-btn primary" type="button" disabled={sendBusy || !looksLikeEmail(email)} onClick={submitLink}>Replace link</button>
          ) : null}
          {(!link || link.status !== "active") ? (
            <button className="text-btn primary" type="button" disabled={portalButtonDisabled} onClick={() => void sendPortalLink()}>{sendButtonLabel(CLIENT_LINK_COPY.sendPortal, portalPhase)}</button>
          ) : null}
        </div>
        {(!link || link.status !== "active") ? (
          <div className="elevation-send-feedback">
            {sending === "portal_link" ? <p className="elevation-send-banner" role="status">{sendingToCopy(email)}</p> : null}
            {portalSentTo ? <p className="elevation-send-banner elevation-send-confirm" role="status">{sentToCopy(portalSentTo)}</p> : null}
            {portalError ? <p className="elevation-send-banner elevation-send-error" role="alert">{portalError}</p> : null}
            {portalSentUrl ? <p className="elevation-client-link-url">{portalSentUrl}</p> : null}
          </div>
        ) : null}
        {confirmReplace ? (
          <div className="elevation-dialog" role="dialog" aria-label="Replace upload link">
            <h3>Replace this upload link?</h3>
            <p>{CLIENT_LINK_COPY.replaceConfirm}</p>
            <div className="elevation-toolbar">
              <button className="text-btn primary" type="button" disabled={sendBusy} onClick={() => { if (sendBusy) return; setConfirmReplace(false); onReplace(email.trim(), contactName.trim()); }}>Replace link</button>
              <button className="text-btn" type="button" disabled={sendBusy} onClick={() => setConfirmReplace(false)}>Cancel</button>
            </div>
          </div>
        ) : null}
        <div className="elevation-nda-send">
          <h3>{CLIENT_LINK_COPY.ndaHeading}</h3>
          <p className="elevation-client-link-copy">Email a signing link to a buyer or the client. Elevate OS sends it through Elevate Web OS.</p>
          <label className="elevation-field">Buyer or client email
            <input aria-label="Buyer or client email" type="email" value={ndaEmail} disabled={sendBusy} onChange={(event) => { setNdaEmail(event.target.value); setNdaSentTo(""); setNdaSentUrl(""); setNdaError(""); setNdaHold(false); }} />
          </label>
          <label className="elevation-field">Recipient
            <select aria-label="NDA recipient role" value={ndaRole} disabled={sendBusy} onChange={(event) => { setNdaRole(event.target.value === "client" ? "client" : "buyer"); setNdaSentTo(""); setNdaSentUrl(""); setNdaError(""); setNdaHold(false); }}>
              <option value="buyer">Buyer</option>
              <option value="client">Client</option>
            </select>
          </label>
          <div className="elevation-toolbar">
            <button className="text-btn primary" type="button" disabled={ndaButtonDisabled} onClick={() => void sendNdaLink()}>{sendButtonLabel(CLIENT_LINK_COPY.sendNda, ndaPhase)}</button>
          </div>
          <div className="elevation-send-feedback">
            {sending === "nda_signing" ? <p className="elevation-send-banner" role="status">{sendingToCopy(ndaEmail)}</p> : null}
            {ndaSentTo ? <p className="elevation-send-banner elevation-send-confirm" role="status">{sentToCopy(ndaSentTo)}</p> : null}
            {ndaError ? <p className="elevation-send-banner elevation-send-error" role="alert">{ndaError}</p> : null}
            {ndaSentUrl ? <p className="elevation-client-link-url">{ndaSentUrl}</p> : null}
          </div>
        </div>
      </section>
      <section className="elevation-panel">
        <div className="elevation-toolbar">
          <button className="text-btn primary" type="button" onClick={onOpenLive}>Open Elevate Web OS</button>
          <button className="text-btn" type="button" onClick={onRefresh}>Refresh</button>
          <span className="elevation-client-link-copy">{ELEVATION_CLIENT_PORTAL_URL}</span>
        </div>
        <h3>Elevate Web OS preview</h3>
        {accessError ? <ErrorPanel message={accessError} onRetry={onRefresh} /> : loading ? <p className="elevation-client-link-copy">Loading Elevate Web OS access…</p> : (
          <>
            <p className="elevation-client-link-copy">{state?.invitationsPending ?? 0} pending invitation(s)</p>
            {(state?.invitations ?? []).filter((row) => row.status !== "consumed").length > 0 ? (
              <table className="elevation-table elevation-invitation-table">
                <thead><tr><th>Invitation</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
                <tbody>
                  {(state?.invitations ?? []).filter((row) => row.status !== "consumed").map((row) => (
                    <tr key={row.id} className={focusInvitationId === row.id ? "elevation-invitation-focus" : ""}>
                      <td>{row.contactName || row.organization || "Invitation"}</td>
                      <td>{row.email}</td>
                      <td>{row.role}</td>
                      <td><span className="elevation-pill">{row.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            <table className="elevation-table">
              <thead><tr><th>Contact</th><th>Email</th><th>Tier</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {(state?.access ?? []).map((row) => (
                  <tr key={row.id}>
                    <td>{row.contactName}</td>
                    <td>{row.email}</td>
                    <td>{row.tier}</td>
                    <td>{row.revoked ? "Revoked" : "Active"}</td>
                    <td><button className="text-btn" type="button" onClick={() => onToggle(row.id, !row.revoked)}>{row.revoked ? "Restore" : "Revoke"}</button></td>
                  </tr>
                ))}
                {(state?.access ?? []).length === 0 && <tr><td colSpan={5}>No Elevate Web OS access rows yet.</td></tr>}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}

function SellerIntakeView({
  intake, loading, error, onRetry,
}: {
  intake: import("../../shared/elevation").ElevationSellerIntake | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (error) {
    return (
      <div className="elevation-error" role="alert">
        <p>{error}</p>
        <button className="text-btn primary" type="button" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (loading) return <p className="meta">Loading seller intake…</p>;
  if (!intake || intake.source === "none" || intake.answers.length === 0) {
    return <p className="meta">No submitted seller intake answers yet.</p>;
  }
  const draft = intake.source === "intake-draft" || !intake.submittedAt;
  return (
    <section className="elevation-seller-intake" aria-label={draft ? "Seller intake draft" : "Seller intake answers"}>
      <h3>{draft ? "Seller intake draft" : "Seller intake answers"}</h3>
      <p className="meta">{draft ? "Draft, not submitted." : `Submitted ${new Date(intake.submittedAt as string).toLocaleString()}`}</p>
      <dl className="elevation-web-workbook-dl">
        {intake.answers.map((row) => (
          <div key={`${row.label}-${row.value}`}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function AuditTab({ rows, loading }: { rows: import("../../shared/elevation").ElevationAuditEntry[]; loading: boolean }) {
  return (
    <section className="elevation-panel">
      {loading ? <p className="meta">Loading audit log…</p> : (
        <ul className="elevation-list">
          {rows.map((row) => (
            <li key={`${row.source}-${row.id}`}>
              <strong>{row.title}</strong>
              <p>{row.detail}</p>
              <span className="meta">{row.kind} · {row.createdAt ?? ""}</span>
              {row.steps?.length ? (
                <ol>
                  {row.steps.map((step) => <li key={step.id}><strong>{step.title}</strong><p>{step.detail}</p></li>)}
                </ol>
              ) : null}
            </li>
          ))}
          {rows.length === 0 && <li className="meta">No audit events yet.</li>}
        </ul>
      )}
    </section>
  );
}

function ApprovalsTab({ rows, loading, onDecide }: {
  rows: import("../../shared/elevation").ElevationApprovalGate[];
  loading: boolean;
  onDecide: (workflowId: string, gateId: string, decision: "approved" | "rejected", note: string) => void;
}) {
  return (
    <section className="elevation-panel">
      {loading ? <p className="meta">Loading approval gates…</p> : (
        <ul className="elevation-list">
          {rows.map((row) => (
            <li key={`${row.workflowId}-${row.id}`}>
              <strong>{row.workflowName} · {row.stageName} · {row.gateName}</strong>
              <p className="meta">{row.status} {row.decidedBy ? `· ${row.decidedBy}` : ""}</p>
              <div className="row-actions">
                <button className="text-btn" type="button" onClick={() => onDecide(row.workflowId, row.id, "approved", "")}>Approve</button>
                <button className="text-btn" type="button" onClick={() => onDecide(row.workflowId, row.id, "rejected", "")}>Reject</button>
              </div>
            </li>
          ))}
          {rows.length === 0 && <li className="meta">No workflow gates are configured.</li>}
        </ul>
      )}
    </section>
  );
}