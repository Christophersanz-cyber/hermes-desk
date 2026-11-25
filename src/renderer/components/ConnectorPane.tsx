import { useEffect, useState } from "react";
import type { ConnectorView } from "../../shared/connectors";

export function ConnectorPane({ item, onChanged }: { item: ConnectorView; onChanged: () => void }) {
  const [secret, setSecret] = useState("");
  const [label, setLabel] = useState("");
  const [tenant, setTenant] = useState(item.tenant);
  const [notice, setNotice] = useState("");
  const status = item.status === "connected" ? "Connected" : "Not connected";

  return (
    <div className="connector-pane">
      <h1>{item.label ? `${item.name} (${item.label})` : item.name}</h1>
      <p className={item.status === "connected" ? "status-pill on" : "status-pill"}>{status}</p>
      <p>{item.blurb}</p>
      {item.needsTenant && (
        <label className="field">
          <span>Microsoft tenant id</span>
          <input aria-label="Microsoft tenant id" value={tenant} onChange={(event) => setTenant(event.target.value)} />
        </label>
      )}
      {item.needsTenant && (
        <button className="text-btn" onClick={() => {
          void window.hermesDesk.saveConnectorTenant(item.id, tenant).then(() => { setNotice("Saved the tenant id."); onChanged(); }).catch((error: Error) => setNotice(error.message));
        }}>Save tenant</button>
      )}
      {item.auth !== "local" && (
        <div className="row-actions">
          {item.auth === "oauth" && (
            <button className="text-btn primary" onClick={() => {
              setNotice("Opening sign-in.");
              void window.hermesDesk.connectConnector(item.id).then(() => { setNotice("Connected."); onChanged(); }).catch((error: Error) => setNotice(error.message));
            }}>Connect</button>
          )}
          <button className="text-btn" onClick={() => {
            void window.hermesDesk.disconnectConnector(item.id).then(() => { setNotice("Disconnected."); onChanged(); }).catch((error: Error) => setNotice(error.message));
          }}>Disconnect</button>
        </div>
      )}
      {item.auth !== "local" && (
        <label className="field">
          <span>{item.auth === "oauth" ? "Or paste an API key" : "API key"}</span>
          <input aria-label="API key" type="password" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} />
        </label>
      )}
      {item.auth !== "local" && (
        <button className="text-btn primary" onClick={() => {
          void window.hermesDesk.saveConnectorKey(item.id, secret).then(() => { setSecret(""); setNotice("Saved the key."); onChanged(); }).catch((error: Error) => setNotice(error.message));
        }}>Save key</button>
      )}
      {item.multiple && (
        <label className="field">
          <span>Another account</span>
          <input aria-label="Account label" value={label} placeholder="Work" onChange={(event) => setLabel(event.target.value)} />
        </label>
      )}
      {item.multiple && (
        <button className="text-btn" onClick={() => {
          void window.hermesDesk.addConnectorAccount(item.connectorId, label).then(() => { setLabel(""); setNotice("Added the account."); onChanged(); }).catch((error: Error) => setNotice(error.message));
        }}>Add account</button>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

export function ConnectorsPage() {
  const [items, setItems] = useState<ConnectorView[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  function reload() {
    void window.hermesDesk.connectors().then(setItems).catch((error: Error) => setNotice(error.message));
  }

  useEffect(() => { reload(); }, []);

  return (
    <section className="set-group">
      <h2>Connectors</h2>
      <div className="set-card">
        <p>Services stay on this page. They are not on the side rail. My Bot and the other bots can still use a connected service. Risky actions wait for Approve.</p>
        {items.map((item) => {
          const title = item.label ? `${item.name} (${item.label})` : item.name;
          const connected = item.status === "connected";
          return (
            <div key={item.id}>
              <div className="set-row">
                <div className="grow">
                  <strong>{title}</strong>
                  <p>{connected ? "Connected" : "Not connected"}</p>
                </div>
                {item.auth === "oauth" && !connected && (
                  <button className="text-btn primary" onClick={() => {
                    void window.hermesDesk.connectConnector(item.id).then(() => { setNotice(`Connected ${item.name}.`); reload(); }).catch((error: Error) => setNotice(error.message));
                  }}>Connect</button>
                )}
                {item.auth === "api-key" && !connected && (
                  <button className="text-btn primary" onClick={() => setOpen(item.id)}>Connect</button>
                )}
                {item.auth !== "local" && connected && (
                  <button className="text-btn" onClick={() => {
                    void window.hermesDesk.disconnectConnector(item.id).then(() => { setNotice(`Disconnected ${item.name}.`); reload(); }).catch((error: Error) => setNotice(error.message));
                  }}>Disconnect</button>
                )}
                <button className="text-btn" onClick={() => setOpen(open === item.id ? null : item.id)}>{open === item.id ? "Hide" : "Accounts"}</button>
              </div>
              {open === item.id && <ConnectorPane item={item} onChanged={reload} />}
            </div>
          );
        })}
        {!items.length && <p className="meta">No connectors are listed yet.</p>}
        {notice && <p role="status">{notice}</p>}
      </div>
    </section>
  );
}
