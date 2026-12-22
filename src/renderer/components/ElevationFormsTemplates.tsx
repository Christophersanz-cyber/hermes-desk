import { useMemo, useState } from "react";
import type { ElevationEngagement, ElevationLibraryItem } from "../../shared/elevation";
import { ADD_TO_DEAL_COPY, REQUEST_FROM_CLIENT_COPY } from "../../shared/elevation-portal-copy";
import { TEMPLATE_CATEGORIES, templateCategoryLabel } from "../../shared/elevation-templates";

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
  const [dealDialog, setDealDialog] = useState<ElevationLibraryItem | null>(null);
  const [requestDialog, setRequestDialog] = useState<ElevationLibraryItem | null>(null);
  const [dealId, setDealId] = useState(deals[0]?.id ?? "");
  const [note, setNote] = useState("");
  const categories = useMemo(() => ["all", ...TEMPLATE_CATEGORIES.map((item) => item.value)], []);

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

  return (
    <section className="elevation-panel elevation-forms-panel">
      <h2>Forms & Templates</h2>
      <p className="meta">
        Advisor templates only. Deal files stay in each engagement Data Room.
        {demo ? " Example rows are labelled Example data." : ""}
      </p>
      <div className="elevation-toolbar">
        <input className="elevation-search" aria-label="Search templates" placeholder="Search templates" value={search} onChange={(event) => onSearch(event.target.value)} />
        <select aria-label="Template category" value={category} onChange={(event) => onCategory(event.target.value)}>
          {categories.map((item) => <option key={item} value={item}>{item === "all" ? "All categories" : templateCategoryLabel(item)}</option>)}
        </select>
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
            <select aria-label="Deal for client request" value={dealId} onChange={(event) => setDealId(event.target.value)}>
              {deals.map((deal) => <option key={deal.id} value={deal.id}>{deal.name}</option>)}
            </select>
          </label>
          <label className="elevation-field">Note (optional)
            <textarea aria-label="Client request note" rows={3} maxLength={400} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div className="row-actions">
            <button className="text-btn primary" type="button" disabled={!dealId} onClick={() => {
              void api?.requestTemplateFromClient(requestDialog.id, dealId, note).then((result) => {
                if (!result.ok) { onNotice(result.message); return; }
                onNotice(`Requested ${result.data.checklistTitle}. ${result.data.portalNote}`);
                setRequestDialog(null);
              });
            }}>Add requested checklist item</button>
            <button className="text-btn" type="button" onClick={() => setRequestDialog(null)}>Cancel</button>
          </div>
        </div>
      )}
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
            onReload();
          });
        }}>Upload from laptop</button>
      </div>
      {loading ? <p className="meta">Loading templates…</p> : (
        <table className="elevation-table">
          <thead><tr><th>Title</th><th>Category</th><th>Description</th><th></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <strong>{row.title}</strong>
                  <div className="meta">{row.fileName}</div>
                </td>
                <td>{templateCategoryLabel(row.category)}</td>
                <td>{row.description || "—"}</td>
                <td className="elevation-row-actions">
                  <button className="text-btn" type="button" onClick={() => void api?.openTemplate(row.id).then((result) => onNotice(result.ok ? `Opened ${result.data.file}` : result.message))}>Open</button>
                  <button className="text-btn" type="button" onClick={() => void api?.downloadTemplate(row.id).then((result) => onNotice(result.ok ? `Saved to ${result.data.file}` : result.message))}>Download</button>
                  <button className="text-btn" type="button" onClick={() => { setDealDialog(row); setDealId(deals[0]?.id ?? ""); }}>Add to deal</button>
                  <button className="text-btn" type="button" onClick={() => { setRequestDialog(row); setDealId(deals[0]?.id ?? ""); setNote(""); }}>Request from client</button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4}>No templates yet. Upload a checklist, form, guide, or workbook.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
  );
}
