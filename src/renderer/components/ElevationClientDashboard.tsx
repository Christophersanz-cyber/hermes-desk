import type { ElevationClientDashboard as Dashboard, ElevationPortalAccess } from "../../shared/elevation";
import { formatMoney } from "../../shared/elevation";

function accessStatus(row: ElevationPortalAccess): string {
  if (row.revoked) return "Revoked";
  if (row.ndaSignedAt) return "NDA signed";
  return "Active";
}

function formatActivityTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export function ElevationClientDashboard({
  data,
  loading,
  error,
  onBack,
  onOpenEngagement,
  onRetry,
}: {
  data: Dashboard | null;
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onOpenEngagement: (id: string, tab?: "overview" | "documents" | "portal" | "questions") => void;
  onRetry: () => void;
}) {
  if (loading) return <p className="meta">Loading client…</p>;
  if (error) {
    return (
      <div className="elevation-error" role="alert">
        <p>{error}</p>
        <button className="text-btn primary" type="button" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (!data) {
    return (
      <section className="elevation-panel">
        <button className="text-btn elevation-deal-back" type="button" onClick={onBack}>← Clients</button>
        <p>That client is not in this workspace.</p>
      </section>
    );
  }
  const { client } = data;
  return (
    <div className="elevation-client-dashboard">
      <header className="elevation-deal-head">
        <div>
          <button className="text-btn elevation-deal-back" type="button" onClick={onBack}>← Clients / {client.name}</button>
          <p className="meta">{client.kind || "Client"}{client.company ? ` · ${client.company}` : ""}</p>
        </div>
      </header>
      <section className="elevation-panel">
        <h2>{client.name}</h2>
        <p className="meta">Email · {client.email || "—"}</p>
        <p className="meta">Phone · {client.phone || "—"}</p>
        <p className="meta">Business · {client.businessName || client.company || "—"}</p>
      </section>
      <section className="elevation-panel">
        <h3>Engagements</h3>
        <table className="elevation-table">
          <thead><tr><th>Engagement</th><th>Stage</th><th>Value</th></tr></thead>
          <tbody>
            {data.engagements.map((row) => (
              <tr key={row.id} className="elevation-click-row" onClick={() => onOpenEngagement(row.id, "overview")}>
                <td>{row.name}</td>
                <td><span className="elevation-pill">{row.archived ? "Archived" : row.stage}</span></td>
                <td>{formatMoney(row.value)}</td>
              </tr>
            ))}
            {data.engagements.length === 0 && <tr><td colSpan={3}>No linked engagements yet.</td></tr>}
          </tbody>
        </table>
      </section>
      <section className="elevation-panel">
        <h3>Documents</h3>
        <table className="elevation-table">
          <thead><tr><th>File</th><th>Engagement</th><th>Folder</th></tr></thead>
          <tbody>
            {data.documents.map((row) => (
              <tr key={row.id} className="elevation-click-row" onClick={() => onOpenEngagement(row.engagementId, "documents")}>
                <td>{row.name}</td>
                <td>{row.engagementName}</td>
                <td>{row.folder || "—"}</td>
              </tr>
            ))}
            {data.documents.length === 0 && <tr><td colSpan={3}>No documents on the linked engagements.</td></tr>}
          </tbody>
        </table>
      </section>
      <section className="elevation-panel">
        <h3>Portal invitations and NDAs</h3>
        <table className="elevation-table">
          <thead><tr><th>Contact</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
          <tbody>
            {data.invitations.map((row) => (
              <tr key={row.id} className="elevation-click-row" onClick={() => onOpenEngagement(row.dealId, "portal")}>
                <td>{row.contactName || row.organization || "Invitation"}</td>
                <td>{row.email}</td>
                <td>{row.role}</td>
                <td><span className="elevation-pill">{row.status}</span></td>
              </tr>
            ))}
            {data.access.map((row) => (
              <tr key={`access-${row.id}`} className="elevation-click-row" onClick={() => onOpenEngagement(row.engagementId, "portal")}>
                <td>{row.contactName}</td>
                <td>{row.email}</td>
                <td>{row.role || "—"}</td>
                <td><span className="elevation-pill">{accessStatus(row)}</span></td>
              </tr>
            ))}
            {data.invitations.length === 0 && data.access.length === 0 && (
              <tr><td colSpan={4}>No portal invitations or NDA access rows yet.</td></tr>
            )}
          </tbody>
        </table>
      </section>
      <section className="elevation-panel">
        <h3>Client questions</h3>
        <ul className="elevation-list">
          {data.questions.map((row) => (
            <li key={row.id}>
              <button className="elevation-inbox-item" type="button" onClick={() => onOpenEngagement(row.dealId, "questions")}>
                <span className="elevation-inbox-copy">
                  <strong>{row.businessName}</strong>
                  <span className="meta">{row.preview || "Open the question thread"}</span>
                </span>
                <span className="meta">{row.needsReply ? "Needs reply" : "Replied"}</span>
              </button>
            </li>
          ))}
          {data.questions.length === 0 && <li className="meta">No client questions on these engagements.</li>}
        </ul>
      </section>
      <section className="elevation-panel">
        <h3>Recent activity</h3>
        <ul className="elevation-list">
          {data.activity.map((row) => (
            <li key={`${row.source}-${row.id}`}>
              <strong>{row.title}</strong>
              <p>{row.detail}</p>
              <span className="meta">{row.engagementName} · {formatActivityTime(row.createdAt)}</span>
            </li>
          ))}
          {data.activity.length === 0 && <li className="meta">No recent activity for this client.</li>}
        </ul>
      </section>
    </div>
  );
}
