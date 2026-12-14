import { useCallback, useEffect, useRef, useState } from "react";
import {
  formatCountdown,
  type BotSees,
  type Conversation,
  type PendingText,
  type PhoneTextsApi,
  type PhoneTextsList,
  type TextContact,
} from "../../shared/phone-texts";
import { Halo } from "./Halo";

/** Old phones have no draft id; the number and the words identify a draft. */
export const legacyKey = (d: { number: string; body: string }) => `legacy:${d.number}:${d.body}`;

/** window.hermesDesk.phoneTexts, or undefined on a build/test double that does not have it. */
export function phoneTextsApi(): PhoneTextsApi | undefined {
  const api = (typeof window !== "undefined" ? (window.hermesDesk as unknown as { phoneTexts?: PhoneTextsApi } | undefined) : undefined)?.phoneTexts;
  return api && typeof api.list === "function" ? api : undefined;
}

/**
 * Polls the pending list. [intervalMs] is 5 s normally and 2 s while the panel is open.
 * The auto-open signal fires once per new pending id (never again for an id the owner has seen).
 */
export function usePhoneTexts(panelOpen: boolean, onNewPending: () => void) {
  const [list, setList] = useState<PhoneTextsList | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const notify = useRef(onNewPending);
  notify.current = onNewPending;
  const available = Boolean(phoneTextsApi());

  const refresh = useCallback(async () => {
    const api = phoneTextsApi();
    if (!api) return;
    try {
      const next = await api.list();
      if (!next) return;
      setList(next);
      const ids = [...next.pending.map((item) => item.id), ...next.legacyDrafts.map(legacyKey)];
      if (seen.current === null) {
        // The first read only learns the ids; it opens the panel if something is already waiting.
        seen.current = new Set(ids);
        if (ids.length) notify.current();
      } else {
        const fresh = ids.filter((id) => !seen.current!.has(id));
        for (const id of ids) seen.current.add(id);
        if (fresh.length) notify.current();
      }
    } catch {
      /* keep the last list */
    }
  }, []);

  useEffect(() => {
    if (!available) return;
    void refresh();
    const timer = setInterval(() => void refresh(), panelOpen ? 2000 : 5000);
    return () => clearInterval(timer);
  }, [available, panelOpen, refresh]);

  return { list, refresh, available };
}

type CardState = { editing: boolean; draft: string; busy: string; message: string; pending: PendingText | null };

function PendingCard({
  item, botName, api, onChanged, onResult,
}: { item: PendingText; botName: string; api: PhoneTextsApi; onChanged: () => void; onResult: (text: string) => void }) {
  const [state, setState] = useState<CardState>({ editing: false, draft: item.body, busy: "", message: "", pending: null });
  const [remaining, setRemaining] = useState(item.expiresInMs);
  const busyRef = useRef(false);
  const shown = state.pending ?? item;
  // The deadline follows the phone's latest count whenever the list refreshes.
  const base = useRef({ at: Date.now(), ms: item.expiresInMs });
  useEffect(() => { base.current = { at: Date.now(), ms: item.expiresInMs }; setRemaining(item.expiresInMs); }, [item.expiresInMs]);
  useEffect(() => {
    const timer = setInterval(() => setRemaining(base.current.ms - (Date.now() - base.current.at)), 1000);
    return () => clearInterval(timer);
  }, []);
  const expired = remaining <= 0;
  const disabled = Boolean(state.busy) || expired;

  const run = async (label: string, work: () => Promise<{ ok: boolean; message: string; pending?: PendingText; status: string }>, report = false) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setState((s) => ({ ...s, busy: label, message: "" }));
    try {
      const result = await work();
      if (report) {
        const who = shown.name ?? shown.number;
        onResult(result.status === "sent" ? `Sent to ${who}.` : result.status === "cancelled" ? "Cancelled. Nothing was sent." : result.message || "That did not work.");
      }
      setState((s) => ({
        ...s,
        busy: "",
        message: result.message || (result.ok ? "Done." : "That did not work."),
        pending: result.pending ?? s.pending,
        editing: result.ok ? false : s.editing,
        draft: result.pending?.body ?? s.draft,
      }));
      if (result.pending) base.current = { at: Date.now(), ms: result.pending.expiresInMs };
    } catch (error) {
      const text = error instanceof Error ? error.message : "That did not work.";
      if (report) onResult(text);
      setState((s) => ({ ...s, busy: "", message: text }));
    } finally {
      busyRef.current = false;
      onChanged();
    }
  };

  const label = `Text to ${shown.name ?? shown.number}`;
  return (
    <section className={`texts-card${expired ? " expired" : ""}`} data-testid={`pending-${item.id}`} aria-label={label}>
      <h3>{botName} wants to send this text</h3>
      <p className="texts-to"><b>To:</b> {shown.name ? `${shown.name} · ${shown.number}` : shown.number}</p>
      {state.editing ? (
        <textarea
          className="texts-edit"
          aria-label="Text words"
          value={state.draft}
          rows={4}
          onChange={(event) => { const value = event.target.value; setState((s) => ({ ...s, draft: value })); }}
        />
      ) : (
        <blockquote className="texts-quote" data-testid="pending-body">{shown.body}</blockquote>
      )}
      {state.busy && <p className="texts-note" role="status">{state.busy}</p>}
      {!state.busy && state.message && <p className="texts-note" role="status">{state.message}</p>}
      <div className="texts-actions">
        {state.editing ? (
          <>
            <button type="button" className="texts-btn primary" disabled={disabled} onClick={() => void run("Saving…", () => api.edit(item.id, state.draft))}>Save changes</button>
            <button type="button" className="texts-btn" disabled={Boolean(state.busy)} onClick={() => setState((s) => ({ ...s, editing: false, draft: shown.body }))}>Discard</button>
          </>
        ) : (
          <>
            <button type="button" className="texts-btn primary" disabled={disabled} onClick={() => void run("Sending…", () => api.confirm(item.id, shown.body), true)}>Send</button>
            <button type="button" className="texts-btn" disabled={disabled} onClick={() => setState((s) => ({ ...s, editing: true, draft: shown.body, message: "" }))}>Edit</button>
            <button type="button" className="texts-btn" disabled={disabled} onClick={() => void run("Cancelling…", () => api.cancel(item.id), true)}>Cancel</button>
          </>
        )}
        <span className="texts-expiry" data-testid="countdown">{expired ? "Expired" : `Expires in ${formatCountdown(remaining)}`}</span>
      </div>
    </section>
  );
}

export function TextsPanel({
  list, available, botName, onClose, onRefresh,
}: { list: PhoneTextsList | null; available: boolean; botName: string; onClose: () => void; onRefresh: () => void }) {
  const api = phoneTextsApi();
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<TextContact[] | null>(null);
  const [searchNote, setSearchNote] = useState("");
  const [picked, setPicked] = useState<{ number: string; name: string } | null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [sees, setSees] = useState<BotSees | null>(null);
  const [seesOpen, setSeesOpen] = useState(true);
  const [listOpen, setListOpen] = useState(true);
  const [result, setResult] = useState<{ text: string; id: number } | null>(null);
  const resultTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showResult = useCallback((text: string) => {
    if (resultTimer.current) clearTimeout(resultTimer.current);
    setResult({ text, id: Date.now() });
    resultTimer.current = setTimeout(() => setResult(null), 8000);
  }, []);
  useEffect(() => () => { if (resultTimer.current) clearTimeout(resultTimer.current); }, []);
  const pendingKey = (list?.pending ?? []).map((item) => item.id).join(",");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const text = query.trim();
    if (!api || !text) { setContacts(null); setSearchNote(""); return; }
    let live = true;
    const timer = setTimeout(() => {
      void api.searchContacts(text).then((result) => {
        if (!live) return;
        setContacts(result.contacts ?? []);
        setSearchNote(result.ok ? "" : result.error || "Contacts could not be searched.");
      }).catch(() => { if (live) { setContacts([]); setSearchNote("Contacts could not be searched."); } });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query, api]);

  useEffect(() => {
    if (!api || !picked) { setConversation(null); return; }
    let live = true;
    void api.conversation(picked.number).then((next) => { if (live) setConversation(next); }).catch(() => undefined);
    return () => { live = false; };
  }, [api, picked]);

  useEffect(() => {
    if (!api || typeof api.botSees !== "function") return;
    let live = true;
    void api.botSees(picked?.number ?? null).then((next) => { if (live && next) setSees(next); }).catch(() => undefined);
    return () => { live = false; };
  }, [api, picked, pendingKey]);

  const connected = Boolean(list?.phoneConnected);
  const pending = list?.pending ?? [];
  const legacy = list?.legacyDrafts ?? [];
  const supported = list ? list.supported : true;

  return (
    <aside className="texts-panel" aria-label="Texts" data-testid="texts-panel">
      <header className="texts-head">
        <Halo size={34} color="#3DA5FF" state="idle" />
        <h2>Texts</h2>
        <span className={`texts-badge ${connected ? "on" : "off"}`} data-testid="texts-status">
          <i aria-hidden="true" />{connected ? "Phone connected" : "Phone not connected"}
        </span>
        <button type="button" className="texts-close" aria-label="Close Texts" onClick={onClose}>Close</button>
      </header>
      <div className="texts-body">
        {result && <p className="texts-result" role="status" data-testid="texts-result">{result.text}</p>}
        {!available && <p className="texts-empty">Texts are not available in this version of the app.</p>}
        {list && list.note && <p className="texts-empty" data-testid="texts-note">{list.note}</p>}
        {supported && api && pending.map((item) => (
          <PendingCard key={item.id} item={item} botName={botName} api={api} onChanged={onRefresh} onResult={showResult} />
        ))}
        {legacy.map((d) => (
          <section key={legacyKey(d)} className="texts-card legacy" data-testid="legacy-draft" aria-label={`Draft to ${d.number}`}>
            <h3>{botName} drafted this text</h3>
            <p className="texts-to"><b>To:</b> {d.number}</p>
            <blockquote className="texts-quote">{d.body}</blockquote>
            <p className="texts-note">Your phone app is older. Approve this text on the phone.</p>
          </section>
        ))}
        {pending.length === 0 && legacy.length === 0 && !result && <p className="texts-empty" data-testid="texts-none">No texts are waiting for your OK.</p>}
        <input
          className="texts-search"
          type="search"
          aria-label="Search contacts"
          placeholder="Search contacts…"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setListOpen(true); }}
        />
        {searchNote && <p className="texts-empty">{searchNote}</p>}
        {picked && !listOpen && (
          <div className="texts-picked" data-testid="texts-picked">
            <span><b>{picked.name}</b> <span className="texts-picked-num">{picked.number}</span></span>
            <button type="button" className="texts-btn" onClick={() => setListOpen(true)}>Change</button>
          </div>
        )}
        {contacts && (listOpen || !picked) && (
          <ul className="texts-contacts" aria-label="Contacts found">
            {contacts.length === 0 && !searchNote && <li className="texts-empty">No contacts match.</li>}
            {contacts.map((c) => (
              <li key={`${c.number}-${c.name}`}>
                <button type="button" className={`texts-contact${picked?.number === c.number ? " active" : ""}`} onClick={() => { setPicked({ number: c.number, name: c.name }); setListOpen(false); }}>
                  <b>{c.name}</b>
                  <span>{c.number}{c.label ? ` · ${c.label}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {picked && (
          <section className="texts-convo" aria-label={`Conversation with ${picked.name}`}>
            <h3>{picked.name} · Received texts only</h3>
            {conversation && !conversation.ok && <p className="texts-empty">{conversation.error || "The messages could not be read."}</p>}
            {conversation?.ok && conversation.messages.length === 0 && <p className="texts-empty">No recent texts from this number.</p>}
            {conversation?.ok && conversation.messages.map((m, index) => (
              <div key={index} className="texts-msg" data-testid="texts-message">{m.text}</div>
            ))}
          </section>
        )}
        <section className="texts-sees" aria-label="What the bot sees">
          <button type="button" className="texts-sees-toggle" aria-expanded={seesOpen} onClick={() => setSeesOpen((open) => !open)}>
            What the bot sees {seesOpen ? "(hide)" : "(show)"}
          </button>
          {seesOpen && (
            <div className="texts-sees-box" data-testid="bot-sees">
              {!sees && <p>Nothing to show yet.</p>}
              {sees && (
                <>
                  <h4>Rules</h4>
                  <pre>{sees.rules}</pre>
                  <h4>Tools</h4>
                  <pre>{sees.tools.join("\n")}</pre>
                  <h4>Conversation as the bot gets it</h4>
                  <pre>{sees.context || "No conversation is selected."}</pre>
                  <h4>Recent calls</h4>
                  {sees.calls.length === 0 ? <pre>No calls yet.</pre> : sees.calls.map((call, index) => (
                    <pre key={index}>{`${call.tool}(${call.args}) → ${call.result}`}</pre>
                  ))}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
