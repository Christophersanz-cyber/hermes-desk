"use client";

import { useEffect, useState } from "react";
import { browserClient, loadConfig, type PublicConfig } from "../browser-auth";
import { laptopOfflineLabel } from "../../lib/labels";
import type { ChatEvent } from "../../lib/types";

type Bot = {
  slug: string;
  displayName: string;
  title: string;
  pinned: boolean;
  needsLaptop: boolean;
  available: boolean;
};

type Line = { id: string; kind: "user" | "assistant" | "note"; text: string };

type Connector = { id: string; name: string; state: string };

type Session = {
  accountName: string;
  version: string;
  laptop: { online: boolean; label: string | null; lastSeenAt: string | null };
};

async function authHeader(config: PublicConfig): Promise<string | null> {
  const client = await browserClient(config);
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  return token ? `Bearer ${token}` : null;
}

function applyEvent(lines: Line[], event: ChatEvent): Line[] {
  if (event.type === "delta") {
    const next = lines.slice();
    const last = next[next.length - 1];
    if (last?.kind === "assistant" && last.id === "live") {
      next[next.length - 1] = { ...last, text: last.text + event.text };
      return next;
    }
    next.push({ id: "live", kind: "assistant", text: event.text });
    return next;
  }
  if (event.type === "done") {
    const next = lines.slice();
    const last = next[next.length - 1];
    if (last?.id === "live") next[next.length - 1] = { id: "done", kind: "assistant", text: event.text || last.text };
    else if (event.text) next.push({ id: "done", kind: "assistant", text: event.text });
    return next;
  }
  if (event.type === "error") return [...lines, { id: `err-${lines.length}`, kind: "note", text: event.text }];
  if (event.type === "status") return [...lines, { id: `status-${lines.length}`, kind: "note", text: event.text }];
  if (event.type === "approval") return [...lines, { id: event.id, kind: "note", text: event.text }];
  if (event.type === "tool") return [...lines, { id: `tool-${lines.length}`, kind: "note", text: `Tool: ${event.name}` }];
  if (event.type === "step") return [...lines, { id: `step-${lines.length}`, kind: "note", text: `${event.tool}: ${event.state}` }];
  return lines;
}

export function DeskApp() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [header, setHeader] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [bots, setBots] = useState<Bot[]>([]);
  const [slug, setSlug] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [code, setCode] = useState("");
  const [expires, setExpires] = useState("");
  const [approvalId, setApprovalId] = useState("");

  useEffect(() => {
    let gone = false;
    void (async () => {
      const next = await loadConfig();
      if (gone) return;
      if (!next) {
        setError("Not connected.");
        return;
      }
      setConfig(next);
      const token = await authHeader(next);
      if (gone) return;
      if (!token) {
        window.location.assign("/");
        return;
      }
      setHeader(token);
    })();
    return () => { gone = true; };
  }, []);

  useEffect(() => {
    if (!header) return;
    let gone = false;
    const headers = { authorization: header };
    void Promise.all([
      fetch("/api/session", { headers, cache: "no-store" }).then((response) => response.json()),
      fetch("/api/bots", { headers, cache: "no-store" }).then((response) => response.json()),
      fetch("/api/connectors", { headers, cache: "no-store" }).then((response) => response.json()),
    ]).then(([sessionBody, botsBody, connectorBody]) => {
      if (gone) return;
      setSession(sessionBody as Session);
      const list = Array.isArray(botsBody.bots) ? botsBody.bots as Bot[] : [];
      setBots(list);
      setSlug((current) => current || list.find((bot) => bot.available)?.slug || list[0]?.slug || "");
      setConnectors(Array.isArray(connectorBody.connectors) ? connectorBody.connectors as Connector[] : []);
    }).catch(() => {
      if (!gone) setError("My Bot could not load the desk.");
    });
    if (!sessionStorage.getItem("mybot-device")) {
      void fetch("/api/devices", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ kind: "web", label: "Web" }),
      }).then(async (response) => {
        if (!response.ok) return;
        const body = await response.json() as { id?: string };
        if (body.id) sessionStorage.setItem("mybot-device", body.id);
      }).catch(() => undefined);
    }
    return () => { gone = true; };
  }, [header]);

  useEffect(() => {
    if (!header || !slug) return;
    let gone = false;
    void fetch(`/api/messages?slug=${encodeURIComponent(slug)}`, { headers: { authorization: header }, cache: "no-store" })
      .then((response) => response.json())
      .then((body: { messages?: { id: string; role: string; text: string }[] }) => {
        if (gone) return;
        const next = (body.messages ?? []).filter((message) => message.text).map((message) => ({
          id: message.id,
          kind: message.role === "user" ? "user" as const : message.role === "assistant" ? "assistant" as const : "note" as const,
          text: message.text,
        }));
        setLines(next);
      }).catch(() => undefined);
    return () => { gone = true; };
  }, [header, slug]);

  const selected = bots.find((bot) => bot.slug === slug) ?? null;

  async function send() {
    if (!header || !selected || !draft.trim() || sending) return;
    const text = draft;
    setDraft("");
    setError("");
    setSending(true);
    setLines((current) => [...current, { id: `user-${current.length}`, kind: "user", text }]);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { authorization: header, "content-type": "application/json" },
        body: JSON.stringify({ slug: selected.slug, text, clientId: crypto.randomUUID() }),
      });
      const type = response.headers.get("content-type") ?? "";
      if (!type.includes("text/event-stream")) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        setError(body?.error || "My Bot could not send that.");
        return;
      }
      const reader = response.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        buffer += decoder.decode(step.value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const data = part.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
          if (!data) continue;
          const event = JSON.parse(data) as ChatEvent;
          if (event.type === "approval") setApprovalId(event.id);
          setLines((current) => applyEvent(current, event));
        }
      }
    } catch {
      setError("My Bot could not send that.");
    } finally {
      setSending(false);
    }
  }

  async function stop() {
    if (!header || !selected) return;
    await fetch("/api/stop", {
      method: "POST",
      headers: { authorization: header, "content-type": "application/json" },
      body: JSON.stringify({ slug: selected.slug }),
    });
  }

  async function answer(approve: boolean) {
    if (!header || !approvalId) return;
    const id = approvalId;
    setApprovalId("");
    await fetch("/api/approval", {
      method: "POST",
      headers: { authorization: header, "content-type": "application/json" },
      body: JSON.stringify({ id, approve }),
    });
  }

  async function removeLaptop() {
    if (!header) return;
    setError("");
    const response = await fetch("/api/laptop/revoke", { method: "POST", headers: { authorization: header } });
    const body = await response.json().catch(() => null) as { error?: string } | null;
    if (!response.ok) {
      setError(body?.error || "This laptop is not linked.");
      return;
    }
    setCode("");
    setExpires("");
    const sessionBody = await fetch("/api/session", { headers: { authorization: header }, cache: "no-store" }).then((next) => next.json()).catch(() => null);
    if (sessionBody && typeof sessionBody === "object" && "laptop" in sessionBody) setSession(sessionBody as Session);
  }

  async function linkLaptop() {
    if (!header) return;
    setError("");
    const response = await fetch("/api/laptop/link-code", {
      method: "POST",
      headers: { authorization: header },
    });
    const body = await response.json().catch(() => null) as { code?: string; expiresAt?: string; error?: string } | null;
    if (!response.ok || !body?.code) {
      setError(body?.error || "A link code could not be made.");
      return;
    }
    setCode(body.code);
    setExpires(body.expiresAt ?? "");
  }

  async function signOut() {
    if (config) {
      const client = await browserClient(config);
      await client.auth.signOut();
    }
    window.location.assign("/");
  }

  const laptop = session?.laptop?.online ? "Connected" : "Not connected";

  return (
    <div className="shell">
      <header className="top">
        <div>
          <h1>My Bot</h1>
          <p>{session?.accountName || "Account"} · Laptop {laptop}{session?.version ? ` · ${session.version}` : ""}</p>
        </div>
        <button type="button" onClick={() => void signOut()}>Sign out</button>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="layout">
        <aside className="panel" aria-label="Bots">
          <h2>Bots</h2>
          {bots.map((bot) => {
            const offline = laptopOfflineLabel(bot.available);
            return (
              <button
                key={bot.slug}
                type="button"
                className={offline ? "bot offline" : "bot"}
                aria-current={bot.slug === slug ? "true" : undefined}
                onClick={() => setSlug(bot.slug)}
              >
                <span>{bot.displayName}</span>
                {offline ? <span>{offline}</span> : null}
              </button>
            );
          })}
        </aside>
        <section className="panel" aria-label="Chat">
          <h2>{selected?.displayName || "Chat"}</h2>
          {selected && !selected.available ? <p>Laptop offline</p> : null}
          <div className="thread" aria-live="polite">
            {lines.map((line) => (
              <p key={line.id} className={`bubble ${line.kind}`}>{line.text}</p>
            ))}
          </div>
          <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <label htmlFor="draft">Message</label>
            <textarea id="draft" value={draft} onChange={(event) => setDraft(event.target.value)} disabled={!selected?.available || sending} />
            <div className="actions">
              <button className="primary" type="submit" disabled={!selected?.available || sending || !draft.trim()}>Send</button>
              <button type="button" onClick={() => void stop()} disabled={!sending}>Stop</button>
              {approvalId ? <button type="button" onClick={() => void answer(true)}>Approve</button> : null}
              {approvalId ? <button type="button" onClick={() => void answer(false)}>Deny</button> : null}
            </div>
          </form>
        </section>
        <aside className="panel" aria-label="Account">
          <h2>Connectors</h2>
          <ul>
            {connectors.map((connector) => (
              <li key={connector.id} className="connector">
                <span>{connector.name}</span>
                <strong>{connector.state}</strong>
              </li>
            ))}
          </ul>
          <h2>Link my laptop</h2>
          <button className="accent" type="button" onClick={() => void linkLaptop()}>Link my laptop</button>
          <button type="button" onClick={() => void removeLaptop()}>Remove this laptop</button>
          {code ? <p className="code">{code}</p> : <p className="note">No code yet.</p>}
          {expires ? <p>This code expires at {expires}.</p> : null}
        </aside>
      </div>
    </div>
  );
}
