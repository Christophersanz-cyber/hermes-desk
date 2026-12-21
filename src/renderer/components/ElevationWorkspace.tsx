import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  formatMoney,
  type ElevationApproval,
  type ElevationAuthStatus,
  type ElevationClient,
  type ElevationCommandCenter,
  type ElevationDataResult,
  type ElevationEngagement,
  type ElevationEngagementDetail,
  type ElevationInboxItem,
  type ElevationPipelineStage,
  type ElevationWorkspaceConfig,
} from "../../shared/elevation";

type Tab = "command" | "clients" | "engagements" | "workbook" | "pipeline" | "inbox" | "dataroom" | "approvals";

const TABS: { id: Tab; label: string }[] = [
  { id: "command", label: "Command Center" },
  { id: "clients", label: "Clients" },
  { id: "engagements", label: "Engagements" },
  { id: "workbook", label: "Workbook" },
  { id: "pipeline", label: "Pipeline" },
  { id: "inbox", label: "Inbox" },
  { id: "dataroom", label: "Data Room" },
  { id: "approvals", label: "Approvals" },
];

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

export function ElevationWorkspace({ config, onOpenSettings }: { config: ElevationWorkspaceConfig; onOpenSettings: () => void }) {
  const api = window.hermesDesk.elevation;
  const [tab, setTab] = useState<Tab>("command");
  const [auth, setAuth] = useState<ElevationAuthStatus | null>(null);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ElevationEngagementDetail | null>(null);
  const [newName, setNewName] = useState("");
  const [notice, setNotice] = useState("");

  const refreshAuth = useCallback(() => {
    void api?.authStatus().then(setAuth);
  }, [api]);

  useEffect(() => { refreshAuth(); }, [refreshAuth, config.supabaseUrl, config.supabaseAnonKey]);

  const command = useLoad(() => api?.commandCenter() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const engagementsLoad = useLoad(() => api?.engagements(search) ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, search, auth?.signedIn]);
  const clientsLoad = useLoad(() => api?.clients() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const pipelineLoad = useLoad(() => api?.pipeline() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const inboxLoad = useLoad(() => api?.inbox() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);
  const approvalsLoad = useLoad(() => api?.approvals() ?? Promise.resolve({ ok: false, code: "error", message: "Elevation is unavailable.", retryable: false }), [tab, auth?.signedIn]);

  useEffect(() => {
    if (!selectedId || !api) { setDetail(null); return; }
    void api.engagement(selectedId).then((result) => {
      if (result.ok && result.data) setDetail(result.data);
    });
  }, [selectedId, api]);

  function openSettings() {
    onOpenSettings();
  }

  function renderBody(): ReactNode {
    if (!auth?.signedIn) {
      return (
        <div className="elevation-error">
          <strong>Advisor sign-in required</strong>
          <p>{auth?.detail || "Open Settings → Elevation HFC to sign in with your advisor Supabase account."}</p>
          <button className="text-btn primary" type="button" onClick={openSettings}>Open Elevation settings</button>
        </div>
      );
    }
    if (tab === "command") {
      if (command.error) return <ErrorPanel state={command.error} onRetry={command.reload} />;
      if (command.loading) return <p className="meta">Loading command center…</p>;
      return <CommandCenterView data={command.data!} folder={config.localWorkingFolder} onNew={() => setTab("engagements")} />;
    }
    if (tab === "engagements") {
      if (engagementsLoad.error) return <ErrorPanel state={engagementsLoad.error} onRetry={engagementsLoad.reload} />;
      return (
        <EngagementsView
          rows={engagementsLoad.data ?? []}
          loading={engagementsLoad.loading}
          search={search}
          onSearch={setSearch}
          selected={detail}
          selectedId={selectedId}
          onSelect={setSelectedId}
          newName={newName}
          onNewName={setNewName}
          onCreate={() => {
            void api?.createEngagement(newName).then((result) => {
              if (!result.ok) { setNotice(result.message); return; }
              setNewName("");
              engagementsLoad.reload();
              command.reload();
              setSelectedId(result.data.id);
            });
          }}
        />
      );
    }
    if (tab === "clients") {
      if (clientsLoad.error) return <ErrorPanel state={clientsLoad.error} onRetry={clientsLoad.reload} />;
      return <ClientsView rows={clientsLoad.data ?? []} loading={clientsLoad.loading} />;
    }
    if (tab === "pipeline") {
      if (pipelineLoad.error) return <ErrorPanel state={pipelineLoad.error} onRetry={pipelineLoad.reload} />;
      return <PipelineView stages={pipelineLoad.data ?? []} loading={pipelineLoad.loading} />;
    }
    if (tab === "inbox") {
      if (inboxLoad.error) return <ErrorPanel state={inboxLoad.error} onRetry={inboxLoad.reload} />;
      return <InboxView items={inboxLoad.data ?? []} loading={inboxLoad.loading} />;
    }
    if (tab === "approvals") {
      if (approvalsLoad.error) return <ErrorPanel state={approvalsLoad.error} onRetry={approvalsLoad.reload} />;
      return <ApprovalsView items={approvalsLoad.data ?? []} loading={approvalsLoad.loading} />;
    }
    return (
      <div className="elevation-placeholder">
        <strong>{TABS.find((row) => row.id === tab)?.label}</strong>
        <p>More deal-room tools land in a later phase. Command Center, clients, engagements, pipeline, inbox and approvals are live in Phase 1.</p>
      </div>
    );
  }

  return (
    <div className="elevation-shell">
      <header className="elevation-header">
        <div className="elevation-brand">
          <span className="elevation-mark" aria-hidden="true">E</span>
          <div>
            <h1>Elevation HFC</h1>
            <p>Native workspace in My Bot · runs locally on this laptop</p>
          </div>
        </div>
        <div className="elevation-header-status">
          <span className="elevation-live-pill">{auth?.signedIn ? `Supabase Synced · ${auth.projectRef}` : "Supabase · Sign in"}</span>
          <span className="elevation-live-pill">Client Portal Live</span>
        </div>
      </header>
      <nav className="elevation-tabs" aria-label="Elevation sections">
        {TABS.map((item) => (
          <button key={item.id} type="button" className={tab === item.id ? "on" : ""} onClick={() => setTab(item.id)}>{item.label}</button>
        ))}
      </nav>
      {notice && <p className="elevation-notice" role="status">{notice}</p>}
      <div className="elevation-body">{renderBody()}</div>
      <footer className="elevation-footer meta">Live advisor data from Supabase · files from {config.localWorkingFolder} or Elevation Google Drive</footer>
    </div>
  );
}

function CommandCenterView({ data, folder, onNew }: { data: ElevationCommandCenter; folder: string; onNew: () => void }) {
  const { kpis } = data;
  return (
    <div className="elevation-command">
      <div className="elevation-command-head">
        <div>
          <h2>Command Center</h2>
          <p>Live KPIs, active engagements and recent client portal uploads.</p>
        </div>
        <div className="row-actions">
          <button className="text-btn" type="button" onClick={() => void window.hermesDesk.elevation?.openFolder(folder)}>Import from C:\</button>
          <button className="text-btn" type="button" onClick={() => void window.hermesDesk.openSettings()}>Elevation Google Drive</button>
          <button className="text-btn primary" type="button" onClick={onNew}>+ New Engagement</button>
        </div>
      </div>
      <div className="elevation-kpis">
        <KpiCard title="Active Engagements" value={String(kpis.activeEngagements)} note={kpis.activeEngagementsNote} />
        <KpiCard title="Pipeline Value" value={formatMoney(kpis.pipelineValue)} note={`Across ${kpis.pipelineOpportunities} opportunities`} />
        <KpiCard title="New Portal Uploads" value={String(kpis.newPortalUploads)} note="Recent client files" />
        <KpiCard title="Awaiting Approval" value={String(kpis.awaitingApproval)} note="Client documents" />
      </div>
      <div className="elevation-split">
        <EngagementTable title="Active engagements" rows={data.engagements} />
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

function EngagementTable({ title, rows }: { title: string; rows: ElevationEngagement[] }) {
  return (
    <section className="elevation-panel">
      <h3>{title}</h3>
      <table className="elevation-table">
        <thead><tr><th>Engagement</th><th>Stage</th><th>Value</th><th>Next step</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.name}</td>
              <td><span className="elevation-pill">{row.stage}</span></td>
              <td>{formatMoney(row.value)}</td>
              <td>{row.nextStep || "—"}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={4}>No engagements yet.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function UploadList({ uploads }: { uploads: ElevationCommandCenter["uploads"] }) {
  return (
    <section className="elevation-panel">
      <h3>Recent client portal uploads</h3>
      <ul className="elevation-uploads">
        {uploads.map((row) => (
          <li key={row.id}><span className="elevation-file-kind">{row.kind}</span><span><strong>{row.fileName}</strong><span className="meta">{row.clientName}</span></span></li>
        ))}
        {uploads.length === 0 && <li className="meta">No uploads reported yet.</li>}
      </ul>
    </section>
  );
}

function EngagementsView({
  rows, loading, search, onSearch, selected, selectedId, onSelect, newName, onNewName, onCreate,
}: {
  rows: ElevationEngagement[];
  loading: boolean;
  search: string;
  onSearch: (value: string) => void;
  selected: ElevationEngagementDetail | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  newName: string;
  onNewName: (value: string) => void;
  onCreate: () => void;
}) {
  return (
    <div className="elevation-engagements">
      <div className="elevation-toolbar">
        <input aria-label="Search engagements" className="elevation-search" placeholder="Search engagements" value={search} onChange={(event) => onSearch(event.target.value)} />
        <input aria-label="New engagement name" placeholder="New engagement name" value={newName} onChange={(event) => onNewName(event.target.value)} />
        <button className="text-btn primary" type="button" onClick={onCreate} disabled={!newName.trim()}>Create</button>
      </div>
      {loading ? <p className="meta">Loading engagements…</p> : (
        <div className="elevation-split">
          <EngagementTable title="All engagements" rows={rows} />
          <section className="elevation-panel">
            <h3>Detail</h3>
            {!selectedId && <p className="meta">Select an engagement.</p>}
            {selected && (
              <>
                <strong>{selected.name}</strong>
                <p>{selected.summary || "No summary yet."}</p>
                <p className="meta">Stage · {selected.stage}</p>
                <p className="meta">Value · {formatMoney(selected.value)}</p>
                <p className="meta">Client · {selected.clientName || "—"}</p>
                <p className="meta">Next · {selected.nextStep || "—"}</p>
              </>
            )}
            {selectedId && !selected && <p className="meta">Loading detail…</p>}
            <ul className="elevation-pick-list">
              {rows.map((row) => (
                <li key={row.id}><button type="button" className={row.id === selectedId ? "on" : ""} onClick={() => onSelect(row.id)}>{row.name}</button></li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

function ClientsView({ rows, loading }: { rows: ElevationClient[]; loading: boolean }) {
  return (
    <section className="elevation-panel">
      <h2>Clients</h2>
      {loading ? <p className="meta">Loading clients…</p> : (
        <table className="elevation-table">
          <thead><tr><th>Name</th><th>Company</th><th>Email</th><th>Phone</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}><td>{row.name}</td><td>{row.company}</td><td>{row.email}</td><td>{row.phone}</td></tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4}>No clients yet.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
  );
}

function PipelineView({ stages, loading }: { stages: ElevationPipelineStage[]; loading: boolean }) {
  return (
    <section className="elevation-panel">
      <h2>Pipeline</h2>
      {loading ? <p className="meta">Loading pipeline…</p> : (
        <table className="elevation-table">
          <thead><tr><th>Stage</th><th>Deals</th><th>Value</th></tr></thead>
          <tbody>
            {stages.map((row) => (
              <tr key={row.stage}><td>{row.stage}</td><td>{row.count}</td><td>{formatMoney(row.value)}</td></tr>
            ))}
            {stages.length === 0 && <tr><td colSpan={3}>No pipeline stages yet.</td></tr>}
          </tbody>
        </table>
      )}
      <p className="meta">Stage updates apply on the engagements table. Pick a deal under Engagements to edit its stage in a later pass; use API-backed stage writes when IDs are available.</p>
    </section>
  );
}

function InboxView({ items, loading }: { items: ElevationInboxItem[]; loading: boolean }) {
  return (
    <section className="elevation-panel">
      <h2>Inbox</h2>
      {loading ? <p className="meta">Loading inbox…</p> : (
        <ul className="elevation-list">
          {items.map((row) => <li key={row.id}><strong>{row.title}</strong><p>{row.subtitle}</p><span className="meta">{row.status}</span></li>)}
          {items.length === 0 && <li className="meta">Inbox is clear.</li>}
        </ul>
      )}
    </section>
  );
}

function ApprovalsView({ items, loading }: { items: ElevationApproval[]; loading: boolean }) {
  return (
    <section className="elevation-panel">
      <h2>Approvals</h2>
      {loading ? <p className="meta">Loading approvals…</p> : (
        <ul className="elevation-list">
          {items.map((row) => <li key={row.id}><strong>{row.title}</strong><p>{row.clientName}</p><span className="elevation-pill">{row.status}</span></li>)}
          {items.length === 0 && <li className="meta">Nothing awaiting approval.</li>}
        </ul>
      )}
    </section>
  );
}