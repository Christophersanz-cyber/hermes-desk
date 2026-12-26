import { useEffect, useMemo, useRef, useState } from "react";
import type { ElevationEngagement, ElevationLibraryItem } from "../../shared/elevation";
import { ADD_TO_DEAL_COPY, REQUEST_FROM_CLIENT_COPY } from "../../shared/elevation-portal-copy";
import { TEMPLATE_CATEGORIES, templateCategoryLabel } from "../../shared/elevation-templates";
import { CLIENT_LINK_COPY, SEND_RESEND_HOLD_MS, looksLikeEmail, sendButtonLabel, sendFailureMessage, sendingToCopy, sentToCopy } from "../../shared/client-link";
import { webOsLibraryFileQuery } from "../../shared/web-os-desktop";

export function ElevationFormsTemplates({
  rows,
  loading,
  error,
  search,
  category,
  deals,
  demo = false,
  onSearch,
  onCategory,
  onRetry,
  onNotice,
  onReload,
}: {
  rows: ElevationLibraryItem[];
  loading: boolean;
  error: { message: string; retryable: boolean } | null;
  search: string;
  category: string;
  deals: ElevationEngagement[];
  demo?: boolean;
  onSearch: (value: string) => void;
  onCategory: (value: string) => void;
  onRetry: () => void;
  onNotice: (message: string) => void;
  onReload: () => void;
}) {
  const api = window.hermesDesk.elevation;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [uploadCategory, setUploadCategory] = useState("form");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dealDialog, setDealDialog] = useState<ElevationLibraryItem | null>(null);
  const [removeId, setRemoveId] = useState("");
  const [removeTitle, setRemoveTitle] = useState("");
  const [removeConfirm, setRemoveConfirm] = useState("");
  const [requestDialog, setRequestDialog] = useState<ElevationLibraryItem | null>(null);
  const [dealId, setDealId] = useState(deals[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [emailEdited, setEmailEdited] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [sendError, setSendError] = useState("");
  const [sentHold, setSentHold] = useState(false);
  const sentHoldTimer = useRef<number | null>(null);
  const categories = useMemo(() => ["all", ...TEMPLATE_CATEGORIES.map((item) => item.value)], []);
  const sendPhase = sending ? "sending" : sentTo ? "sent" : "idle";

  useEffect(() => {
    if (!requestDialog || !dealId) return;
    let live = true;
    void api?.engagement(dealId).then((result) => {
      if (!live || emailEdited) return;
      if (result.ok && result.data?.contactEmail) setClientEmail(result.data.contactEmail);
    });
    return () => { live = false; };
  }, [api, dealId, emailEdited, requestDialog]);

  useEffect(() => () => {
    if (sentHoldTimer.current) window.clearTimeout(sentHoldTimer.current);
  }, []);

  if (error) {
    return (
      <div className="elevation-error" role="alert">
        <strong>Forms & Templates</strong>
        <p>{error.message}</p>
        <p className="meta">Templates stay in the library table. Deal documents from the Data Room are not used as a fallback.</p>
        {error.retryable && <button className="text-btn primary" type="button" onClick={onRetry}>Retry</button>}
      </div>
    );
  }

  async function createRequest(sendEmail: boolean) {
    if (!requestDialog || !dealId || sending || (sendEmail && sentHold && sentTo)) return;
    if (sendEmail && !looksLikeEmail(clientEmail)) {
      setSentTo("");
      setSendError(CLIENT_LINK_COPY.needEmail);
      onNotice(CLIENT_LINK_COPY.needEmail);
      return;
    }
    setSending(true);
    setSentTo("");
    setSendError("");
    setSentHold(false);
    try {
      const created = await api?.requestTemplateFromClient(requestDialog.id, dealId, note);
      if (!created?.ok) {
        const message = created?.message ?? "The request could not be added.";
        setSendError(message);
        onNotice(message);
        return;
      }
      if (!sendEmail) {
        onNotice(`Requested ${created.data.checklistTitle}. ${created.data.portalNote}`);
        setRequestDialog(null);
        return;
      }
      const emailed = await api?.sendPortalEmail({
        dealId,
        kind: "document_request",
        email: clientEmail.trim(),
        itemTitle: requestDialog.title,
        message: note.trim() || undefined,
        role: "client",
      });
      if (!emailed?.ok) {
        const message = emailed?.message ?? CLIENT_LINK_COPY.sendFailed;
        setSendError(message);
        onNotice(`Requested ${created.data.checklistTitle}. ${message}`);
        return;
      }
      setSentTo(emailed.to);
      setSentHold(true);
      if (sentHoldTimer.current) window.clearTimeout(sentHoldTimer.current);
      sentHoldTimer.current = window.setTimeout(() => setSentHold(false), SEND_RESEND_HOLD_MS);
      onNotice(`Requested ${created.data.checklistTitle}. ${sentToCopy(emailed.to)}`);
    } catch (error) {
      const message = sendFailureMessage(error);
      setSendError(message);
      onNotice(message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="elevation-panel elevation-forms-panel">
      <h2>Forms & Templates</h2>
      <p className="meta">
        Web OS built-in forms and workspace uploads. Deal files stay in each engagement Data Room.
        {demo ? " Example rows are labelled Example data." : ""}
      </p>
      <div className="row-actions">
        <button className="text-btn" type="button" onClick={() => void api?.openWebOs("/settings?tab=templates")}>Open in Elevate Web OS</button>
      </div>
      <div className="elevation-toolbar">
        <input className="elevation-search" aria-label="Search templates" placeholder="Search templates" value={search} onChange={(event) => onSearch(event.target.value)} />
        <select aria-label="Template category" value={category} onChange={(event) => onCategory(event.target.value)}>
          {categories.map((item) => <option key={item} value={item}>{item === "all" ? "All categories" : templateCategoryLabel(item)}</option>)}
        </select>
        <button className="text-btn primary" type="button" aria-expanded={uploadOpen} onClick={() => setUploadOpen((open) => !open)}>{uploadOpen ? "Cancel upload" : "Upload"}</button>
      </div>
      {dealDialog && (
        <div className="elevation-dialog" role="dialog" aria-label="Add to deal">
          <h3>Add to deal</h3>
          <p>Copy <strong>{dealDialog.title}</strong> into a deal. The original stays in Forms & Templates.</p>
          <p>{ADD_TO_DEAL_COPY}</p>
          <label className="elevation-field">Deal
            <select aria-label="Deal for template copy" value={dealId} onChange={(event) => setDealId(event.target.value)}>
              {deals.map((deal) => <option key={deal.id} value={deal.id}>{deal.name}</option>)}
            </select>
          </label>
          <div className="row-actions">
            <button className="text-btn primary" type="button" disabled={!dealId} onClick={() => {
              void api?.addTemplateToDeal(dealDialog.id, dealId).then((result) => {
                if (!result.ok) { onNotice(result.message); return; }
                onNotice(`Copied ${result.data.name} into the deal Documents tab. The library original is unchanged. ${ADD_TO_DEAL_COPY}`);
                setDealDialog(null);
              });
            }}>Copy to deal documents</button>
            <button className="text-btn" type="button" onClick={() => setDealDialog(null)}>Cancel</button>
          </div>
        </div>
      )}
      {requestDialog && (
        <div className="elevation-dialog" role="dialog" aria-label="Request from client">
          <h3>Request from client</h3>
          <p>Ask for <strong>{requestDialog.title}</strong> on a deal. This files the blank form and a requested checklist item.</p>
          <p>{REQUEST_FROM_CLIENT_COPY}</p>
          <label className="elevation-field">Deal
            <select aria-label="Deal for client request" value={dealId} disabled={sending} onChange={(event) => { setDealId(event.target.value); setEmailEdited(false); setSentTo(""); setSendError(""); setSentHold(false); }}>
              {deals.map((deal) => <option key={deal.id} value={deal.id}>{deal.name}</option>)}
            </select>
          </label>
          <label className="elevation-field">Client email
            <input aria-label="Client email for request" type="email" value={clientEmail} disabled={sending} onChange={(event) => { setEmailEdited(true); setClientEmail(event.target.value); setSentTo(""); setSendError(""); setSentHold(false); }} />
          </label>
          <label className="elevation-field">Note (optional)
            <textarea aria-label="Client request note" rows={3} maxLength={400} value={note} disabled={sending} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div className="row-actions">
            <button className="text-btn primary" type="button" disabled={!dealId || sending || (sentHold && Boolean(sentTo))} onClick={() => void createRequest(true)}>{sendButtonLabel(CLIENT_LINK_COPY.sendRequest, sendPhase)}</button>
            <button className="text-btn" type="button" disabled={!dealId || sending} onClick={() => void createRequest(false)}>Add requested checklist item</button>
            <button className="text-btn" type="button" disabled={sending} onClick={() => setRequestDialog(null)}>Cancel</button>
          </div>
          <div className="elevation-send-feedback">
            {sending ? <p className="elevation-send-banner" role="status">{looksLikeEmail(clientEmail) ? sendingToCopy(clientEmail) : CLIENT_LINK_COPY.sendingRequest}</p> : null}
            {sentTo ? <p className="elevation-send-banner elevation-send-confirm" role="status">{sentToCopy(sentTo)}</p> : null}
            {sendError ? <p className="elevation-send-banner elevation-send-error" role="alert">{sendError}</p> : null}
          </div>
        </div>
      )}
      {loading ? <p className="meta">Loading templates…</p> : (
        <ul className="elevation-library-list">
          {rows.map((row) => (
            <li key={row.id}>
              <div className="elevation-library-copy">
                <strong>{row.title}</strong>
                <div className="meta">{row.fileName}</div>
                <p className="elevation-library-meta">
                  <span>{templateCategoryLabel(row.category)}</span>
                  <span>{row.source === "builtin" ? "Web OS built-in" : "Workspace"}</span>
                  <span>{row.description || "No description"}</span>
                </p>
              </div>
              <div className="elevation-row-actions">
                <button className="text-btn" type="button" onClick={() => void api?.openTemplate(row.id).then((result) => onNotice(result.ok ? `Opened ${result.data.file}` : result.message))}>Open</button>
                <button className="text-btn" type="button" onClick={() => {
                  const download = row.source === "builtin" || row.id.startsWith("builtin:") || row.id.startsWith("shipped:")
                    ? api?.downloadWebOsLibraryFile(webOsLibraryFileQuery({ id: row.id, fileName: row.fileName, kind: row.kind, source: row.source === "builtin" ? "builtin" : "workspace" }))
                    : api?.downloadTemplate(row.id);
                  void download?.then((result) => onNotice(result.ok ? `Saved to ${result.data.file}` : result.message));
                }}>Download / Save to C:\</button>
                <button className="text-btn" type="button" onClick={() => void api?.openWebOs("/settings?tab=templates")}>Open in Elevate Web OS</button>
                <button className="text-btn" type="button" onClick={() => { setDealDialog(row); setDealId(deals[0]?.id ?? ""); }}>Add to deal</button>
                <button className="text-btn" type="button" onClick={() => { setRequestDialog(row); setDealId(deals[0]?.id ?? ""); setNote(""); setClientEmail(""); setEmailEdited(false); setSentTo(""); setSendError(""); setSentHold(false); }}>Request from client</button>
                {row.source === "workspace" && !row.id.startsWith("builtin:") && !row.id.startsWith("shipped:") ? (
                  <button className="text-btn" type="button" onClick={() => { setRemoveId(row.id); setRemoveTitle(row.title); setRemoveConfirm(""); }}>Remove</button>
                ) : null}
              </div>
            </li>
          ))}
          {rows.length === 0 && <li className="meta">No templates yet. Upload a checklist, form, guide, or workbook.</li>}
        </ul>
      )}
      {removeId ? (
        <div className="elevation-template-upload">
          <label className="elevation-field">Type {removeTitle} to remove this workspace template
            <input aria-label="Confirm template title" value={removeConfirm} onChange={(event) => setRemoveConfirm(event.target.value)} />
          </label>
          <button className="text-btn" type="button" onClick={() => void api?.removeWorkspaceTemplate(removeId, removeConfirm).then((result) => {
            onNotice(result.ok ? `Removed ${removeTitle}.` : result.message);
            if (result.ok) { setRemoveId(""); setRemoveConfirm(""); onReload(); }
          })}>Remove template</button>
          <button className="text-btn" type="button" onClick={() => { setRemoveId(""); setRemoveConfirm(""); }}>Cancel</button>
        </div>
      ) : null}
      {uploadOpen ? (
        <div className="elevation-template-upload">
          <label className="elevation-field">Title<input aria-label="Template title" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <p className="meta">Leave the title blank on a single upload to use the file name.</p>
          <label className="elevation-field">Description<input aria-label="Template description" maxLength={400} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
          <label className="elevation-field">Category
            <select aria-label="Upload category" value={uploadCategory} onChange={(event) => setUploadCategory(event.target.value)}>
              {TEMPLATE_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <button className="text-btn primary" type="button" onClick={() => {
            void api?.uploadTemplatesFromLocal({ title, description, category: uploadCategory }).then((result) => {
              if (!result.ok) { onNotice(result.message); return; }
              onNotice(`Uploaded ${result.data.length} template(s).`);
              setTitle("");
              setDescription("");
              setUploadOpen(false);
              onReload();
            });
          }}>Upload templates</button>
        </div>
      ) : null}
    </section>
  );
}
