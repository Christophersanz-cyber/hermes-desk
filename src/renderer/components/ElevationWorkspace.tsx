import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ElevationAskHaloDrawer } from "./ElevationAskHaloDrawer";
import type { ElevationWorkspaceSnapshot } from "../../elevation/halo-workspace-context";
import type { ElevationHaloWorkspaceAction } from "../../shared/halo-workspace";
import { ElevationEngagementRoom } from "./ElevationEngagementRoom";
import { ElevationFormsTemplates } from "./ElevationFormsTemplates";
import { ElevationKnowledge } from "./ElevationKnowledge";
import { ElevationDealBuilder } from "./ElevationDealBuilder";
import { ElevationDeleteModal } from "./ElevationDeleteModal";
import { ElevationDataRoom } from "./ElevationDataRoom";
import { ElevationCreditPolicy, ElevationLoanBoard, ElevationReviewQueue, ElevationUseOfFunds } from "./ElevationLoanSuite";
import { ElevationCitedFacts, ElevationSpreads } from "./ElevationHaloAnalysis";
import { ElevationRelationships } from "./ElevationRelationships";
import { ElevationPartners } from "./ElevationPartners";
import { clientGroups } from "../../shared/client-groups";
import { ElevationClientQuestions } from "./ElevationClientQuestions";
import { ElevationClientDashboard } from "./ElevationClientDashboard";
import { SplitPaneDivider } from "./SplitPaneDivider";
import {
  BookOpenIcon,
  BriefcaseIcon,
  CheckCircleIcon,
  ClipboardListIcon,
  ClockIcon,
  ColumnsIcon,
  FileTextIcon,
  FolderIcon,
  HomeIcon,
  InboxIcon,
  PanelIcon,
  UsersIcon,
} from "../icons";
import {
  ELEVATION_TOP_TABS,
  clearEngagementNav,
  haloDealTab,
  haloNavigateClearsEngagement,
  haloTopTab,
  type ElevationDealTab,
  type ElevationNavSnapshot,
  type ElevationTopTab,
} from "../elevation-nav";
import { formatAuditWhen } from "../../shared/audit-time";
import { inboxDestination } from "../../shared/inbox-nav";
import { filterClients } from "../../shared/client-search";
import { CLAUDE_SIGN_IN_OPENING } from "../../shared/subscription-login";
import { awaitingReplyCount, type WebOsIndustryRow, type WebOsLibraryItem, type WebOsQuestionThread, type WebOsSopSearch } from "../../shared/web-os-desktop";
import {
  applyLeftRailDrag,
  collapseLeftRail,
  expandLeftRail,
  visibleLeftRailWidth,
  type LeftRailState,
} from "../../shared/rail-layout";
import { ELEVATION_RAIL_PREFS_KEY, readRailPrefs, writeRailPrefs } from "../rail-prefs";
import type { HaloAttachment } from "../halo-attachments";
import type { ElevationEngagementListView } from "../../shared/elevation";
import {
  formatMoney,
  type ElevationApprovalGate,
  type ElevationAuditEntry,
  type ElevationAuthStatus,
  type ElevationClient,
  type ElevationClientDashboard as ElevationClientDashboardData,
  type ElevationCommandCenter,
  type ElevationDataResult,
  type ElevationEngagement,
  type ElevationEngagementDetail,
  type ElevationImportPreview,
  type ElevationInboxItem,
  type ElevationInboxSource,
  type ElevationPipelineStage,
  type ElevationWorkspaceConfig,
} from "../../shared/elevation";
import { CHOOSE_DRIVE_FOLDER, elevationDriveAction } from "../elevation-drive-action";
import { ElevationDrivePicker, type ElevationDriveFile } from "./ElevationDrivePicker";

type Tab = ElevationTopTab;

const TABS = ELEVATION_TOP_TABS;
const PRIMARY_TABS = TABS.filter((item) => item.group === "Workspace" || item.group === "Deal work");
const LIBRARY_TABS = TABS.filter((item) => item.group === "Library");
const GOVERNANCE_TABS = TABS.filter((item) => item.group === "Governance");
function ElevationNavIcon({ id }: { id: Tab }) {
  if (id === "command") return <HomeIcon />;
  if (id === "clients" || id === "relationships") return <UsersIcon />;
  if (id === "engagements") return <BriefcaseIcon />;
  if (id === "pipeline") return <ColumnsIcon />;
  if (id === "inbox") return <InboxIcon />;
  if (id === "workbook") return <FileTextIcon />;
  if (id === "dataroom") return <FolderIcon />;
  if (id === "loanboard" || id === "useoffunds" || id === "reviewqueue" || id === "creditpolicy" || id === "facts" || id === "spreads") return <ClipboardListIcon />;
  if (id === "templates") return <ClipboardListIcon />;
  if (id === "knowledge") return <BookOpenIcon />;
  if (id === "approvals") return <CheckCircleIcon />;
  return <ClockIcon />;
}

function ErrorPanel({ state, onRetry }: { state: { message: string; retryable: boolean }; onRetry: () => void }) {
  return (
    <div className="elevation-error" role="alert">
      <strong>Elevation HFC</strong>
      <p>{state.message}</p>
      {state.retryable && <button className="text-btn primary" type="button" onClick={onRetry}>Retry</button>}
    </div>
  );
}

function useLoad<T>(loader: () => Promise<ElevationDataResult<T>>, deps: unknown[]): {
  data: T | null;
  error: { message: string; retryable: boolean } | null;
  reload: () => void;
  loading: boolean;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void loader().then((result) => {
      if (!live) return;
      if (result.ok) {
        setData(result.data);
        setError(null);
      } else {
        setData(null);
        setError({ message: result.message, retryable: result.retryable });
      }
      setLoading(false);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);

  return { data, error, reload, loading };
}

export function ElevationWorkspace({
  config,
  onOpenSettings,
  active = true,
  settingsOpen = false,
  homeNonce = 0,
  navRestore = null,
  navRestoreNonce = 0,
  onNavChange,
}: {
  config: ElevationWorkspaceConfig;
  onOpenSettings: () => void;
  active?: boolean;
  settingsOpen?: boolean;
  homeNonce?: number;
  navRestore?: ElevationNavSnapshot | null;
  navRestoreNonce?: number;
  onNavChange?: (nav: ElevationNavSnapshot) => void;
}) {
  const api = window.hermesDesk.elevation;
  const [tab, setTab] = useState<Tab>("command");
  const [auth, setAuth] = useState<ElevationAuthStatus | null>(null);
  const [search, setSearch] = useState("");
  const [openEngagementId, setOpenEngagementId] = useState<string | null>(null);
  const [lastEngagementId, setLastEngagementId] = useState<string | null>(null);
  const [pendingWorkbookPreviews, setPendingWorkbookPreviews] = useState<ElevationImportPreview[]>([]);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [driveFiles, setDriveFiles] = useState<ElevationDriveFile[]>([]);
  const [driveQuery, setDriveQuery] = useState("");
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [engagementChooser, setEngagementChooser] = useState<null | { reason: "workbook" | "import"; previews?: ElevationImportPreview[]; driveFiles?: ElevationDriveFile[] }>(null);
  const [destinationConfirm, setDestinationConfirm] = useState<null | { previews: ElevationImportPreview[]; driveFiles: ElevationDriveFile[] }>(null);
  const [destinationId, setDestinationId] = useState("");
  const [detail, setDetail] = useState<ElevationEngagementDetail | null>(null);
  const [templateSearch, setTemplateSearch] = useState("");
  const [templateCategory, setTemplateCategory] = useState("all");
  const [newName, setNewName] = useState("");
  const [notice, setNotice] = useState("");
  const [dealInitialTab, setDealInitialTab] = useState<ElevationDealTab>("overview");
  const [openClientId, setOpenClientId] = useState<string | null>(null);
  const [clientSearch, setClientSearch] = useState("");
  const [clientDashboard, setClientDashboard] = useState<ElevationClientDashboardData | null>(null);
  const [clientDashboardError, setClientDashboardError] = useState<string | null>(null);
  const [clientDashboardLoading, setClientDashboardLoading] = useState(false);
  const [focusInvitationId, setFocusInvitationId] = useState<string | null>(null);
  const restoringNav = useRef(false);
  const [claudeAuth, setClaudeAuth] = useState<"signed-in" | "signed-out" | "missing" | null>(null);
  const [claudeLoginStatus, setClaudeLoginStatus] = useState("");
  const [sopQuery, setSopQuery] = useState("");
  const [industryQuery, setIndustryQuery] = useState("");
  const [resourceSearch, setResourceSearch] = useState("");
  const [resourceCategory, setResourceCategory] = useState("all");
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [workbookFlash, setWorkbookFlash] = useState(false);
  const [listView, setListView] = useState<ElevationEngagementListView>("active");
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderFiles, setBuilderFiles] = useState<HaloAttachment[]>([]);
  const [builderInstructions, setBuilderInstructions] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ElevationEngagement | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [railState, setRailState] = useState<LeftRailState>(() => readRailPrefs(ELEVATION_RAIL_PREFS_KEY));
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [governanceOpen, setGovernanceOpen] = useState(true);
  const [statusOpen, setStatusOpen] = useState(false);

  const refreshAuth = useCallback(() => {
    void api?.authStatus().then(setAuth);
  }, [api]);

  useEffect(() => { refreshAuth(); }, [refreshAuth, config.supabaseUrl, config.supabaseAnonKey]);

  useEffect(() => {
    if (!api?.onAuthChanged) return;
    return api.onAuthChanged((status) => setAuth(status));
  }, [api]);

  useEffect(() => {
    if (!active) return;
    refreshAuth();
  }, [active, refreshAuth]);

  useEffect(() => {
    if (!active || settingsOpen) return;
    refreshAuth();
  }, [active, settingsOpen, refreshAuth]);

  useEffect(() => {
    const onFocus = () => { if (active) refreshAuth(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, refreshAuth]);

  const refreshClaudeAuth = useCallback(() => {
    void window.hermesDesk.subscriptionStatus?.().then((status) => setClaudeAuth(status.claude)).catch(() => setClaudeAuth(null));
  }, []);

  useEffect(() => { refreshClaudeAuth(); }, [refreshClaudeAuth, active]);

  useEffect(() => {
    const onFocus = () => { if (active) refreshClaudeAuth(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, refreshClaudeAuth]);

  useEffect(() => {
    if (!window.hermesDesk.onSubscriptionLoginStatus) return;
    return window.hermesDesk.onSubscriptionLoginStatus((message) => {
      setClaudeLoginStatus(message);
      refreshClaudeAuth();
    });
  }, [refreshClaudeAuth]);

  const command = useLoad(() => api?.commandCenter() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const engagementsLoad = useLoad(() => api?.engagements(search, tab === "engagements" ? listView : "active") ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, search, auth?.signedIn, listView]);
  const clientsLoad = useLoad(() => api?.clients() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const pipelineLoad = useLoad(() => api?.pipeline() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const inboxLoad = useLoad(() => api?.inbox() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const seenInbox = useRef<Set<string> | null>(null);
  useEffect(() => {
    const items = inboxLoad.data ?? [];
    if (!inboxLoad.data) return;
    const ids = new Set(items.map((item) => item.id));
    if (seenInbox.current) {
      const fresh = items.filter((item) => !seenInbox.current?.has(item.id));
      if (fresh.length && typeof Notification !== "undefined" && Notification.permission !== "denied") {
        const note = fresh[0]!;
        try { new Notification("Elevate OS", { body: `${note.title || "New inbox item"} · ${note.engagementName || "Workspace"}` }); } catch { /* Notifications stay optional. */ }
      }
    }
    seenInbox.current = ids;
  }, [inboxLoad.data]);
  const approvalGatesLoad = useLoad(() => api?.approvalGates() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const dataRoomLoad = useLoad(() => api?.dataRoom?.() ?? Promise.resolve({ ok: true, data: [] }), [tab, auth?.signedIn]);
  const auditAdminLoad = useLoad(() => api?.auditAdminState?.() ?? Promise.resolve({ ok: true, data: { admin: false, locked: false } }), [tab, auth?.signedIn]);
  const templatesLoad = useLoad(() => api?.templates(templateSearch, templateCategory) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, templateSearch, templateCategory, auth?.signedIn]);
  const sopLoad = useLoad(() => api?.searchSop(sopQuery) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, sopQuery, auth?.signedIn]);
  const industryLoad = useLoad(() => api?.searchIndustry(industryQuery) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, industryQuery, auth?.signedIn]);
  const resourcesLoad = useLoad(() => api?.webOsLibrary(resourceSearch, resourceCategory) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, resourceSearch, resourceCategory, auth?.signedIn]);
  const questionsLoad = useLoad(() => api?.listQuestions() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn, openEngagementId]);
  const auditLoad = useLoad(() => api?.auditLog() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const dealWorkbookLoad = useLoad(() => (openEngagementId ? api?.workbookLoad(openEngagementId) : Promise.resolve({ ok: false, code: "error", message: "No engagement.", retryable: false })) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [openEngagementId, auth?.signedIn]);
  const dealChecklistLoad = useLoad(() => (openEngagementId ? api?.checklist(openEngagementId) : Promise.resolve({ ok: false, code: "error", message: "No engagement.", retryable: false })) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [openEngagementId, auth?.signedIn]);
  const dealDocumentsLoad = useLoad(() => (openEngagementId ? api?.documents(openEngagementId) : Promise.resolve({ ok: false, code: "error", message: "No engagement.", retryable: false })) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [openEngagementId, auth?.signedIn]);
  const dealCimLoad = useLoad(() => (openEngagementId ? api?.cimLoad(openEngagementId) : Promise.resolve({ ok: false, code: "error", message: "No engagement.", retryable: false })) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [openEngagementId, auth?.signedIn]);
  const haloSkillsLoad = useLoad(() => api?.haloSkills() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [auth?.signedIn, openEngagementId]);

  const workspaceSnapshot = useCallback((): ElevationWorkspaceSnapshot => ({
    view: {
      area: openEngagementId ? "engagement" : "list",
      tab,
      engagementId: openEngagementId,
      dealTab: dealInitialTab,
    },
    engagementsSummary: (engagementsLoad.data ?? command.data?.engagements ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      stage: row.stage,
      value: row.value ?? undefined,
    })),
    activeEngagement: detail ? {
      id: detail.id,
      name: detail.name,
      stage: detail.stage,
      nextStep: detail.nextStep,
      notes: detail.summary,
    } : null,
    pendingApprovals: (approvalGatesLoad.data ?? []).slice(0, 8).map((row) => ({
      id: row.id,
      title: row.gateName,
      status: row.status,
    })),
    openChecklist: (dealChecklistLoad.data ?? []).map((row) => ({ id: row.id, title: row.title, status: row.status })),
    recentDocuments: (dealDocumentsLoad.data ?? []).map((row) => ({ id: row.id, name: row.name, folder: row.folder })),
    workbook: dealWorkbookLoad.data ? {
      periods: dealWorkbookLoad.data.workbook.periods.map((period) => period.label),
      kpis: Object.fromEntries((dealWorkbookLoad.data.metrics[0] ? Object.entries({
        revenue: dealWorkbookLoad.data.metrics[0].revenue,
        ebitda: dealWorkbookLoad.data.metrics[0].ebitda,
        sde: dealWorkbookLoad.data.metrics[0].sde,
      }) : [])),
      lines: (["income", "balance", "cashflow", "debt"] as const).flatMap((statement) => {
        const keys = Object.keys(dealWorkbookLoad.data?.workbook.cells[statement] ?? {});
        return keys.map((lineKey) => ({
          statement,
          lineKey,
          label: lineKey,
          values: Object.fromEntries((dealWorkbookLoad.data?.workbook.periods ?? []).map((period) => [
            period.label,
            dealWorkbookLoad.data?.workbook.cells[statement]?.[lineKey]?.[period.id] ?? null,
          ])),
        }));
      }),
    } : null,
    cimSections: (dealCimLoad.data ?? []).map((row) => ({ id: row.id, title: row.title, status: row.status })),
    haloSkills: haloSkillsLoad.data?.skills ?? [],
  }), [approvalGatesLoad.data, command.data?.engagements, dealChecklistLoad.data, dealCimLoad.data, dealDocumentsLoad.data, dealInitialTab, dealWorkbookLoad.data, detail, engagementsLoad.data, haloSkillsLoad.data?.skills, openEngagementId, tab]);

  useEffect(() => {
    writeRailPrefs(ELEVATION_RAIL_PREFS_KEY, railState);
  }, [railState]);

  const resetWorkspaceHome = useCallback(() => {
    setOpenEngagementId(null);
    setDetail(null);
    setDealInitialTab("overview");
    setOpenClientId(null);
    setClientDashboard(null);
    setFocusInvitationId(null);
    setTab("command");
    setBuilderOpen(false);
    setNotice("");
  }, []);

  useEffect(() => {
    if (!homeNonce) return;
    resetWorkspaceHome();
  }, [homeNonce, resetWorkspaceHome]);

  const leaveEngagement = useCallback((nextTab: Tab) => {
    const cleared = clearEngagementNav({
      tab: nextTab,
      openEngagementId,
      detail,
      dealInitialTab,
    }, nextTab);
    setOpenEngagementId(cleared.openEngagementId);
    setDetail(null);
    setDealInitialTab(cleared.dealInitialTab);
    setOpenClientId(null);
    setClientDashboard(null);
    setFocusInvitationId(null);
    setTab(cleared.tab);
  }, [dealInitialTab, detail, openEngagementId]);

  const openEngagement = useCallback((id: string, initialTab: ElevationDealTab = "overview", invitationId: string | null = null) => {
    setOpenEngagementId(id);
    setLastEngagementId(id);
    setDealInitialTab(initialTab);
    setOpenClientId(null);
    setClientDashboard(null);
    setFocusInvitationId(invitationId);
    setTab("engagements");
    if (!api) return;
    void api.engagement(id).then((result) => {
      if (result.ok && result.data) {
        setDetail(result.data);
      }
    });
  }, [api]);

  const openClient = useCallback((id: string) => {
    setOpenClientId(id);
    setOpenEngagementId(null);
    setDetail(null);
    setFocusInvitationId(null);
    setTab("clients");
    setClientDashboardLoading(true);
    setClientDashboardError(null);
    if (!api?.clientDashboard) {
      setClientDashboardLoading(false);
      setClientDashboardError("Client dashboard is unavailable.");
      return;
    }
    void api.clientDashboard(id).then((result) => {
      setClientDashboardLoading(false);
      if (!result.ok) {
        setClientDashboard(null);
        setClientDashboardError(result.message);
        return;
      }
      setClientDashboard(result.data);
    });
  }, [api]);

  useEffect(() => {
    if (!navRestoreNonce || !navRestore) return;
    restoringNav.current = true;
    setTab(navRestore.tab);
    setDealInitialTab(navRestore.dealTab);
    setFocusInvitationId(navRestore.invitationId);
    setOpenClientId(navRestore.clientId);
    setOpenEngagementId(navRestore.engagementId);
    if (!navRestore.engagementId) setDetail(null);
    if (navRestore.clientId && !navRestore.engagementId) openClient(navRestore.clientId);
    else if (!navRestore.clientId) {
      setClientDashboard(null);
    }
    window.setTimeout(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = navRestore.scrollTop;
      restoringNav.current = false;
    }, 0);
  }, [navRestore, navRestoreNonce, openClient]);

  useEffect(() => {
    if (restoringNav.current) return;
    onNavChange?.({
      tab,
      engagementId: openEngagementId,
      dealTab: dealInitialTab,
      clientId: openClientId,
      invitationId: focusInvitationId,
      scrollTop: bodyRef.current?.scrollTop ?? 0,
    });
  }, [dealInitialTab, focusInvitationId, onNavChange, openClientId, openEngagementId, tab]);

  useEffect(() => {
    if (!openEngagementId || !api) { if (!openEngagementId) setDetail(null); return; }
    void api.engagement(openEngagementId).then((result) => {
      if (result.ok && result.data) setDetail(result.data);
    });
  }, [openEngagementId, api]);

  const onHaloNavigate = useCallback((action: Extract<ElevationHaloWorkspaceAction, { type: "navigate" }>) => {
    if (action.engagementId && !haloNavigateClearsEngagement(action.tab, action.engagementId)) {
      openEngagement(action.engagementId, haloDealTab(action.tab));
      return;
    }
    const top = haloTopTab(action.tab);
    if (top) leaveEngagement(top);
  }, [leaveEngagement, openEngagement]);

  function openSettings() {
    onOpenSettings();
  }

  const activeEngagements = useCallback(() => {
    return (engagementsLoad.data ?? command.data?.engagements ?? []).filter((row) => !/closed|won|lost|archived/i.test(row.stage));
  }, [command.data?.engagements, engagementsLoad.data]);

  const currentEngagementId = useCallback(() => {
    if (openEngagementId) return openEngagementId;
    if (lastEngagementId) return lastEngagementId;
    const active = activeEngagements();
    return active.length === 1 ? active[0]!.id : null;
  }, [activeEngagements, lastEngagementId, openEngagementId]);

  const openWorkbookForEngagement = useCallback((engagementId: string, previews?: ElevationImportPreview[]) => {
    if (previews?.length) setPendingWorkbookPreviews(previews);
    setEngagementChooser(null);
    setDestinationConfirm(null);
    openEngagement(engagementId, "workbook");
  }, [openEngagement]);

  const importDriveFiles = useCallback(async (engagementId: string, files: ElevationDriveFile[]) => {
    if (!api) return [] as ElevationImportPreview[];
    const previews: ElevationImportPreview[] = [];
    for (const file of files) {
      const result = await api.workbookImportFromGdrive(engagementId, file.id);
      if (!result.ok) {
        setNotice(result.message);
        continue;
      }
      previews.push(result.data);
    }
    return previews;
  }, [api]);

  const finishHaloImport = useCallback(async (engagementId: string, previews: ElevationImportPreview[], driveFiles: ElevationDriveFile[] = []) => {
    const ready = driveFiles.length ? await importDriveFiles(engagementId, driveFiles) : previews;
    if (!ready.length) return;
    openWorkbookForEngagement(engagementId, ready);
    const names = ready.map((preview) => preview.sourceName).join(", ");
    setNotice(`Halo will identify ${names} and prepare the work for you to review and edit.`);
  }, [importDriveFiles, openWorkbookForEngagement]);

  const beginImportHandoff = useCallback((previews: ElevationImportPreview[], driveFiles: ElevationDriveFile[] = []) => {
    const active = activeEngagements();
    const preferred = currentEngagementId() ?? active[0]?.id ?? "";
    if (active.length > 1) {
      setDestinationId(preferred);
      setDestinationConfirm({ previews, driveFiles });
      setNotice("Choose or confirm the engagement that should receive these files.");
      return;
    }
    if (preferred) {
      void finishHaloImport(preferred, previews, driveFiles);
      return;
    }
    setEngagementChooser({ reason: "import", previews, driveFiles });
    setTab("workbook");
    setWorkbookFlash(true);
  }, [activeEngagements, currentEngagementId, finishHaloImport]);

  const importFromLocalDrive = useCallback(() => {
    if (!api) return;
    const engagementId = currentEngagementId() ?? "";
    void api.workbookImportLocalFiles(engagementId).then((result) => {
      if (!result.ok) {
        setNotice(result.message === "No file was selected." ? "Cancelled" : result.message);
        return;
      }
      beginImportHandoff(result.data);
    });
  }, [api, beginImportHandoff, currentEngagementId]);

  const loadCommandDriveFiles = useCallback((query: string) => {
    if (!api) return;
    setDriveLoading(true);
    setDriveError(null);
    void api.listGdriveFiles(query).then((listed) => {
      setDriveLoading(false);
      if (!listed.ok) {
        setDriveError(listed.message);
        setDriveFiles([]);
        return;
      }
      setDriveFiles(listed.data);
    });
  }, [api]);

  const openElevationGoogleDrive = useCallback(() => {
    if (!api) return;
    void api.gdriveStatus().then(async (status) => {
      const action = elevationDriveAction(status);
      if (action.kind === "setup") {
        await window.hermesDesk.openSettings("drives");
        setNotice(CHOOSE_DRIVE_FOLDER);
        return;
      }
      if (action.kind === "folder") {
        const engagementId = currentEngagementId() ?? "";
        const result = await api.workbookImportGdriveFolderFiles(engagementId);
        if (!result.ok) {
          setNotice(result.message === "No file was selected." ? "Cancelled" : result.message);
          return;
        }
        beginImportHandoff(result.data);
        return;
      }
      setDrivePickerOpen(true);
      setDriveQuery("");
      loadCommandDriveFiles("");
      setNotice("Choose one or more files from Elevation Google Drive. Nothing is imported until you confirm the selection.");
    });
  }, [api, beginImportHandoff, currentEngagementId, loadCommandDriveFiles]);

  function renderBody(): ReactNode {
    if (auth?.signedIn && auth.workspaceError) {
      return (
        <div className="elevation-error" role="alert">
          <strong>Elevation workspace not linked</strong>
          <p>{auth.workspaceError}</p>
          <p className="meta">You are signed in as {auth.email ?? "Advisor"}. Ask your Elevation admin to link this Supabase user to a workspace, or verify you are on the correct project.</p>
          <div className="row-actions">
            <button className="text-btn primary" type="button" onClick={() => refreshAuth()}>Refresh</button>
            <button className="text-btn" type="button" onClick={openSettings}>Elevation settings</button>
          </div>
        </div>
      );
    }
    if (!auth?.signedIn) {
      return (
        <div className="elevation-error">
          <strong>{auth?.mfaRequired ? "Complete advisor 2FA" : "Advisor sign-in required"}</strong>
          <p>{auth?.detail || "Open Settings → Elevation HFC to sign in with your advisor Supabase account."}</p>
          <div className="row-actions">
            <button className="text-btn primary" type="button" onClick={openSettings}>Open Elevation settings</button>
            <button className="text-btn" type="button" onClick={() => refreshAuth()}>Refresh</button>
          </div>
        </div>
      );
    }
    if (openClientId && !openEngagementId) {
      return (
        <ElevationClientDashboard
          data={clientDashboard}
          loading={clientDashboardLoading}
          error={clientDashboardError}
          onBack={() => { setOpenClientId(null); setClientDashboard(null); setTab("clients"); }}
          onOpenEngagement={(id, nextTab) => openEngagement(id, nextTab ?? "overview")}
          onRetry={() => openClient(openClientId)}
        />
      );
    }
    if (openEngagementId && detail) {
      return (
        <ElevationEngagementRoom
          detail={detail}
          config={config}
          initialTab={dealInitialTab}
          tab={dealInitialTab}
          onTabChange={setDealInitialTab}
          focusInvitationId={focusInvitationId}
          onBack={() => leaveEngagement("engagements")}
          onOpenSettings={openSettings}
          onRefreshDetail={() => {
            void api?.engagement(openEngagementId).then((result) => {
              if (result.ok && result.data) setDetail(result.data);
            });
          }}
          onArchive={() => {
            void api?.archiveEngagement(detail.id).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(`${detail.name} archived.`);
              setOpenEngagementId(null);
              setDetail(null);
              engagementsLoad.reload();
              command.reload();
            });
          }}
          onRestore={() => {
            void api?.restoreEngagement(detail.id).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setDetail(result.data);
              setNotice(`${detail.name} restored.`);
              engagementsLoad.reload();
              command.reload();
            });
          }}
          onDelete={() => { setDeleteError(""); setDeleteTarget(detail); }}
          pendingWorkbookPreviews={pendingWorkbookPreviews}
          onPendingWorkbookPreviewConsumed={() => setPendingWorkbookPreviews([])}
        />
      );
    }
    if (tab === "command") {
      if (command.error) return <ErrorPanel state={command.error} onRetry={command.reload} />;
      if (command.loading) return <p className="meta">Loading command center…</p>;
      return (
        <CommandCenterView
          data={command.data!}
          onNew={() => setTab("engagements")}
          onNewDealWithHalo={() => { setBuilderFiles([]); setBuilderInstructions(""); setBuilderOpen(true); }}
          onOpenEngagement={openEngagement}
          onImportFromLocal={importFromLocalDrive}
          onElevationGoogleDrive={openElevationGoogleDrive}
        />
      );
    }
    if (tab === "engagements") {
      if (engagementsLoad.error) return <ErrorPanel state={engagementsLoad.error} onRetry={engagementsLoad.reload} />;
      return (
        <EngagementsView
          rows={engagementsLoad.data ?? []}
          loading={engagementsLoad.loading}
          search={search}
          onSearch={setSearch}
          onOpen={openEngagement}
          newName={newName}
          onNewName={setNewName}
          listView={listView}
          onListView={setListView}
          onNewDealWithHalo={() => { setBuilderFiles([]); setBuilderInstructions(""); setBuilderOpen(true); }}
          onArchive={(row) => {
            void api?.archiveEngagement(row.id).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(`${row.name} archived.`);
              engagementsLoad.reload();
              command.reload();
            });
          }}
          onRestore={(row) => {
            void api?.restoreEngagement(row.id).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNotice(`${row.name} restored.`);
              engagementsLoad.reload();
              command.reload();
            });
          }}
          onDelete={(row) => { setDeleteError(""); setDeleteTarget(row); }}
          onCreate={() => {
            void api?.createEngagement(newName).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNewName("");
              engagementsLoad.reload();
              command.reload();
              openEngagement(result.data.id);
            });
          }}
        />
      );
    }
    if (tab === "clients") {
      if (clientsLoad.error) return <ErrorPanel state={clientsLoad.error} onRetry={clientsLoad.reload} />;
      return (
        <ClientsView
          rows={filterClients(clientsLoad.data ?? [], clientSearch)}
          loading={clientsLoad.loading}
          search={clientSearch}
          onSearch={setClientSearch}
          onOpen={openClient}
          onOpenDeal={(id) => openEngagement(id)}
        />
      );
    }
    if (tab === "relationships") {
      return <ElevationRelationships onOpenDeal={(id) => openEngagement(id, "ownership")} />;
    }
    if (tab === "partners") {
      return <ElevationPartners />;
    }
    if (tab === "pipeline") {
      if (pipelineLoad.error) return <ErrorPanel state={pipelineLoad.error} onRetry={pipelineLoad.reload} />;
      return <PipelineView stages={pipelineLoad.data ?? []} engagements={engagementsLoad.data ?? []} loading={pipelineLoad.loading} onOpen={openEngagement} onStage={(id, stage) => {
        void api?.setEngagementStage(id, stage).then((result) => {
          if (!result.ok) { setNotice(result.message); return; }
          pipelineLoad.reload();
          engagementsLoad.reload();
        });
      }} />;
    }
    if (tab === "inbox") {
      return (
        <InboxView
          items={inboxLoad.data ?? []}
          loading={inboxLoad.loading}
          inboxError={inboxLoad.error}
          onRetryInbox={inboxLoad.reload}
          questions={(questionsLoad.data ?? []) as WebOsQuestionThread[]}
          questionsLoading={questionsLoad.loading}
          questionsError={questionsLoad.error?.message ?? null}
          onRetryQuestions={questionsLoad.reload}
          onReply={async (dealId, reply) => {
            const result = await api?.replyQuestion(dealId, reply);
            if (!result?.ok) return { ok: false, message: result?.message ?? "The reply could not be sent." };
            questionsLoad.reload();
            return { ok: true };
          }}
          onOpen={(item) => {
            const destination = inboxDestination(item);
            if (destination.kind === "workspace") {
              setTab(destination.tab);
              return;
            }
            openEngagement(destination.engagementId, destination.dealTab, destination.invitationId ?? null);
          }}
        />
      );
    }
    if (tab === "loanboard") {
      return <ElevationLoanBoard onOpenDeal={(id) => openEngagement(id, "loans")} />;
    }
    if (tab === "useoffunds") {
      return <ElevationUseOfFunds />;
    }
    if (tab === "reviewqueue") {
      return <ElevationReviewQueue onOpenDeal={(id) => openEngagement(id, "loans")} />;
    }
    if (tab === "creditpolicy") {
      return <ElevationCreditPolicy />;
    }
    if (tab === "facts") {
      return <ElevationCitedFacts />;
    }
    if (tab === "spreads") {
      return <ElevationSpreads onOpenDeal={(id) => openEngagement(id, "spread")} />;
    }
    if (tab === "dataroom") {
      if (dataRoomLoad.error) return <ErrorPanel state={dataRoomLoad.error} onRetry={dataRoomLoad.reload} />;
      return (
        <ElevationDataRoom
          rows={dataRoomLoad.data ?? []}
          loading={dataRoomLoad.loading}
          engagements={(engagementsLoad.data ?? []).map((row) => ({ id: row.id, name: row.name }))}
          onReload={dataRoomLoad.reload}
          onNotice={setNotice}
        />
      );
    }
    if (tab === "templates") {
      return (
        <ElevationFormsTemplates
          rows={templatesLoad.data ?? []}
          loading={templatesLoad.loading}
          error={templatesLoad.error}
          search={templateSearch}
          category={templateCategory}
          deals={engagementsLoad.data ?? command.data?.engagements ?? []}
          demo={Boolean(auth?.demo)}
          onSearch={setTemplateSearch}
          onCategory={setTemplateCategory}
          onRetry={templatesLoad.reload}
          onNotice={setNotice}
          onReload={templatesLoad.reload}
        />
      );
    }
    if (tab === "knowledge") {
      return (
        <ElevationKnowledge
          sop={sopLoad.data as WebOsSopSearch | null}
          industry={(industryLoad.data ?? []) as WebOsIndustryRow[]}
          resources={(resourcesLoad.data ?? []) as WebOsLibraryItem[]}
          sopQuery={sopQuery}
          industryQuery={industryQuery}
          resourceSearch={resourceSearch}
          resourceCategory={resourceCategory}
          sopLoading={sopLoad.loading}
          industryLoading={industryLoad.loading}
          resourcesLoading={resourcesLoad.loading}
          sopError={sopLoad.error}
          industryError={industryLoad.error}
          resourcesError={resourcesLoad.error}
          onSopQuery={setSopQuery}
          onIndustryQuery={setIndustryQuery}
          onResourceSearch={setResourceSearch}
          onResourceCategory={setResourceCategory}
          onRetrySop={sopLoad.reload}
          onRetryIndustry={industryLoad.reload}
          onRetryResources={resourcesLoad.reload}
          onNotice={setNotice}
        />
      );
    }
    if (tab === "approvals") {
      if (approvalGatesLoad.error) return <ErrorPanel state={approvalGatesLoad.error} onRetry={approvalGatesLoad.reload} />;
      return <ApprovalGatesView items={approvalGatesLoad.data ?? []} loading={approvalGatesLoad.loading} onDecide={(workflowId, gateId, decision) => {
        void api?.decideApprovalGate(workflowId, gateId, decision, "").then((result) => {
          if (!result.ok) { setNotice(result.message); return; }
          approvalGatesLoad.reload();
          setNotice(`Gate ${decision}.`);
        });
      }} />;
    }
    if (tab === "audit") {
      if (auditLoad.error) return <ErrorPanel state={auditLoad.error} onRetry={auditLoad.reload} />;
      return (
        <AuditLogView
          items={auditLoad.data ?? []}
          loading={auditLoad.loading}
          admin={auditAdminLoad.data ?? null}
          onReload={() => { auditLoad.reload(); auditAdminLoad.reload(); }}
          onNotice={setNotice}
        />
      );
    }
    if (tab === "workbook") {
      if (engagementsLoad.error) return <ErrorPanel state={engagementsLoad.error} onRetry={engagementsLoad.reload} />;
      return (
        <section className={`elevation-panel${workbookFlash ? " elevation-panel-flash" : ""}`}>
          <h2>Financial Workbook & CIM</h2>
          <p className="meta">{engagementChooser?.reason === "import" ? "Choose the engagement that should receive this import. Halo will identify each document after you confirm the destination." : "Open an engagement to edit spreads, import financials from C:\\ or Elevation Google Drive, and build the CIM."}</p>
          <table className="elevation-table">
            <thead><tr><th>Engagement</th><th>Stage</th><th></th></tr></thead>
            <tbody>
              {(engagementsLoad.data ?? []).map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>{row.stage}</td>
                  <td><button className="text-btn primary" type="button" onClick={() => {
                    if (engagementChooser?.reason === "import") {
                      void finishHaloImport(row.id, engagementChooser.previews ?? [], engagementChooser.driveFiles ?? []);
                      return;
                    }
                    openWorkbookForEngagement(row.id, engagementChooser?.previews);
                  }}>Open Workbook & CIM</button></td>
                </tr>
              ))}
              {(engagementsLoad.data ?? []).length === 0 && <tr><td colSpan={3}>No engagements yet.</td></tr>}
            </tbody>
          </table>
        </section>
      );
    }
    return null;
  }

  const awaiting = awaitingReplyCount((questionsLoad.data ?? []) as WebOsQuestionThread[]);
  const railCollapsed = railState.collapsed;
  const railWidth = visibleLeftRailWidth(railState);

  function startClaudeSignIn() {
    setClaudeLoginStatus(CLAUDE_SIGN_IN_OPENING);
    void window.hermesDesk.subscriptionLogin("claude").then(async () => {
      const status = await window.hermesDesk.subscriptionStatus();
      setClaudeAuth(status.claude);
      setClaudeLoginStatus(status.claude === "signed-in" ? "Claude signed in" : "Finish Claude sign-in in the browser, then return here.");
    }).catch((error: unknown) => {
      setClaudeLoginStatus(error instanceof Error ? error.message : "Claude sign-in could not start.");
    });
  }

  function renderNavButton(item: { id: Tab; label: string }) {
    const badge = item.id === "inbox" && awaiting > 0 ? awaiting : 0;
    return (
      <button
        key={item.id}
        type="button"
        className={tab === item.id && !openEngagementId && !openClientId ? "on" : ""}
        title={item.label}
        aria-label={item.label}
        onClick={() => leaveEngagement(item.id)}
      >
        <span className="elevation-nav-icon" aria-hidden="true"><ElevationNavIcon id={item.id} /></span>
        <span className="elevation-nav-label">{item.label}</span>
        {badge ? <span className="elevation-nav-badge">{badge}</span> : null}
      </button>
    );
  }

  return (
    <div
      className={railCollapsed ? "elevation-shell elevation-shell-rail collapsed" : "elevation-shell elevation-shell-rail"}
      style={{ "--elevation-rail-width": `${railWidth}px` } as CSSProperties}
    >
      <aside className="elevation-sidebar" aria-label="Elevation HFC">
        <div className="elevation-sidebar-head">
          <button className="elevation-brand elevation-home-reset" type="button" title="Elevation HFC" onClick={resetWorkspaceHome}>
            <span className="elevation-mark" aria-hidden="true">E</span>
            <span className="elevation-brand-copy">
              <strong>Elevation HFC</strong>
              <span>Workspace Home</span>
            </span>
          </button>
          <button
            className="rail-collapse"
            type="button"
            aria-label={railCollapsed ? "Expand Elevation sidebar" : "Collapse Elevation sidebar"}
            title={railCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setRailState((current) => current.collapsed ? expandLeftRail(current) : collapseLeftRail(current))}
          ><PanelIcon /></button>
        </div>
        <nav className="elevation-tabs elevation-sidebar-nav" aria-label="Elevation sections">
          {PRIMARY_TABS.map((item) => renderNavButton(item))}
          <div className="elevation-nav-group">
            <button
              type="button"
              className="elevation-nav-group-toggle"
              aria-expanded={libraryOpen}
              title="Library"
              onClick={() => setLibraryOpen((open) => !open)}
            >Library</button>
            {libraryOpen || railCollapsed ? LIBRARY_TABS.map((item) => renderNavButton(item)) : null}
          </div>
          <div className="elevation-nav-group">
            <button
              type="button"
              className="elevation-nav-group-toggle"
              aria-expanded={governanceOpen}
              title="Governance"
              onClick={() => setGovernanceOpen((open) => !open)}
            >Governance</button>
            {governanceOpen || railCollapsed ? GOVERNANCE_TABS.map((item) => renderNavButton(item)) : null}
          </div>
        </nav>
        <div className="elevation-status-footer">
          <button
            type="button"
            className="elevation-status-dot"
            aria-expanded={statusOpen}
            aria-label="Workspace status"
            title="Workspace status"
            onClick={() => setStatusOpen((open) => !open)}
          >
            <span className={claudeAuth === "signed-out" ? "elevation-status-amber" : "elevation-status-ok"} />
            Status
          </button>
          {statusOpen ? (
            <div className="elevation-status-popover" role="dialog" aria-label="Workspace status">
              <p>{auth?.signedIn ? "Supabase Synced" : "Supabase · Sign in"}</p>
              <p>Elevate Web OS live</p>
              {claudeAuth === "signed-out" ? (
                <button type="button" className="elevation-claude-signin" onClick={startClaudeSignIn}>
                  {claudeLoginStatus || "Claude signed out — Sign in"}
                </button>
              ) : (
                <p>{claudeAuth === "signed-in" ? "Claude signed in" : "Claude status unavailable"}</p>
              )}
            </div>
          ) : null}
        </div>
      </aside>
      <SplitPaneDivider
        side="left"
        onResize={(delta) => setRailState((current) => applyLeftRailDrag(current, delta))}
        onReset={() => setRailState({ width: 280, collapsed: false })}
      />
      <div className="elevation-main">
      {notice && <p className="elevation-notice" role="status">{notice}</p>}
      {drivePickerOpen && (
        <ElevationDrivePicker
          files={driveFiles}
          loading={driveLoading}
          error={driveError}
          query={driveQuery}
          onQuery={(value) => {
            setDriveQuery(value);
            loadCommandDriveFiles(value);
          }}
          onCancel={() => {
            setDrivePickerOpen(false);
            setNotice("Cancelled");
          }}
          onPick={(files) => {
            setDrivePickerOpen(false);
            beginImportHandoff([], files);
          }}
        />
      )}
      {destinationConfirm && (
        <div className="elevation-dialog elevation-destination-confirm" role="dialog" aria-label="Confirm import destination">
          <h3>Confirm destination engagement</h3>
          <p>Halo will identify each selected document. Financial statements spread into this engagement's workbook. Other documents are filed and summarized for review without writing financial figures.</p>
          <ul className="elevation-pick-list">
            {activeEngagements().map((row) => (
              <li key={row.id}>
                <button
                  className={`text-btn${destinationId === row.id ? " primary" : ""}`}
                  type="button"
                  aria-pressed={destinationId === row.id}
                  onClick={() => setDestinationId(row.id)}
                >
                  {row.name}
                </button>
              </li>
            ))}
          </ul>
          <div className="row-actions">
            <button
              className="text-btn primary"
              type="button"
              disabled={!destinationId}
              onClick={() => {
                const pending = destinationConfirm;
                setDestinationConfirm(null);
                void finishHaloImport(destinationId, pending.previews, pending.driveFiles);
              }}
            >
              Confirm destination
            </button>
            <button className="text-btn" type="button" onClick={() => { setDestinationConfirm(null); setNotice("Cancelled"); }}>Cancel</button>
          </div>
        </div>
      )}
      <div className="elevation-body" ref={bodyRef}>{renderBody()}</div>
      <footer className="elevation-footer meta">Live advisor data from this laptop · files from {config.localWorkingFolder} or Elevation Google Drive</footer>
      </div>
      <ElevationAskHaloDrawer
        snapshot={workspaceSnapshot}
        engagementId={openEngagementId}
        onNavigate={onHaloNavigate}
        onNotice={setNotice}
        onStartDealBuild={(files, instructions) => {
          setBuilderFiles(files);
          setBuilderInstructions(instructions);
          setBuilderOpen(true);
        }}
      />
      <ElevationDealBuilder
        open={builderOpen}
        seedFiles={builderFiles}
        seedInstructions={builderInstructions}
        onClose={() => setBuilderOpen(false)}
        onNotice={setNotice}
        onOpenEngagement={(id) => {
          setBuilderOpen(false);
          engagementsLoad.reload();
          command.reload();
          openEngagement(id);
        }}
      />
      {deleteTarget && (
        <ElevationDeleteModal
          engagementName={deleteTarget.name}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => { setDeleteTarget(null); setDeleteError(""); }}
          onConfirm={(typed) => {
            setDeleteBusy(true);
            void api?.deleteEngagement(deleteTarget.id, typed).then((result) => {
              setDeleteBusy(false);
              if (!result.ok) { setDeleteError(result.message); return; }
              setNotice(`${deleteTarget.name} deleted.`);
              setDeleteTarget(null);
              if (openEngagementId === deleteTarget.id) {
                setOpenEngagementId(null);
                setDetail(null);
              }
              engagementsLoad.reload();
              command.reload();
            });
          }}
        />
      )}
    </div>
  );
}

function CommandCenterView({ data, onNew, onNewDealWithHalo, onOpenEngagement, onImportFromLocal, onElevationGoogleDrive }: {
  data: ElevationCommandCenter;
  onNew: () => void;
  onNewDealWithHalo: () => void;
  onOpenEngagement: (id: string, tab?: "checklist") => void;
  onImportFromLocal: () => void;
  onElevationGoogleDrive: () => void;
}) {
  const { kpis } = data;
  return (
    <div className="elevation-command">
      <div className="elevation-command-head">
        <div>
          <h2>Command Center</h2>
          <p>Live KPIs, active engagements and recent Elevate Web OS uploads.</p>
        </div>
        <div className="row-actions">
          <button className="text-btn" type="button" onClick={onImportFromLocal}>Import from C:\</button>
          <button className="text-btn" type="button" onClick={onElevationGoogleDrive}>Elevation Google Drive</button>
          <button className="text-btn" type="button" onClick={onNew}>+ New Engagement</button>
          <button className="text-btn primary" type="button" onClick={onNewDealWithHalo}>New Deal with Halo</button>
        </div>
      </div>
      <button className="elevation-dropzone elevation-dropzone-inline" type="button" onClick={onNewDealWithHalo}>
        Drop files here or choose New Deal with Halo to build a sell-side, buy-side, or loan origination engagement.
      </button>
      <div className="elevation-kpis">
        <KpiCard title="Active Engagements" value={String(kpis.activeEngagements)} note={kpis.activeEngagementsNote} />
        <KpiCard title="Pipeline Value" value={formatMoney(kpis.pipelineValue)} note={`Across ${kpis.pipelineOpportunities} opportunities`} />
        <KpiCard title="New Elevate Web OS Uploads" value={String(kpis.newPortalUploads)} note="Recent client files" />
        <KpiCard title="Awaiting Approval" value={String(kpis.awaitingApproval)} note="Client documents" />
      </div>
      <BusinessDashboard rows={data.engagements} onOpen={onOpenEngagement} />
      <div className="elevation-split">
        <EngagementTable title="Active engagements" rows={data.engagements} onOpen={onOpenEngagement} />
        <UploadList uploads={data.uploads} />
      </div>
    </div>
  );
}

function KpiCard({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="elevation-kpi">
      <span className="meta">{title}</span>
      <strong>{value}</strong>
      <span className="meta">{note}</span>
    </div>
  );
}

function EngagementTable({ title, rows, onOpen, onArchive, onRestore, onDelete }: {
  title: string;
  rows: ElevationEngagement[];
  onOpen?: (id: string) => void;
  onArchive?: (row: ElevationEngagement) => void;
  onRestore?: (row: ElevationEngagement) => void;
  onDelete?: (row: ElevationEngagement) => void;
}) {
  const actions = Boolean(onArchive || onRestore || onDelete);
  return (
    <section className="elevation-panel">
      <h3>{title}</h3>
      <table className="elevation-table">
        <thead><tr><th>Engagement</th><th>Stage</th><th>Value</th><th>Next step</th>{actions ? <th>Actions</th> : null}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={onOpen ? "elevation-click-row" : ""} onClick={onOpen ? () => onOpen(row.id) : undefined}>
              <td>{row.name}</td>
              <td><span className="elevation-pill">{row.archived ? "Archived" : row.stage}</span></td>
              <td>{formatMoney(row.value)}</td>
              <td>{row.nextStep || "—"}</td>
              {actions ? (
                <td className="elevation-row-actions" onClick={(event) => event.stopPropagation()}>
                  {onRestore ? <button className="text-btn" type="button" onClick={() => onRestore(row)}>Restore</button> : null}
                  {onArchive ? <button className="text-btn" type="button" onClick={() => onArchive(row)}>Archive</button> : null}
                  {onDelete ? <button className="text-btn danger" type="button" onClick={() => onDelete(row)}>Delete</button> : null}
                </td>
              ) : null}
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={actions ? 5 : 4}>No engagements yet.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function UploadList({ uploads }: { uploads: ElevationCommandCenter["uploads"] }) {
  return (
    <section className="elevation-panel">
      <h3>Recent Elevate Web OS uploads</h3>
      <ul className="elevation-uploads">
        {uploads.map((row) => (
          <li key={row.id}>
            <span className="elevation-file-kind">{row.kind}</span>
            <span className="elevation-upload-copy">
              <strong>{row.fileName}</strong>
              <span className="meta">{row.clientName}</span>
            </span>
          </li>
        ))}
        {uploads.length === 0 && <li className="meta">No uploads reported yet.</li>}
      </ul>
    </section>
  );
}

function EngagementsView({
  rows, loading, search, onSearch, onOpen, newName, onNewName, onCreate,
  listView, onListView, onNewDealWithHalo, onArchive, onRestore, onDelete,
}: {
  rows: ElevationEngagement[];
  loading: boolean;
  search: string;
  onSearch: (value: string) => void;
  onOpen: (id: string) => void;
  newName: string;
  onNewName: (value: string) => void;
  onCreate: () => void;
  listView: ElevationEngagementListView;
  onListView: (view: ElevationEngagementListView) => void;
  onNewDealWithHalo: () => void;
  onArchive: (row: ElevationEngagement) => void;
  onRestore: (row: ElevationEngagement) => void;
  onDelete: (row: ElevationEngagement) => void;
}) {
  return (
    <div className="elevation-engagements">
      <div className="elevation-toolbar">
        <input aria-label="Search engagements" className="elevation-search" placeholder="Search engagements" value={search} onChange={(event) => onSearch(event.target.value)} />
        <input aria-label="New engagement name" placeholder="New engagement name" value={newName} onChange={(event) => onNewName(event.target.value)} />
        <button className="text-btn primary" type="button" onClick={onCreate} disabled={!newName.trim()}>Create</button>
        <button className="text-btn primary" type="button" onClick={onNewDealWithHalo}>New Deal with Halo</button>
      </div>
      <div className="elevation-view-toggle" role="tablist" aria-label="Engagement list filter">
        <button type="button" className={listView === "active" ? "on" : ""} onClick={() => onListView("active")}>Active</button>
        <button type="button" className={listView === "archived" ? "on" : ""} onClick={() => onListView("archived")}>Archived</button>
      </div>
      {loading ? <p className="meta">Loading engagements…</p> : (
        <EngagementTable
          title={listView === "archived" ? "Archived engagements" : "Active engagements"}
          rows={rows}
          onOpen={onOpen}
          onArchive={listView === "active" ? onArchive : undefined}
          onRestore={listView === "archived" ? onRestore : undefined}
          onDelete={onDelete}
        />
      )}
    </div>
  );
}

function BusinessDashboard({ rows, onOpen }: { rows: ElevationEngagement[]; onOpen: (id: string, tab?: "checklist") => void }) {
  const groups = new Map<string, ElevationEngagement[]>();
  for (const row of rows) {
    const key = row.name;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const [needed, setNeeded] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    const load = window.hermesDesk.elevation?.clientPipeline;
    if (!load) return;
    void load().then((result) => {
      if (!live || !result?.ok) return;
      setNeeded(Object.fromEntries(result.data.stillNeeded.map((row) => [row.dealId, row.stillNeeded])));
    });
    return () => { live = false; };
  }, [rows]);
  return (
    <section className="elevation-panel">
      <h2>Businesses</h2>
      <p>Each business shows how many checklist items are still needed. Request opens that checklist.</p>
      {[...groups.entries()].map(([name, deals]) => (
        <div key={name}>
          <h3>{name}</h3>
          <ul>
            {deals.map((deal) => (
              <li key={deal.id}>
                <button type="button" className="text-btn" onClick={() => onOpen(deal.id)}>{deal.name}</button>
                <span> · {deal.stage} · Still needed {needed[deal.id] ?? "…"}</span>
                <button type="button" className="text-btn" onClick={() => onOpen(deal.id, "checklist")}>Request</button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function ClientsView({ rows, loading, search, onSearch, onOpen, onOpenDeal }: {
  rows: ElevationClient[];
  loading: boolean;
  search: string;
  onSearch: (value: string) => void;
  onOpen: (id: string) => void;
  onOpenDeal: (id: string) => void;
}) {
  return (
    <section className="elevation-panel">
      <h2>Clients</h2>
      <p className="meta">Search by name, email, phone, or business, then open a client dashboard.</p>
      <div className="elevation-toolbar">
        <input
          aria-label="Search clients"
          className="elevation-search"
          placeholder="Search clients"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
      </div>
      {loading ? <p className="meta">Loading clients…</p> : (
        <table className="elevation-table">
          <thead><tr><th>Name</th><th>Company</th><th>Email</th><th>Phone</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="elevation-click-row" onClick={() => onOpen(row.id)}>
                <td>{row.name}</td>
                <td>{row.company || row.businessName || "—"}</td>
                <td>{row.email || "—"}</td>
                <td>{row.phone || "—"}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4}>{search.trim() ? "No clients match that search." : "No clients yet."}</td></tr>}
          </tbody>
        </table>
      )}
      <h3>Client groups</h3>
      <p>Files stay on each engagement. A group is the same contact email across deals. Nothing here deletes an engagement or a file.</p>
      <ClientGroupList clients={rows} onOpen={onOpenDeal} />
    </section>
  );
}

function ClientGroupList({ clients, onOpen }: { clients: ElevationClient[]; onOpen: (id: string) => void }) {
  const [groups, setGroups] = useState<{ key: string; email: string; deals: { id: string; businessName: string; contactName: string }[] }[]>([]);
  useEffect(() => {
    const load = window.hermesDesk.elevation?.clientPipeline;
    if (!load) return;
    void load().then((result) => {
      if (result?.ok) setGroups(result.data.groups);
    });
  }, []);
  const shown = groups.length ? groups : clientGroups(clients).map((group) => ({
    key: group.key,
    email: group.email,
    deals: group.clients.map((client) => ({ id: client.id, businessName: client.company || client.businessName || client.name, contactName: client.name })),
  }));
  return (
    <ul>
      {shown.map((group) => (
        <li key={group.key}>
          <strong>{group.email || "No email on file"}</strong>
          <ul>
            {group.deals.map((deal) => (
              <li key={deal.id}>
                <button type="button" className="text-btn" onClick={() => onOpen(deal.id)}>{deal.businessName}</button>
                <span> · {deal.contactName || "No contact on file"}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function PipelineView({ stages, engagements, loading, onOpen, onStage }: { stages: ElevationPipelineStage[]; engagements: ElevationEngagement[]; loading: boolean; onOpen: (id: string) => void; onStage: (id: string, stage: string) => void }) {
  const columns = [...new Set([...stages.map((row) => row.stage), ...engagements.map((row) => row.stage)])];
  return (
    <section className="elevation-panel">
      <h2>Pipeline</h2>
      <p>Engagements by stage. Change a stage from the deal card.</p>
      {loading ? <p className="meta">Loading pipeline…</p> : (
        <div className="elevation-loan-board">
          {columns.map((stage) => {
            const deals = engagements.filter((row) => row.stage === stage);
            return (
              <section key={stage}>
                <h3>{stage} · {deals.length}</h3>
                {deals.map((deal) => (
                  <div key={deal.id}>
                    <button type="button" className="text-btn" onClick={() => onOpen(deal.id)}>{deal.name}</button>
                    <p>{formatMoney(deal.value)}</p>
                    <label>Stage
                      <select value={deal.stage} onChange={(event) => onStage(deal.id, event.target.value)}>
                        {columns.map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </label>
                  </div>
                ))}
              </section>
            );
          })}
          {columns.length === 0 ? <p>No pipeline stages yet.</p> : null}
        </div>
      )}
    </section>
  );
}

function inboxSourceBadge(source: ElevationInboxSource): string {
  if (source === "client_upload") return "Client Upload";
  if (source === "approval") return "Approval";
  if (source === "invitation") return "Inbound";
  return "Inbound";
}

function InboxView({
  items, loading, inboxError, onRetryInbox, questions, questionsLoading, questionsError, onRetryQuestions, onReply, onOpen,
}: {
  items: ElevationInboxItem[];
  loading: boolean;
  inboxError: { message: string; retryable: boolean } | null;
  onRetryInbox: () => void;
  questions: WebOsQuestionThread[];
  questionsLoading: boolean;
  questionsError: string | null;
  onRetryQuestions: () => void;
  onReply: (dealId: string, reply: string) => Promise<{ ok: boolean; message?: string }>;
  onOpen: (item: ElevationInboxItem) => void;
}) {
  return (
    <div className="elevation-inbox-stack">
    <section className="elevation-panel">
      <h2>Client questions</h2>
      <p className="meta">Questions from Elevate Web OS. Reply here and the client is emailed.</p>
      <ElevationClientQuestions
        threads={questions}
        loading={questionsLoading}
        error={questionsError}
        replyLabel="Reply"
        sendLabel="Send reply"
        empty="No client questions waiting."
        onRetry={onRetryQuestions}
        onReply={onReply}
      />
    </section>
    <section className="elevation-panel">
      <h2>Inbox</h2>
      <p className="meta">Actionable client uploads and inbound approvals — not the full audit log.</p>
      {inboxError && (
        <div className="elevation-error elevation-inbox-error" role="alert">
          <p>{inboxError.message}</p>
          {inboxError.retryable && <button className="text-btn primary" type="button" onClick={onRetryInbox}>Retry</button>}
        </div>
      )}
      {loading ? <p className="meta">Loading inbox…</p> : (
        <ul className="elevation-list elevation-inbox-list">
          {items.map((row) => (
            <li key={row.id}>
              <button className="elevation-inbox-item" type="button" onClick={() => onOpen(row)}>
                <span className="elevation-pill">{inboxSourceBadge(row.source)}</span>
                <span className="elevation-inbox-copy">
                  <strong>{row.title}</strong>
                  <span className="meta">{row.subtitle}</span>
                  {row.createdAt && <span className="meta">{new Date(row.createdAt).toLocaleString()}</span>}
                </span>
                <span className="meta">{row.status}</span>
              </button>
            </li>
          ))}
          {items.length === 0 && (
            <li className="meta elevation-inbox-empty">
              No unread client uploads or inbound messages yet — new Elevate Web OS files and approvals will appear here.
            </li>
          )}
        </ul>
      )}
    </section>
    </div>
  );
}

function ApprovalGatesView({ items, loading, onDecide }: { items: ElevationApprovalGate[]; loading: boolean; onDecide: (workflowId: string, gateId: string, decision: "approved" | "rejected") => void }) {
  return (
    <section className="elevation-panel">
      <h2>Approvals</h2>
      {loading ? <p className="meta">Loading approval gates…</p> : (
        <ul className="elevation-list">
          {items.map((row) => (
            <li key={`${row.workflowId}-${row.id}`}>
              <strong>{row.workflowName} · {row.gateName}</strong>
              <p className="meta">{row.stageName} · {row.status}{row.decidedBy ? ` · ${row.decidedBy}` : ""}</p>
              <div className="row-actions">
                <button className="text-btn" type="button" onClick={() => onDecide(row.workflowId, row.id, "approved")}>Approve</button>
                <button className="text-btn" type="button" onClick={() => onDecide(row.workflowId, row.id, "rejected")}>Reject</button>
              </div>
            </li>
          ))}
          {items.length === 0 && <li className="meta">No workflow gates configured yet.</li>}
        </ul>
      )}
    </section>
  );
}

function AuditLogView({
  items, loading, admin, onReload, onNotice,
}: {
  items: ElevationAuditEntry[];
  loading: boolean;
  admin: { admin: boolean; locked: boolean } | null;
  onReload: () => void;
  onNotice: (message: string) => void;
}) {
  const api = window.hermesDesk.elevation;
  const [confirm, setConfirm] = useState("");
  const locked = Boolean(admin?.locked);
  return (
    <section className="elevation-panel">
      <h2>Audit Log</h2>
      <p className="meta">
        {locked
          ? "The audit log is locked."
          : "Internal testing mode. The workspace admin can clear this log. Lock it before outside users are invited."}
      </p>
      {admin?.admin ? (
        <div className="elevation-toolbar">
          <button className="text-btn" type="button" onClick={() => void api?.setAuditLock(!locked).then((result) => {
            if (!result.ok) { onNotice(result.message); return; }
            onNotice(locked ? "Audit log unlocked." : "Audit log locked.");
            onReload();
          })}>{locked ? "Unlock audit log" : "Lock audit log"}</button>
          {locked ? null : (
            <>
              <input aria-label="Type CLEAR AUDIT LOG to confirm" placeholder="Type CLEAR AUDIT LOG to confirm" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
              <button className="text-btn danger fill" type="button" disabled={confirm.trim() !== "CLEAR AUDIT LOG"} onClick={() => void api?.clearAuditLog(confirm).then((result) => {
                if (!result.ok) { onNotice(result.message); return; }
                setConfirm("");
                onNotice("Audit log cleared.");
                onReload();
              })}>Clear audit log</button>
            </>
          )}
        </div>
      ) : null}
      {admin?.admin && !locked ? (
        <p className="meta">Clear audit log removes the activity and portal rows shown here for this workspace. Engagements, documents, forms, templates, resources, skills, and settings stay.</p>
      ) : null}
      {loading ? <p className="meta">Loading audit log…</p> : (
        <ul className="elevation-list">
          {items.map((row) => (
            <li key={`${row.source}-${row.id}`}>
              <strong>{row.title}</strong>
              <p>{row.detail}</p>
              <span className="meta">{row.kind} · {formatAuditWhen(row.createdAt)}</span>
              {row.steps?.length ? (
                <ol>
                  {row.steps.map((step) => <li key={step.id}><strong>{step.title}</strong><p>{step.detail}</p></li>)}
                </ol>
              ) : null}
            </li>
          ))}
          {items.length === 0 && <li className="meta">No audit events yet.</li>}
        </ul>
      )}
    </section>
  );
}