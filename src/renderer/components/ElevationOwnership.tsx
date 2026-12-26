import { useCallback, useEffect, useState } from "react";

type OwnerRow = { name: string; percent: number | null; guarantor: boolean };

export function ElevationOwnership({ dealId }: { dealId: string }) {
  const [rows, setRows] = useState<OwnerRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reload = useCallback(() => {
    const load = window.hermesDesk.elevation?.dealOwnership;
    if (!load) { setError("Ownership could not be loaded."); return; }
    void load(dealId).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Ownership could not be loaded."); return; }
      setError("");
      setRows(result.data.length ? result.data : [{ name: "", percent: null, guarantor: false }]);
    });
  }, [dealId]);
  useEffect(() => { reload(); }, [reload]);
  const total = rows.reduce((sum, row) => sum + (row.percent ?? 0), 0);
  return (
    <section className="elevation-panel">
      <h2>Ownership and guarantors</h2>
      <p>Ownership on file totals {total}%. A guarantor is saved with the person. The map is not complete until the percentages reach 100.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {notice ? <p className="elevation-notice" role="status">{notice}</p> : null}
      {rows.map((row, index) => (
        <div key={`${row.name}-${index}`} className="elevation-loan-form">
          <label>Name<input value={row.name} maxLength={120} onChange={(event) => setRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} /></label>
          <label>Percent<input value={row.percent ?? ""} inputMode="decimal" onChange={(event) => {
            const raw = event.target.value.trim();
            const percent = raw === "" ? null : Number(raw);
            setRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, percent: percent != null && Number.isFinite(percent) ? percent : null } : item));
          }} /></label>
          <label className="elevation-loan-check"><input type="checkbox" checked={row.guarantor} onChange={(event) => setRows((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, guarantor: event.target.checked } : item))} /> Guarantor</label>
        </div>
      ))}
      <button type="button" className="text-btn" onClick={() => setRows((current) => [...current, { name: "", percent: null, guarantor: false }])}>Add owner</button>
      <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.saveDealOwnership?.(dealId, rows).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "Ownership could not be saved."); return; }
          setNotice("Ownership map saved.");
          setRows(result.data);
        });
      }}>Save ownership</button>
    </section>
  );
}
