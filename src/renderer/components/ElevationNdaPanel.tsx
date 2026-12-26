import { useEffect, useMemo, useState } from "react";
import type { ElevationContact } from "../../shared/elevation";
import { looksLikeEmail } from "../../shared/client-link";
import {
  envelopeStatusLabel,
  signerStatusLabel,
  WEB_OS_DESKTOP_COPY,
  type WebOsEnvelope,
  type WebOsEnvelopePanel,
  type WebOsLegacySignedAccess,
} from "../../shared/web-os-desktop";

function asEnvelopePanel(value: WebOsEnvelopePanel | WebOsEnvelope[] | null | undefined): WebOsEnvelopePanel {
  if (!value) return { envelopes: [], legacySignedAccesses: [] };
  if (Array.isArray(value)) return { envelopes: value, legacySignedAccesses: [] };
  return {
    envelopes: Array.isArray(value.envelopes) ? value.envelopes : [],
    legacySignedAccesses: Array.isArray(value.legacySignedAccesses) ? value.legacySignedAccesses : [],
  };
}

export function ElevationNdaPanel({
  dealId,
  businessName,
  contacts,
  envelopes,
  loading,
  error,
  onReload,
  onNotice,
}: {
  dealId: string;
  businessName: string;
  contacts: ElevationContact[];
  envelopes: WebOsEnvelopePanel | WebOsEnvelope[];
  loading: boolean;
  error: string | null;
  onReload: () => void;
  onNotice: (message: string) => void;
}) {
  const api = window.hermesDesk.elevation;
  const initial = contacts.find((row) => row.email) ?? contacts[0];
  const [mode, setMode] = useState<"blank" | "prefill">("blank");
  const [name, setName] = useState(initial?.name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [title, setTitle] = useState("");
  const [role, setRole] = useState(initial?.role || "Counterparty");
  const [effectiveDate, setEffectiveDate] = useState("");
  const [partyName, setPartyName] = useState(businessName);
  const [partyLocation, setPartyLocation] = useState("");
  const [activeEnvelopeId, setActiveEnvelopeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const panel = useMemo(() => asEnvelopePanel(envelopes), [envelopes]);
  const live = panel.envelopes;
  const legacy: WebOsLegacySignedAccess[] = panel.legacySignedAccesses;

  function pick(contact: ElevationContact) {
    setName(contact.name);
    setEmail(contact.email);
    setRole(contact.role || "Counterparty");
  }

  useEffect(() => {
    if (name || email) return;
    const contact = contacts.find((row) => row.email) ?? contacts[0];
    if (contact) pick(contact);
  }, [contacts, email, name]);

  async function route(intent: "send" | "copy") {
    if (busy) return;
    if (!looksLikeEmail(email) || !name.trim()) {
      onNotice("Enter a signer name and email.");
      return;
    }
    setBusy(true);
    setStatus(intent === "copy" ? "Preparing signing link…" : "Sending NDA…");
    try {
      const result = await api?.sendNdaEnvelope({
        dealId,
        envelopeId: activeEnvelopeId || undefined,
        sendBlank: mode === "blank",
        intent,
        signer: { name: name.trim(), email: email.trim(), title: title.trim(), role, organization: businessName },
        prefillFields: mode === "prefill" ? { effectiveDate, partyName, partyLocation, title } : undefined,
      });
      if (!result?.ok) {
        const message = result?.message || WEB_OS_DESKTOP_COPY.envelopesMissing;
        setStatus(message);
        onNotice(message);
        return;
      }
      if (intent === "copy" && result.data.url) {
        await api?.copyNdaSigningLink(result.data.url);
        setStatus(`Signing link ready for ${result.data.to}`);
        onNotice("Copied the NDA signing link.");
      } else {
        setStatus(`Sent to ${result.data.to}`);
        onNotice(`Sent NDA to ${result.data.to}`);
      }
      onReload();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : WEB_OS_DESKTOP_COPY.generic;
      setStatus(message);
      onNotice(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="elevation-panel elevation-nda-panel" data-nda-envelope-panel>
      <div className="elevation-toolbar">
        <h3>Send & Track NDA / Multi-Signer Document</h3>
        <button className="text-btn" type="button" onClick={onReload}>Refresh</button>
        <button className="text-btn" type="button" onClick={() => void api?.downloadBlankNda(dealId).then((result) => onNotice(result.ok ? `Saved to ${result.data.file}` : result.message))}>Download Blank PDF</button>
      </div>
      <p className="elevation-client-link-copy">Pick a deal contact or type a signer, choose blank or prefilled, then keep the same live envelope open for the next signature.</p>
      {error ? <p className="elevation-client-link-error" role="alert">{error}</p> : null}
      <div>
        <p className="elevation-client-link-copy">Deal contacts</p>
        <div className="elevation-contact-chips">
          {contacts.map((contact) => (
            <button key={contact.id} type="button" className="elevation-chip" onClick={() => pick(contact)}>
              {contact.name}{contact.email ? ` · ${contact.email}` : ""}
            </button>
          ))}
          {contacts.length === 0 ? <p className="meta">No deal contacts yet. Type a signer below.</p> : null}
        </div>
        <label className="elevation-field">Deal contact
          <select
            aria-label="Deal contact picker"
            value={contacts.find((row) => row.email === email)?.id ?? ""}
            onChange={(event) => {
              const contact = contacts.find((row) => row.id === event.target.value);
              if (contact) pick(contact);
            }}
          >
            <option value="">Freeform signer</option>
            {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}{contact.email ? ` · ${contact.email}` : ""}</option>)}
          </select>
        </label>
      </div>
      <div className="elevation-nda-grid">
        <label className="elevation-field">Name
          <input aria-label="NDA signer name" value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="elevation-field">Email
          <input aria-label="NDA signer email" type="email" value={email} disabled={busy} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="elevation-field">Title
          <input aria-label="NDA signer title" value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="elevation-field">Role
          <input aria-label="NDA signer role" value={role} disabled={busy} onChange={(event) => setRole(event.target.value)} />
        </label>
      </div>
      <fieldset className="elevation-nda-mode">
        <legend>Agreement fields</legend>
        <label><input type="radio" name="nda-mode" checked={mode === "blank"} onChange={() => setMode("blank")} /> Blank NDA</label>
        <label><input type="radio" name="nda-mode" checked={mode === "prefill"} onChange={() => setMode("prefill")} /> Prefilled NDA</label>
      </fieldset>
      {mode === "prefill" ? (
        <div className="elevation-nda-grid">
          <label className="elevation-field">Effective Date
            <input aria-label="NDA effective date" value={effectiveDate} disabled={busy} onChange={(event) => setEffectiveDate(event.target.value)} />
          </label>
          <label className="elevation-field">Counterparty / Party Name
            <input aria-label="NDA party name" value={partyName} disabled={busy} onChange={(event) => setPartyName(event.target.value)} />
          </label>
          <label className="elevation-field">Location / Address
            <input aria-label="NDA party location" value={partyLocation} disabled={busy} onChange={(event) => setPartyLocation(event.target.value)} />
          </label>
        </div>
      ) : null}
      {activeEnvelopeId ? <p className="meta">This send stays on the live envelope {activeEnvelopeId}.</p> : null}
      <div className="elevation-toolbar">
        <button className="text-btn primary" type="button" disabled={busy} onClick={() => void route("send")}>Send NDA</button>
        <button className="text-btn" type="button" disabled={busy} onClick={() => void route("copy")}>Copy Signing Link</button>
      </div>
      {status ? <p className="elevation-send-banner" role="status">{status}</p> : null}
      {loading ? <p className="meta">Loading NDA envelopes…</p> : (
        <div className="elevation-envelope-tracker">
          <h3>Live Document Envelope Tracker</h3>
          {live.length === 0 && !error ? <p className="meta">No NDA envelopes on this deal yet.</p> : null}
          <ul className="elevation-list">
            {live.map((envelope) => {
              const signed = envelope.signers.filter((row) => row.status === "signed").length;
              return (
                <li key={envelope.envelopeId}>
                  <strong>{envelopeStatusLabel(envelope)} · {envelope.envelopeId}</strong>
                  <p className="meta">{envelope.modeKnown === false ? "Live envelope" : envelope.sendBlank ? "Sent blank" : [envelope.prefillFields.effectiveDate, envelope.prefillFields.partyName, envelope.prefillFields.partyLocation].filter(Boolean).join(" · ") || "Prefill pending"}</p>
                  <ul>
                    {envelope.signers.map((signer) => (
                      <li key={signer.signerId}>
                        Slot {signer.slot}: {signer.name || signer.email} · {signerStatusLabel(signer.status)}
                        {signer.signedAt ? ` · ${new Date(signer.signedAt).toLocaleString()}` : signer.sentAt ? ` · ${new Date(signer.sentAt).toLocaleString()}` : ""}
                        {signer.portalUrl ? (
                          <>
                            {" "}
                            <button className="text-btn" type="button" onClick={() => void api?.copyNdaSigningLink(signer.portalUrl!).then((result) => onNotice(result.ok ? "Copied the NDA signing link." : result.message))}>Copy signer link</button>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <div className="elevation-toolbar">
                    {signed > 0 ? (
                      <button className="text-btn primary" type="button" onClick={() => void api?.downloadEnvelopePdf(dealId, envelope.envelopeId).then((result) => onNotice(result.ok ? `Saved to ${result.data.file}` : result.message))}>Download Signed NDA (PDF)</button>
                    ) : null}
                    {envelope.signers.filter((row) => row.accessId && row.status === "signed").map((signer) => (
                      <button key={`${envelope.envelopeId}-${signer.accessId}`} className="text-btn" type="button" onClick={() => void api?.downloadSignedNda(dealId, signer.accessId!).then((result) => onNotice(result.ok ? `Saved to ${result.data.file}` : result.message))}>Download signed access PDF</button>
                    ))}
                    <button
                      className="text-btn"
                      type="button"
                      onClick={() => {
                        setActiveEnvelopeId(envelope.envelopeId);
                        setMode(envelope.sendBlank ? "blank" : "prefill");
                        setPartyName(envelope.prefillFields.partyName || businessName);
                        setPartyLocation(envelope.prefillFields.partyLocation);
                        setEffectiveDate(envelope.prefillFields.effectiveDate);
                      }}
                    >Add / Send to Next Signer</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {legacy.length ? (
            <div className="elevation-legacy-nda">
              <h3>Earlier signed NDAs</h3>
              <ul className="elevation-list">
                {legacy.map((row) => (
                  <li key={row.accessId}>
                    <strong>{row.signerName || row.signerEmail || "Signed NDA"}</strong>
                    <p className="meta">{row.signerEmail}{row.signedAt ? ` · ${new Date(row.signedAt).toLocaleString()}` : ""}</p>
                    <button className="text-btn" type="button" onClick={() => void api?.downloadSignedNda(dealId, row.accessId).then((result) => onNotice(result.ok ? `Saved to ${result.data.file}` : result.message))}>Download signed NDA</button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
