import { useCallback, useEffect, useState } from "react";
import type { DeskLimitedPartner } from "../../shared/remaining-workflow";

export function ElevationPartners() {
  const [partners, setPartners] = useState<DeskLimitedPartner[]>([]);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [confirm, setConfirm] = useState<Record<string, string>>({});
  const reload = useCallback(() => {
    const load = window.hermesDesk.elevation?.limitedPartners;
    if (!load) { setError("Limited partners could not be loaded."); return; }
    void load().then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Limited partners could not be loaded."); return; }
      setError("");
      setPartners(result.data);
    });
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return (
    <section className="elevation-panel">
      <h2>Limited partners</h2>
      <p>A limited partner stays read-only. Adding an email records that role. It does not create a login or send a message.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      <ul>
        {partners.map((partner) => (
          <li key={partner.email}>
            <p>{partner.email} · read-only</p>
            <label>Type the email to remove
              <input value={confirm[partner.email] ?? ""} onChange={(event) => setConfirm((current) => ({ ...current, [partner.email]: event.target.value }))} />
            </label>
            <button type="button" className="text-btn" onClick={() => {
              void window.hermesDesk.elevation?.limitedPartnerAction?.({ action: "remove", email: partner.email, confirmEmail: confirm[partner.email] ?? "" }).then((result) => {
                if (!result?.ok) { setError(result?.message ?? "The limited partner was not removed."); return; }
                setPartners(result.data);
              });
            }}>Remove</button>
          </li>
        ))}
      </ul>
      <label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.limitedPartnerAction?.({ action: "add", email }).then((result) => {
          if (!result?.ok) { setError(result?.message ?? "The limited partner was not saved."); return; }
          setEmail("");
          setPartners(result.data);
        });
      }}>Add limited partner</button>
    </section>
  );
}
