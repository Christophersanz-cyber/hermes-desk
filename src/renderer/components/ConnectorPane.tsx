import { useEffect, useState } from "react";
import { connectorById, connectorDisconnect, connectorStorage, oauthClientConfigured, oauthClientHelp, parseGoogleClientId, parseMicrosoftClientId, parseOAuthClientSecret, type ConnectorDef, type ConnectorView } from "../../shared/connectors";
import type { DeskSettings } from "../../shared/types";
import type { CursorStatus } from "../../shared/api";
import type { ChannelView } from "../../shared/types";
import { plainError } from "../../shared/errors";
import { builtinTool, DASHBOARD_TOOL_IDS, type ToolSpec } from "../../shared/tools";
import { ToolFace } from "./ToolBits";
import { Halo } from "./Halo";

/** Only two states are ever shown. A failed key or an expired sign-in is Not connected, with the reason. */
function statusLabel(status: ConnectorView["status"]): string {
  return status === "connected" ? "Connected" : "Not connected";
}

/** One example request per service, shown on a connected card. */
const TRY_LINES: Record<string, string> = {
  gmail: "Find unread mail from the lender",
  gcalendar: "When am I free Thursday?",
  gdrive: "Find the signed disclosure PDF",
  outlook: "Any new mail from the bank?",
  "outlook-calendar": "What is on my work calendar today?",
  onedrive: "Find last month's statement",
  github: "Which PRs are waiting on me?",
  vercel: "Is the site deployed?",
  supabase: "List my projects",
  resend: "Send the weekly update after I approve it",
};

export function ConnectorsPage({ settings, save }: { settings: DeskSettings; save: (patch: Partial<DeskSettings>) => Promise<void> }) {
  const [items, setItems] = useState<ConnectorView[]>([]);
  const [notice, setNotice] = useState("");
  const [consent, setConsent] = useState<ConnectorView | null>(null);
  const [details, setDetails] = useState(false);
  const [allowMine, setAllowMine] = useState(true);
  const [key, setKey] = useState("");
  const [drop, setDrop] = useState<ConnectorView | null>(null);
  const [tests, setTests] = useState<Record<string, string>>({});
  const [googleId, setGoogleId] = useState(settings.googleClientId || "");
  const [googleSecret, setGoogleSecret] = useState(settings.googleClientSecret || "");
  const [microsoftId, setMicrosoftId] = useState(settings.microsoftClientId || "");
  const [preview, setPreview] = useState(false);
  const [consentError, setConsentError] = useState("");
  const [consentBusy, setConsentBusy] = useState(false);
  const [manage, setManage] = useState<string | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);

  function reload() {
    void window.hermesDesk.connectors().then(setItems).catch((error: unknown) => setNotice(plainError(error, "The connector list could not be read.")));
  }

  useEffect(() => { reload(); }, []);
  useEffect(() => { setGoogleId(settings.googleClientId || ""); }, [settings.googleClientId]);
  useEffect(() => { setGoogleSecret(settings.googleClientSecret || ""); }, [settings.googleClientSecret]);
  useEffect(() => { setMicrosoftId(settings.microsoftClientId || ""); }, [settings.microsoftClientId]);
  useEffect(() => {
    const hook = (phase: string) => {
      const gmail = items.find((item) => item.connectorId === "gmail") ?? previewGmail();
      if (phase === "consent") { setConsent(gmail); setDetails(false); }
      if (phase === "details") { setConsent(gmail); setDetails(true); }
      if (phase === "two") {
        setConsent(null);
        setPreview(true);
        setNotice("Preview. These two accounts are examples, not a live sign-in.");
        setItems(previewAccounts());
      }
    };
    (window as Window & { __hermesConnectors?: (phase: string) => void }).__hermesConnectors = hook;
    return () => { delete (window as Window & { __hermesConnectors?: (phase: string) => void }).__hermesConnectors; };
  }, [items]);

  async function grant(id: string) {
    if (!allowMine) return;
    const current = settings.bots["my-bot"]?.connectorAccounts;
    const base = Array.isArray(current) ? current : items.filter((item) => item.status === "connected").map((item) => item.id);
    const next = [...new Set([...base, id])];
    await save({ bots: { "my-bot": { connectorAccounts: next } } });
  }

  function draftClientId(def: ConnectorDef): string {
    if (def.provider === "google") return parseGoogleClientId(googleId) || parseGoogleClientId(settings.googleClientId || "");
    if (def.provider === "microsoft") return parseMicrosoftClientId(microsoftId) || parseMicrosoftClientId(settings.microsoftClientId || "");
    return "";
  }

  function oauthBlocked(item: ConnectorView): string {
    const def = connectorById(item.connectorId);
    if (!def || def.auth !== "oauth") return "";
    const google = def.provider === "google" ? draftClientId(def) : "";
    const microsoft = def.provider === "microsoft" ? draftClientId(def) : "";
    if (oauthClientConfigured(def, google, microsoft)) return "";
    return oauthClientHelp(def.provider);
  }

  async function continueConnect() {
    if (!consent || consentBusy) return;
    const def = connectorById(consent.connectorId);
    setConsentError("");
    if (consent.auth === "api-key" && !key.trim()) {
      setConsentError("Paste an API key in this sheet, then Continue.");
      return;
    }
    if (def?.auth === "oauth") {
      const draft = draftClientId(def);
      if (!draft) {
        setConsentError(oauthClientHelp(def.provider));
        return;
      }
      const saved = def.provider === "google" ? (settings.googleClientId || "").trim() : (settings.microsoftClientId || "").trim();
      const secret = def.provider === "google" ? (parseOAuthClientSecret(googleSecret) || parseOAuthClientSecret(googleId) || (settings.googleClientSecret || "").trim()) : "";
      if (saved !== draft || (def.provider === "google" && secret !== (settings.googleClientSecret || "").trim())) {
        try {
          await save(def.provider === "google" ? { googleClientId: draft, googleClientSecret: secret } : { microsoftClientId: draft });
        } catch (error: unknown) {
          setConsentError(plainError(error, "The client ID could not be saved."));
          return;
        }
      }
    }
    setConsentBusy(true);
    try {
      if (consent.auth === "api-key") await window.hermesDesk.saveConnectorKey(consent.id, key);
      else await window.hermesDesk.connectConnector(consent.id);
      await grant(consent.id);
      setConsent(null);
      setConsentBusy(false);
      reload();
    } catch (error: unknown) {
      const message = plainError(error, "The connection did not finish.");
      setConsentError(message);
      setNotice(message);
      setConsentBusy(false);
    }
  }

  function openConsent(account: ConnectorView) {
    setKey("");
    setDetails(false);
    setAllowMine(true);
    setConsentError("");
    setConsentBusy(false);
    setConsent(account);
  }

  const groups = new Map<string, ConnectorView[]>();
  for (const item of items) {
    const list = groups.get(item.connectorId) ?? [];
    list.push(item);
    groups.set(item.connectorId, list);
  }
  // Connected services first, each keeping the order of the real connector list.
  const cards = [...groups.entries()].sort((a, b) => Number(b[1].some((row) => row.status === "connected")) - Number(a[1].some((row) => row.status === "connected")));
  const connectedCount = cards.filter(([, rows]) => rows.some((row) => row.status === "connected")).length;

  const dashboards = DASHBOARD_TOOL_IDS.map((id) => settings.tools.find((tool) => tool.id === id) ?? builtinTool(id)).filter((tool): tool is ToolSpec => Boolean(tool));

  function openDashboard(id: string) {
    window.dispatchEvent(new CustomEvent("mybot-open", { detail: id }));
    window.location.hash = "";
  }

  async function toggleDashboardPin(tool: ToolSpec) {
    try {
      const next = !tool.pinned;
      if (next && tool.hidden) await window.hermesDesk.restoreTool(tool.id);
      await window.hermesDesk.saveTool({ id: tool.id, pinned: next });
    } catch (error: unknown) {
      setNotice(plainError(error, tool.pinned ? "That dashboard could not be unpinned." : "That dashboard could not be pinned."));
    }
  }

  return (
    <section className="connector-page">
      <header className="connector-hero">
        <Halo size={44} color="#3DA5FF" />
        <div>
          <h2>Connectors</h2>
          <p><span className="conn-count">{connectedCount} of {cards.length} connected</span> Every card is a real sign-in. Connect opens the service’s own sign-in, then your bots can use it.</p>
        </div>
      </header>
      <div className="connector-cards">
      {[...cards].map(([connectorId, accounts]) => {
        const first = accounts[0];
        const def = connectorById(connectorId);
        const live = accounts.find((account) => account.status === "connected") ?? null;
        const problem = accounts.find((account) => account.lastError)?.lastError || (accounts.some((account) => account.status === "needs-sign-in") ? "Signed out. Connect again to sign in." : "");
        const setup = oauthBlocked(first);
        const open = manage === connectorId;
        return (
          <article className={live ? "connector-card connector-tile connected" : "connector-card connector-tile"} key={connectorId} aria-label={first.name}>
            <header className="tile-head">
              <span className="tile-mark" aria-hidden="true">{first.name.slice(0, 1)}</span>
              <h3>{first.name}</h3>
              <span className={live ? "conn-badge on" : "conn-badge"}>{live ? "Connected" : "Not connected"}</span>
            </header>
            {preview && connectorId === "gmail" && <p>Preview. These two accounts are examples, not a live sign-in.</p>}
            {live && <p className="tile-who">{accounts.filter((account) => account.status === "connected").map((account) => account.identity || account.label || "Signed in").join(" · ")}</p>}
            {!live && problem && <p className="tile-problem">{problem}</p>}
            <ul className="cap-chips" aria-label={`What bots can do with ${first.name}`}>
              {(def?.tools ?? first.tools).map((tool) => <li key={tool.id}>{tool.name}</li>)}
            </ul>
            <p className="tile-try">{live ? `Try: “${TRY_LINES[connectorId] ?? first.blurb}”` : first.blurb}</p>
            {setup && !live && (
              <details className="tile-setup">
                <summary>Needs setup · Show setup steps</summary>
                <p className="consent-error" role="status">{setup}</p>
                <button className="text-btn" type="button" onClick={() => {
                  setSignInOpen(true);
                  window.setTimeout(() => document.querySelector<HTMLInputElement>(def?.provider === "microsoft" ? '[aria-label="Microsoft client ID"]' : '[aria-label="Google client ID"]')?.focus(), 0);
                }}>Enter the sign-in app ID</button>
              </details>
            )}
            <div className="row-actions tile-actions">
              {!live && <button className="text-btn primary" type="button" onClick={() => openConsent(first)}>Connect</button>}
              {live && <button className="text-btn" type="button" onClick={() => void window.hermesDesk.testConnector(live.id).then((result) => setTests((current) => ({ ...current, [live.id]: result }))).catch((error: unknown) => setTests((current) => ({ ...current, [live.id]: plainError(error, "The test did not finish.") })))}>Test</button>}
              {live && <button className="text-btn" type="button" onClick={() => openConsent(live)}>Reconnect</button>}
              <button className="text-btn" type="button" aria-expanded={open} aria-label={`Manage ${first.name}`} onClick={() => setManage(open ? null : connectorId)}>Manage</button>
            </div>
            {live && tests[live.id] && <p className="tile-test" role="status">{tests[live.id]}</p>}
            {open && (
              <div className="tile-manage">
            {accounts.map((account) => (
              <div key={account.id} className="connector-account">
                <strong>{account.label || account.identity || "Account"}</strong>
                <span>{statusLabel(account.status)}{account.preferred ? " · Default" : ""}</span>
                {account.identity && <span>{account.identity}</span>}
                {account.lastError && <span>{account.lastError}</span>}
                <label className="field"><span>Nickname</span>
                  <input aria-label={`Nickname for ${account.name}`} defaultValue={account.label} onBlur={(event) => void window.hermesDesk.patchConnector(account.id, { label: event.target.value }).then(reload)} />
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    aria-label={`My Bot may use ${account.label || account.identity || account.name}`}
                    checked={(Array.isArray(settings.bots["my-bot"]?.connectorAccounts)
                      ? settings.bots["my-bot"]?.connectorAccounts
                      : items.filter((row) => row.status === "connected").map((row) => row.id)
                    )?.includes(account.id) === true}
                    onChange={(event) => {
                      const current = settings.bots["my-bot"]?.connectorAccounts;
                      const base = Array.isArray(current) ? current : items.filter((row) => row.status === "connected").map((row) => row.id);
                      const next = event.target.checked ? [...new Set([...base, account.id])] : base.filter((id) => id !== account.id);
                      void save({ bots: { "my-bot": { connectorAccounts: next } } }).then(reload);
                    }}
                  />
                  My Bot may use this
                </label>
                <div className="row-actions">
                  {account.status !== "connected" && <button className="text-btn primary" type="button" onClick={() => openConsent(account)}>Connect</button>}
                  {account.status === "connected" && <button className="text-btn" type="button" onClick={() => openConsent(account)}>Reconnect</button>}
                  {account.status === "connected" && <button className="text-btn" type="button" onClick={() => void window.hermesDesk.testConnector(account.id).then((result) => setTests((current) => ({ ...current, [account.id]: result }))).catch((error: unknown) => setTests((current) => ({ ...current, [account.id]: plainError(error, "The test did not finish.") })))}>Test</button>}
                  {account.status === "connected" && !account.preferred && <button className="text-btn" type="button" onClick={() => void window.hermesDesk.patchConnector(account.id, { preferred: true }).then(reload)}>Make default</button>}
                  {account.status === "connected" && <button className="text-btn" type="button" onClick={() => setDrop(account)}>Disconnect</button>}
                </div>
                {tests[account.id] && account !== live && <p>{tests[account.id]}</p>}
              </div>
            ))}
            <button className="text-btn" type="button" onClick={() => void window.hermesDesk.addConnectorAccount(connectorId, "").then((created) => {
              setConsent({ ...first, id: created.id, label: created.label, status: "not-connected", identity: "" });
              reload();
            }).catch((error: unknown) => setNotice(plainError(error, "The account could not be added.")))}>Add another account</button>
              </div>
            )}
          </article>
        );
      })}
      </div>
      <details className="connector-card sign-in-apps" open={signInOpen} onToggle={(event) => setSignInOpen((event.target as HTMLDetailsElement).open)}>
        <summary><h3>Sign-in apps</h3><span className="meta">Google and Microsoft app IDs. Needed once, before the first Google or Microsoft sign-in.</span></summary>
        <p>Google and Microsoft need a Desktop client ID. The ID is not a secret. Desktop JSON also includes a client secret (GOCSPX-…). Google still labels it a secret, but it is not confidential for installed apps. Paste it if Google signed you in but returned no token. A second Google account keeps the same Client ID; add that Gmail as a Test user if the app is in Testing. For Microsoft, paste the Azure Application (client) ID — a GUID, not the Google client ID. Azure Authentication → Mobile and desktop must list http://localhost and http://localhost/callback (no trailing slash), and Allow public client flows must be on. API-key services do not use this.</p>
        <label className="field"><span>Google client ID</span><input aria-label="Google client ID" value={googleId} onChange={(event) => {
          const raw = event.target.value;
          setGoogleId(raw);
          const fromJson = parseOAuthClientSecret(raw);
          if (fromJson) setGoogleSecret(fromJson);
        }} /></label>
        <label className="field"><span>Google client secret</span><input aria-label="Google client secret" type="password" autoComplete="off" value={googleSecret} onChange={(event) => setGoogleSecret(event.target.value)} /></label>
        <label className="field"><span>Microsoft client ID</span><input aria-label="Microsoft client ID" value={microsoftId} onChange={(event) => setMicrosoftId(event.target.value)} /></label>
        <button className="text-btn primary" type="button" onClick={() => {
          const google = parseGoogleClientId(googleId);
          const secret = parseOAuthClientSecret(googleSecret) || parseOAuthClientSecret(googleId);
          const microsoft = parseMicrosoftClientId(microsoftId);
          if (googleId.trim() && !google) {
            setNotice("That Google client ID is not valid. Paste the Desktop client ID ending in .apps.googleusercontent.com, or the Desktop JSON file.");
            return;
          }
          if (googleSecret.trim() && !secret) {
            setNotice("That Google client secret is not valid. Paste the client_secret from the Desktop JSON, like GOCSPX-…");
            return;
          }
          if (microsoftId.trim() && !microsoft) {
            setNotice("That Microsoft client ID is not valid. Paste the Application (client) ID from Azure — a GUID. A Google client ID will not work for Outlook.");
            return;
          }
          void save({ googleClientId: google, googleClientSecret: secret, microsoftClientId: microsoft }).then(() => setNotice("Saved the client IDs."));
        }}>Save client IDs</button>
      </details>
      <CursorConnector />
      <section className="connector-card" aria-label="Dashboards">
        <h3>Dashboards</h3>
        <p>These open the same signed-in view. The login stays with that view.</p>
        <div className="dashboard-grid">
          {dashboards.map((tool) => (
            <div key={tool.id} className="dashboard-tile">
              <button className="dashboard-open" type="button" onClick={() => openDashboard(tool.id)}>
                <ToolFace tool={tool} />
                <span>{tool.name}</span>
              </button>
              <button
                className="text-btn dashboard-pin"
                type="button"
                aria-pressed={tool.pinned}
                aria-label={tool.pinned ? `Unpin ${tool.name} from the side rail` : `Pin ${tool.name} to the side rail`}
                onClick={() => void toggleDashboardPin(tool)}
              >
                {tool.pinned ? "Pinned" : "Pin"}
              </button>
            </div>
          ))}
        </div>
      </section>
      <ChannelCards />
      {notice && <p role="status">{notice}</p>}
      {consent && <ConsentSheet
        item={consent}
        details={details}
        allowMine={allowMine}
        apiKey={key}
        error={consentError || oauthBlocked(consent)}
        busy={consentBusy}
        blocked={Boolean(oauthBlocked(consent)) && !consentError}
        onDetails={() => setDetails((open) => !open)}
        onAllow={setAllowMine}
        onKey={setKey}
        onCancel={() => { setConsent(null); setConsentError(""); setConsentBusy(false); }}
        onContinue={() => { void continueConnect(); }}
      />}
      {drop && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="Disconnect account">
          <div className="modal consent-sheet">
            <h2>Disconnect {drop.label || drop.identity || drop.name}?</h2>
            <p>{connectorById(drop.connectorId) ? connectorDisconnect(connectorById(drop.connectorId)!) : "My Bot will delete the saved sign-in."}</p>
            <div className="row-actions">
              <button className="text-btn" type="button" onClick={() => setDrop(null)}>Cancel</button>
              <button className="text-btn primary" type="button" onClick={() => void window.hermesDesk.disconnectConnector(drop.id).then(() => { setDrop(null); reload(); }).catch((error: unknown) => setNotice(plainError(error, "The account was not disconnected.")))}>Disconnect</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ChannelCards() {
  const [items, setItems] = useState<ChannelView[]>([]);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  function reload() {
    if (typeof window.hermesDesk.channels !== "function") return;
    void window.hermesDesk.channels().then(setItems).catch((error: unknown) => setNotice(plainError(error, "Channels could not be read.")));
  }

  useEffect(() => { reload(); }, []);

  return (
    <section className="connector-card" aria-label="Channels">
      <h3>Channels</h3>
      <p>A channel stays Not connected until a sign-in is accepted. Nothing here sends a message.</p>
      {items.map((item) => (
        <div key={item.id} className="set-row" aria-label={item.name}>
          <div className="grow">
            <strong>{item.name}</strong>
            <p>{item.state === "connected" ? "Connected" : "Not connected"}. {item.detail}</p>
          </div>
          {item.id !== "email" && (
            <form onSubmit={(event) => {
              event.preventDefault();
              const token = tokens[item.id] || "";
              setTokens((current) => ({ ...current, [item.id]: "" }));
              void window.hermesDesk.saveChannel(item.id, token).then((next) => {
                setItems(next);
                setNotice("Saved. The token is not shown.");
              }).catch((error: unknown) => setNotice(plainError(error, "The token was not saved.")));
            }}>
              <input
                aria-label={`${item.name} token`}
                type="password"
                autoComplete="new-password"
                value={tokens[item.id] || ""}
                onChange={(event) => setTokens((current) => ({ ...current, [item.id]: event.target.value }))}
              />
              <button className="text-btn" type="submit">Save token</button>
              {item.state === "connected" && (
                <button className="text-btn danger" type="button" onClick={() => {
                  void window.hermesDesk.clearChannel(item.id).then((next) => {
                    setItems(next);
                    setNotice(`${item.name} token removed from this computer.`);
                  }).catch((error: unknown) => setNotice(plainError(error, "The token was not removed.")));
                }}>Disconnect</button>
              )}
            </form>
          )}
        </div>
      ))}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

function CursorConnector() {
  const [status, setStatus] = useState<CursorStatus | null>(null);
  const [secret, setSecret] = useState("");
  const [notice, setNotice] = useState("");

  function reload() {
    void window.hermesDesk.cursorStatus().then(setStatus).catch((error: unknown) => setNotice(plainError(error, "Cursor status could not be read.")));
  }

  useEffect(() => { reload(); }, []);

  const connected = status?.connected === true;
  return (
    <section className="connector-card" aria-label="Cursor">
      <h3>Cursor</h3>
      <p>Cloud agents use the Cursor API key. The key is stored in Windows Credential Manager and is checked against api.cursor.com.</p>
      <p>{connected ? "Connected" : "Not connected"}{status?.account ? ` · ${status.account}` : ""}</p>
      {status?.keySaved && !connected && <p>The key is saved, and api.cursor.com did not accept it.</p>}
      <label className="field">
        <span>API key</span>
        <input aria-label="Cursor API key" type="password" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} />
      </label>
      <div className="row-actions">
        <button className="text-btn primary" type="button" onClick={() => {
          void window.hermesDesk.saveCursorKey(secret).then(() => {
            setSecret("");
            setNotice("Saved the Cursor key.");
            reload();
          }).catch((error: unknown) => setNotice(plainError(error, "The Cursor key was not saved.")));
        }}>Save key</button>
        {status?.keySaved && <button className="text-btn" type="button" onClick={() => {
          void window.hermesDesk.clearCursorKey().then(() => {
            setNotice("Removed the Cursor key.");
            reload();
          }).catch((error: unknown) => setNotice(plainError(error, "The Cursor key was not removed.")));
        }}>Remove key</button>}
      </div>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

function ConsentSheet({
  item,
  details,
  allowMine,
  apiKey,
  error,
  busy,
  blocked,
  onDetails,
  onAllow,
  onKey,
  onCancel,
  onContinue,
}: {
  item: ConnectorView;
  details: boolean;
  allowMine: boolean;
  apiKey: string;
  error: string;
  busy: boolean;
  blocked: boolean;
  onDetails: () => void;
  onAllow: (value: boolean) => void;
  onKey: (value: string) => void;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const def = connectorById(item.connectorId);
  const consent = def?.consent;
  const continueDisabled = busy || (blocked && item.auth === "oauth");
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={`Connect ${item.name}`}>
      <div className="modal consent-sheet">
        <h2>{item.name}</h2>
        <p>{consent?.accountType}</p>
        <p>My Bot will be able to</p>
        <ul>{(consent?.allows ?? []).map((line) => <li key={line}>{line}</li>)}</ul>
        <p>My Bot will not</p>
        <ul>{(consent?.denies ?? []).map((line) => <li key={line}>{line}</li>)}</ul>
        <button className="text-btn" type="button" aria-expanded={details} onClick={onDetails}>Details</button>
        {details && (
          <div>
            <p>Scopes</p>
            {(consent?.scopes.length ? consent.scopes : ["No OAuth scopes. The key is sent only to this service."]).map((scope) => <p key={scope}>{scope}</p>)}
          </div>
        )}
        <p>{connectorStorage()}</p>
        <p>{def ? connectorDisconnect(def) : ""}</p>
        {item.auth === "api-key" && (
          <label className="field"><span>API key</span><input aria-label="API key" type="password" value={apiKey} onChange={(event) => onKey(event.target.value)} /></label>
        )}
        {error && <p className="consent-error" role="alert">{error}</p>}
        <label className="check-row"><input type="checkbox" checked={allowMine} onChange={(event) => onAllow(event.target.checked)} /> Let My Bot use this account</label>
        <div className="row-actions">
          <button className="text-btn" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="text-btn primary" type="button" onClick={onContinue} disabled={continueDisabled}>
            {busy ? `Opening ${item.name}…` : `Continue to ${item.name}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function previewGmail(): ConnectorView {
  const def = connectorById("gmail");
  return {
    id: "gmail",
    connectorId: "gmail",
    name: "Gmail",
    label: "",
    blurb: def?.blurb ?? "",
    auth: "oauth",
    status: "not-connected",
    multiple: true,
    needsTenant: false,
    tenant: "",
    identity: "",
    preferred: false,
    lastError: "",
    tools: def?.tools ?? [],
  };
}

function previewAccounts(): ConnectorView[] {
  const base = previewGmail();
  return [
    { ...base, identity: "home@example.com", label: "Home", status: "connected" },
    { ...base, id: "gmail-2", identity: "work@example.com", label: "Work Gmail", status: "connected", preferred: true },
  ];
}
