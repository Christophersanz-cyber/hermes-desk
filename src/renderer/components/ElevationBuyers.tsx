import { useCallback, useEffect, useState } from "react";
import type { DeskBuyersBoard } from "../../shared/buyers-portal";

export function ElevationBuyers({ dealId }: { dealId: string }) {
  const [board, setBoard] = useState<DeskBuyersBoard | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reply, setReply] = useState("");
  const [email, setEmail] = useState("");
  const [when, setWhen] = useState("");
  const [location, setLocation] = useState("");
  const [stage, setStage] = useState("tours");
  const [cpaUrl, setCpaUrl] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [buyerCompany, setBuyerCompany] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerTier, setBuyerTier] = useState("teaser");
  const reload = useCallback(() => {
    const load = window.hermesDesk.elevation?.buyersBoard;
    if (!load) { setError("Buyers could not be loaded."); return; }
    void load(dealId).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Buyers could not be loaded."); return; }
      setError("");
      setBoard(result.data);
    });
  }, [dealId]);
  useEffect(() => { reload(); }, [reload]);
  return (
    <section className="elevation-panel">
      <h2>Buyers</h2>
      <p>Buyer portal access, qualification, questions, and tours on this engagement. No message is emailed from this page.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {notice ? <p className="elevation-notice" role="status">{notice}</p> : null}
      <ul>
        {(board?.buyers ?? []).map((buyer) => (
          <li key={buyer.id}>
            {buyer.organization} · {buyer.contactName} · {buyer.email} · {buyer.tier} · {buyer.ndaSigned ? "NDA signed" : "NDA not signed"}{buyer.revoked ? " · Revoked" : ""}
            {!buyer.revoked ? <button type="button" className="text-btn" onClick={() => {
              void window.hermesDesk.elevation?.buyersAction?.(dealId, { action: "revoke", accessId: buyer.id }).then((result) => {
                if (!result?.ok) { setNotice(result?.message ?? "Buyer access could not be revoked."); return; }
                setNotice("Buyer access revoked.");
                reload();
              });
            }}>Revoke</button> : null}
            {!buyer.revoked && buyer.tier !== "closing" ? <button type="button" className="text-btn" onClick={() => {
              const next = buyer.tier === "teaser" ? "nda" : buyer.tier === "nda" ? "data_room" : "closing";
              void window.hermesDesk.elevation?.buyersAction?.(dealId, { action: "promote", accessId: buyer.id, tier: next }).then((result) => {
                if (!result?.ok) { setNotice(result?.message ?? "Buyer access could not be updated."); return; }
                setNotice("Buyer access updated.");
                reload();
              });
            }}>Raise access</button> : null}
          </li>
        ))}
        {board && board.buyers.length === 0 ? <li>No buyer access on this engagement.</li> : null}
      </ul>
      <h3>Pending buyer invitations</h3>
      <ul>
        {(board?.pendingInvites ?? []).map((invite) => (
          <li key={invite.id}>{invite.organization} · {invite.contactName} · {invite.email} · {invite.tier} · expires {invite.expiresAt}</li>
        ))}
        {board && board.pendingInvites.length === 0 ? <li>No pending buyer invitations.</li> : null}
      </ul>
      <h3>Invite a buyer</h3>
      <p>Creates a buyer portal link on this engagement. The link is not emailed.</p>
      <label>Buyer name<input value={buyerName} maxLength={120} onChange={(event) => setBuyerName(event.target.value)} /></label>
      <label>Company<input value={buyerCompany} maxLength={120} onChange={(event) => setBuyerCompany(event.target.value)} /></label>
      <label>Buyer email<input value={buyerEmail} type="email" maxLength={160} onChange={(event) => setBuyerEmail(event.target.value)} /></label>
      <label>Access
        <select value={buyerTier} onChange={(event) => setBuyerTier(event.target.value)}>
          <option value="teaser">Teaser</option>
          <option value="nda">NDA</option>
          <option value="data_room">Data room</option>
          <option value="closing">Closing</option>
        </select>
      </label>
      <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.buyersAction?.(dealId, { action: "invite", contactName: buyerName, organization: buyerCompany, email: buyerEmail, tier: buyerTier }).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The buyer invite could not be created."); return; }
          if (!("url" in result.data)) { setNotice("The buyer invite could not be created."); return; }
          setInviteUrl(result.data.url);
          setNotice("Buyer portal link created. It was not emailed.");
          reload();
        });
      }}>Create buyer link</button>
      {inviteUrl ? <p>{inviteUrl}</p> : null}
      <h3>Qualifications</h3>
      <ul>{(board?.qualifications ?? []).map((row) => <li key={row.id}>{row.detail}</li>)}</ul>
      <h3>Questions</h3>
      <ul>{(board?.questions ?? []).map((row) => <li key={row.id}>{row.detail}</li>)}</ul>
      <label>Reply on the thread<textarea value={reply} maxLength={2000} onChange={(event) => setReply(event.target.value)} /></label>
      <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.buyersAction?.(dealId, { action: "reply", detail: reply }).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The reply could not be saved."); return; }
          setReply("");
          setNotice("Reply saved on this engagement.");
          reload();
        });
      }}>Save reply</button>
      <h3>Tour and deal stage</h3>
      <p>Saved on this engagement. No calendar is connected and no email is sent.</p>
      <label>Buyer email<input value={email} type="email" maxLength={160} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>When<input value={when} maxLength={40} onChange={(event) => setWhen(event.target.value)} /></label>
      <label>Location<input value={location} maxLength={200} onChange={(event) => setLocation(event.target.value)} /></label>
      <label>Stage
        <select value={stage} onChange={(event) => setStage(event.target.value)}>
          <option value="inquiry">Inquiry</option>
          <option value="nda">NDA</option>
          <option value="tours">Tour</option>
          <option value="offer">Offer</option>
          <option value="closing">Closing</option>
        </select>
      </label>
      <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.buyersAction?.(dealId, { action: "tour", email, when, location, stage }).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The tour could not be saved."); return; }
          setNotice("Tour saved.");
          reload();
        });
      }}>Save tour</button>
      <ul>{(board?.tours ?? []).map((row) => <li key={row.id}>{row.detail}</li>)}</ul>
      <h3>Accountant handoff</h3>
      <p>Creates an accountant upload link for the client portal. The link is not emailed.</p>
      <button type="button" className="text-btn" onClick={() => {
        void window.hermesDesk.elevation?.buyersAction?.(dealId, { action: "cpa" }).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The accountant link could not be created."); return; }
          if (!("url" in result.data)) { setNotice("The accountant link could not be created."); return; }
          setCpaUrl(result.data.url);
          setNotice("Accountant upload link created. It was not emailed.");
          reload();
        });
      }}>Create accountant link</button>
      {cpaUrl ? <p>{cpaUrl}</p> : null}
      <ul>{(board?.cpaLinks ?? []).map((row) => <li key={row.id}>Accountant link created {row.createdAt}</li>)}</ul>
    </section>
  );
}
