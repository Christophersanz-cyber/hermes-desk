import { useMemo, useState } from "react";
import { DATA_ROOM_FOLDERS, groupDataRoomDocuments, type ElevationDataRoomDocument } from "../../shared/data-room";

export function ElevationDataRoom({
  rows,
  loading,
  engagements,
  onReload,
  onNotice,
}: {
  rows: ElevationDataRoomDocument[];
  loading: boolean;
  engagements: Array<{ id: string; name: string }>;
  onReload: () => void;
  onNotice: (message: string) => void;
}) {
  const api = window.hermesDesk.elevation;
  const [search, setSearch] = useState("");
  const [engagementId, setEngagementId] = useState(engagements[0]?.id ?? "");
  const [folder, setFolder] = useState<string>("Financials");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => `${row.name} ${row.folder} ${row.engagementName} ${row.clientShare} ${row.buyerShare}`.toLowerCase().includes(q));
  }, [rows, search]);
  const groups = groupDataRoomDocuments(filtered);

  async function openDocument(row: ElevationDataRoomDocument) {
    const saved = await api?.saveDocumentToLocal(row.engagementId, row.id);
    if (!saved?.ok) {
      onNotice(saved?.message ?? "The document could not be opened.");
      return;
    }
    await api?.openLocalFile(saved.data.file);
  }

  return (
    <section className="elevation-panel">
      <h2>Data Room</h2>
      <p className="meta">Deal documents grouped by engagement and folder. Sharing labels show current client and buyer access. Upload does not change sharing. Forms, templates, and resources stay in their own sections.</p>
      <div className="elevation-toolbar">
        <input className="elevation-search" placeholder="Search documents" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="Upload engagement" value={engagementId} onChange={(event) => setEngagementId(event.target.value)}>
          {engagements.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select aria-label="Upload folder" value={folder} onChange={(event) => setFolder(event.target.value)}>
          {DATA_ROOM_FOLDERS.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <button
          className="text-btn primary"
          type="button"
          disabled={!engagementId}
          onClick={() => void api?.uploadDocumentsFromLocal(engagementId, folder).then((result) => {
            if (!result.ok) { onNotice(result.message); return; }
            onNotice(result.data.length ? "Document uploaded." : "No file selected.");
            onReload();
          })}
        >
          Upload
        </button>
      </div>
      {loading ? <p className="meta">Loading Data Room…</p> : groups.length === 0 ? <p className="meta">No deal documents yet.</p> : groups.map((group) => (
        <section key={group.engagementId || group.engagementName} className="elevation-panel">
          <h3>{group.engagementName}</h3>
          {group.folders.map((folderGroup) => (
            <div key={folderGroup.folder}>
              <h4>{folderGroup.folder}</h4>
              <table className="elevation-table">
                <thead><tr><th>Document</th><th>Client</th><th>Buyer</th><th></th></tr></thead>
                <tbody>
                  {folderGroup.documents.map((row) => (
                    <tr key={row.id}>
                      <td>{row.name}</td>
                      <td>{row.clientShare}</td>
                      <td>{row.buyerShare}</td>
                      <td>
                        <button className="text-btn" type="button" onClick={() => void openDocument(row)}>Open</button>
                        <button className="text-btn" type="button" onClick={() => void api?.saveDocumentToLocal(row.engagementId, row.id).then((result) => {
                          onNotice(result.ok ? `Saved to ${result.data.file}` : result.message);
                        })}>Download</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      ))}
    </section>
  );
}
