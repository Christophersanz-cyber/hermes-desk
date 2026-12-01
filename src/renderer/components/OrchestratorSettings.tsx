import { useEffect, useState } from "react";
import type { OrchestratorStatus } from "../../shared/api";
import { DEFAULT_CLAUDE_MODEL, modelLabel } from "../../shared/brain";
import { activeModelText, cleanModelChoice, cleanRouteTable, DEFAULT_MODEL_CHOICE, ROUTE_TAGS, type RouteTag } from "../../shared/models";
import { authStatusLabel, type AuthView } from "../../shared/subscription-auth";
import type { DeskSettings } from "../../shared/types";
import { TOOL_KINDS, type Risk, type ToolKind } from "../../shared/registry";
import { ModelPicker } from "./ModelPicker";

const TAG_LABEL: Record<RouteTag, string> = {
  coding: "Coding",
  reasoning: "Reasoning",
  quick: "Quick question",
  search: "Web search",
  long: "Long document",
  private: "Private / offline",
};

export function OrchestratorSettings({ settings, save }: { settings: DeskSettings; save: (patch: Partial<DeskSettings>) => void }) {
  const [status, setStatus] = useState<OrchestratorStatus | null>(null);
  const [key, setKey] = useState("");
  const [openAiKey, setOpenAiKey] = useState("");
  const [cursorKey, setCursorKey] = useState("");
  const [defaultOpen, setDefaultOpen] = useState(false);
  const [cursorSaved, setCursorSaved] = useState(false);
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ToolKind>("task");
  const [invoke, setInvoke] = useState<"cli" | "http" | "mcp">("cli");
  const [target, setTarget] = useState("");
  const [risks, setRisks] = useState<Risk[]>([]);
  const [modelDraft, setModelDraft] = useState(settings.claudeModel || DEFAULT_CLAUDE_MODEL);
  const [auth, setAuth] = useState<{ claude: AuthView; chatgpt: AuthView; grok: AuthView } | null>(null);

  function loadAuth() {
    void window.hermesDesk.subscriptionStatus().then(setAuth).catch(() => setAuth(null));
  }

  function reload() {
    void window.hermesDesk.orchestratorStatus().then(setStatus).catch((error: Error) => setNotice(error.message));
    void window.hermesDesk.cursorStatus().then((next) => setCursorSaved(next.keySaved)).catch(() => setCursorSaved(false));
  }

  useEffect(() => {
    reload();
    loadAuth();
    window.addEventListener("focus", loadAuth);
    return () => window.removeEventListener("focus", loadAuth);
  }, []);
  useEffect(() => setModelDraft(settings.claudeModel || DEFAULT_CLAUDE_MODEL), [settings.claudeModel]);

  const brain = settings.brain || "claude";
  const claudeSub = settings.useClaudeSubscription !== false;
  const chatgptSub = settings.useChatgptSubscription !== false;
  const grokSub = settings.useGrokSubscription !== false;
  const active = status
    ? activeModelText(status.label, status.model, status.substituted, status.preferred)
    : "Checking which model answers.";

  return (
    <>
      <section className="set-group">
        <h2>Orchestrator</h2>
        <div className="set-card">
          <div className="set-row">
            <div className="grow">
              <strong>Use my Claude subscription</strong>
              <p>Claude Code on this computer answers Claude chats. Paid API keys are never used as a fallback.</p>
              <p className="sub-auth" aria-label="Claude subscription status">{auth ? authStatusLabel(auth.claude) : "Checking sign-in"}</p>
            </div>
            <button type="button" className="text-btn sign-in" aria-label="Sign in to Claude" onClick={() => { void window.hermesDesk.subscriptionLogin("claude").then(() => loadAuth()).catch((error: Error) => setNotice(error.message)); }}>Sign in</button>
            <button type="button" className={claudeSub ? "toggle on" : "toggle"} aria-label="Use my subscription for Claude" aria-pressed={claudeSub} onClick={() => save({ useClaudeSubscription: !claudeSub })}><i /></button>
          </div>
          <div className="set-row">
            <div className="grow">
              <strong>Use my ChatGPT subscription</strong>
              <p>Codex on this computer answers ChatGPT chats. Paid API keys are never used as a fallback.</p>
              <p className="sub-auth" aria-label="ChatGPT subscription status">{auth ? authStatusLabel(auth.chatgpt) : "Checking sign-in"}</p>
            </div>
            <button type="button" className="text-btn sign-in" aria-label="Sign in to ChatGPT" onClick={() => { void window.hermesDesk.subscriptionLogin("chatgpt").then(() => loadAuth()).catch((error: Error) => setNotice(error.message)); }}>Sign in</button>
            <button type="button" className={chatgptSub ? "toggle on" : "toggle"} aria-label="Use my subscription for ChatGPT" aria-pressed={chatgptSub} onClick={() => save({ useChatgptSubscription: !chatgptSub })}><i /></button>
          </div>
          <div className="set-row">
            <div className="grow">
              <strong>Use my Grok subscription</strong>
              <p>Grok Build on this computer answers Grok chats. The grok CLI is required. My Bot does not call xAI without it.</p>
              <p className="sub-auth" aria-label="Grok subscription status">{auth ? authStatusLabel(auth.grok) : "Checking sign-in"}</p>
            </div>
            <button type="button" className="text-btn sign-in" aria-label="Sign in to Grok" onClick={() => { void window.hermesDesk.subscriptionLogin("grok").then(() => loadAuth()).catch((error: Error) => setNotice(error.message)); }}>Sign in</button>
            <button type="button" className={grokSub ? "toggle on" : "toggle"} aria-label="Use my subscription for Grok" aria-pressed={grokSub} onClick={() => save({ useGrokSubscription: !grokSub })}><i /></button>
          </div>
          <label className="field">
            <span>Fallback order</span>
            <select aria-label="Fallback order" value={brain} onChange={(event) => {
              const next = event.target.value;
              if (next === "claude" || next === "nous" || next === "chatgpt" || next === "grok" || next === "ollama") save({ brain: next });
            }}>
              <option value="claude">Claude, then Nous, ChatGPT, Grok, Ollama</option>
              <option value="nous">Nous, then ChatGPT, Grok, Ollama</option>
              <option value="chatgpt">ChatGPT, then Grok, Ollama</option>
              <option value="grok">Grok, then Ollama</option>
              <option value="ollama">Ollama only</option>
            </select>
          </label>
          <p className="meta">Auto in the composer still uses the routing table to choose who answers. This list is only tried after that model is unavailable. A manual pick stays on that model.</p>
          <div className="set-row">
            <div className="grow">
              <strong>Default model</strong>
              <p>Used when a chat has not picked its own model.</p>
            </div>
            <ModelPicker
              choice={cleanModelChoice(settings.modelDefault) ?? DEFAULT_MODEL_CHOICE}
              open={defaultOpen}
              onOpenChange={setDefaultOpen}
              onChange={(next) => save({ modelDefault: next })}
            />
          </div>
          <label className="field">
            <span>Claude model</span>
            <input aria-label="Claude model" value={modelDraft} onChange={(event) => setModelDraft(event.target.value)} onBlur={() => {
              const next = modelDraft.trim();
              if (/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(next)) save({ claudeModel: next });
            }} />
          </label>
          <p className="meta">Auto uses {modelLabel(settings.claudeModel || DEFAULT_CLAUDE_MODEL)} ({settings.claudeModel || DEFAULT_CLAUDE_MODEL}). The subscription CLI asks for {settings.claudeModel || DEFAULT_CLAUDE_MODEL}. The Anthropic API key route still sends claude-opus-4-6.</p>
          <div className="set-row">
            <div className="grow">
              <strong>Answer plain messages in one call</strong>
              <p>A message that does not name a tool skips the planner. Turn this off to plan every My Bot message.</p>
            </div>
            <button type="button" className={settings.fastMyBot !== false ? "toggle on" : "toggle"} aria-label="Answer plain messages in one call" aria-pressed={settings.fastMyBot !== false} onClick={() => save({ fastMyBot: settings.fastMyBot === false })}><i /></button>
          </div>
          <div className="set-row">
            <div className="grow">
              <strong>Send all memory</strong>
              <p>Off sends the newest facts and the ones that overlap the message, up to 2,000 characters. On sends every fact, as before.</p>
            </div>
            <button type="button" className={settings.sendAllMemory === true ? "toggle on" : "toggle"} aria-label="Send all memory" aria-pressed={settings.sendAllMemory === true} onClick={() => save({ sendAllMemory: settings.sendAllMemory !== true })}><i /></button>
          </div>
          <div className="set-row">
            <div className="grow">
              <strong>Keep Claude warm (experimental)</strong>
              <p>Leaves one Claude process open between turns. Off by default. Any error falls back to starting Claude for that turn.</p>
            </div>
            <button type="button" className={settings.keepClaudeWarm === true ? "toggle on" : "toggle"} aria-label="Keep Claude warm (experimental)" aria-pressed={settings.keepClaudeWarm === true} onClick={() => save({ keepClaudeWarm: settings.keepClaudeWarm !== true })}><i /></button>
          </div>
          <p>Active model: {active}</p>
          <label className="field">
            <span>Anthropic key</span>
            <input aria-label="Anthropic key" type="password" value={key} autoComplete="off" onChange={(event) => setKey(event.target.value)} />
          </label>
          <p className="meta">{status?.keySaved ? "A key is saved in Windows Credential Manager. It is used when Claude Code is missing, signed out, or at its plan limit." : "No key saved. Claude chats use Claude Code until a key is saved."}</p>
          <label className="field">
            <span>OpenAI key</span>
            <input aria-label="OpenAI key" type="password" value={openAiKey} autoComplete="off" onChange={(event) => setOpenAiKey(event.target.value)} />
          </label>
          <p className="meta">{status?.openaiKeySaved ? "An OpenAI key is saved in Windows Credential Manager. It is used when Codex is missing, signed out, or at its plan limit." : "No OpenAI key saved. ChatGPT chats use Codex until a key is saved."}</p>
          <div className="row-actions">
            <button className="text-btn primary" onClick={() => {
              void window.hermesDesk.saveOpenAIKey(openAiKey).then(() => { setOpenAiKey(""); setNotice("Saved the OpenAI key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Save OpenAI key</button>
            <button className="text-btn" onClick={() => {
              void window.hermesDesk.clearOpenAIKey().then(() => { setNotice("Removed the OpenAI key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Remove OpenAI key</button>
          </div>
          <div className="row-actions">
            <button className="text-btn primary" onClick={() => {
              void window.hermesDesk.saveAnthropicKey(key).then(() => { setKey(""); setNotice("Saved the Anthropic key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Save key</button>
            <button className="text-btn" onClick={() => {
              void window.hermesDesk.clearAnthropicKey().then(() => { setNotice("Removed the Anthropic key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Remove key</button>
            <button className="text-btn" onClick={() => {
              void window.hermesDesk.connectClaudeDesktop().then((result) => {
                setNotice(result.backup ? "Added My Bot to Claude Desktop. Other entries were left in place. A backup is next to the config file. Restart Claude Desktop to load it." : "Added My Bot to Claude Desktop. Restart Claude Desktop to load it.");
              }).catch((error: Error) => setNotice(error.message));
            }}>Connect to Claude Desktop</button>
          </div>
          <p className="meta">Claude Desktop can call My Bot’s tools. The button merges one entry and leaves every other entry in place.</p>
          <label className="field">
            <span>Cursor key</span>
            <input aria-label="Cursor key" type="password" value={cursorKey} autoComplete="off" onChange={(event) => setCursorKey(event.target.value)} />
          </label>
          <p className="meta">{cursorSaved ? "A Cursor key is saved. Settings, Connectors shows Connected after api.cursor.com accepts it." : "Cloud agents use a key stored in Windows Credential Manager. Settings, Connectors shows Connected or Not connected."}</p>
          <div className="row-actions">
            <button className="text-btn primary" onClick={() => {
              void window.hermesDesk.saveCursorKey(cursorKey).then(() => { setCursorKey(""); setNotice("Saved the Cursor key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Save Cursor key</button>
            <button className="text-btn" onClick={() => {
              void window.hermesDesk.clearCursorKey().then(() => { setNotice("Removed the Cursor key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Remove Cursor key</button>
          </div>
        </div>
      </section>
      <section className="set-group">
        <h2>Auto routing</h2>
        <div className="set-card">
          <p className="meta">Auto tags a message on this computer. It does not send the text out just to label it. Private stays on Ollama and does not fall back to a cloud model.</p>
          {ROUTE_TAGS.map((tag) => {
            const table = cleanRouteTable(settings.routeTable);
            const row = table[tag];
            if (tag === "private") {
              return (
                <div key={tag} className="set-row">
                  <div className="grow">
                    <strong>{TAG_LABEL[tag]}</strong>
                    <p>Ollama on this computer.</p>
                  </div>
                </div>
              );
            }
            return (
              <div key={tag} className="set-row">
                <div className="grow"><strong>{TAG_LABEL[tag]}</strong></div>
                <select aria-label={`${TAG_LABEL[tag]} provider`} value={row.provider} onChange={(event) => {
                  const provider = event.target.value;
                  if (provider !== "claude" && provider !== "chatgpt" && provider !== "grok" && provider !== "nous" && provider !== "ollama") return;
                  save({ routeTable: { ...table, [tag]: { ...row, provider } } });
                }}>
                  <option value="claude">Claude</option>
                  <option value="chatgpt">ChatGPT</option>
                  <option value="grok">Grok Build</option>
                  <option value="nous">Nous</option>
                  <option value="ollama">Ollama</option>
                </select>
                <input aria-label={`${TAG_LABEL[tag]} model`} value={row.model} onChange={(event) => save({ routeTable: { ...table, [tag]: { ...row, model: event.target.value } } })} />
              </div>
            );
          })}
        </div>
      </section>
      <section className="set-group">
        <h2>Tools the orchestrator can use</h2>
        <div className="set-card">
          {(status?.tools ?? []).map((tool) => {
            const enabled = !(settings.disabledTools ?? []).includes(tool.id);
            const connection = tool.connection === "connected" ? "Connected" : tool.connection === "opens-in-view" ? "Opens in its view" : "Not connected";
            return (
              <div key={tool.id} className="set-row">
                <div className="grow">
                  <strong>{tool.name}</strong>
                  <p>{tool.kind} · {connection}{tool.risks.length ? ` · asks before ${tool.risks.join(", ")}` : ""}</p>
                </div>
                <button className={enabled ? "toggle on" : "toggle"} aria-label={`${enabled ? "Disable" : "Enable"} ${tool.name}`} onClick={() => {
                  const current = new Set(settings.disabledTools ?? []);
                  if (enabled) current.add(tool.id);
                  else current.delete(tool.id);
                  save({ disabledTools: [...current] });
                }}><i /></button>
                {tool.custom && <button className="text-btn danger" onClick={() => void window.hermesDesk.removeCapability(tool.id).then(() => reload())}>Remove</button>}
              </div>
            );
          })}
        </div>
      </section>
      <section className="set-group">
        <h2>Add a tool</h2>
        <div className="set-card">
          <label className="field">
            <span>Name</span>
            <input aria-label="Tool name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field">
            <span>Kind</span>
            <select aria-label="Tool kind" value={kind} onChange={(event) => setKind(event.target.value as ToolKind)}>
              {TOOL_KINDS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>How it runs</span>
            <select aria-label="How it runs" value={invoke} onChange={(event) => setInvoke(event.target.value as "cli" | "http" | "mcp")}>
              <option value="cli">CLI command</option>
              <option value="http">HTTP endpoint</option>
              <option value="mcp">MCP URL</option>
            </select>
          </label>
          <label className="field">
            <span>{invoke === "cli" ? "Command" : "Address"}</span>
            <input aria-label="Tool target" value={target} onChange={(event) => setTarget(event.target.value)} />
          </label>
          <div className="row-actions">
            {(["spend", "send", "delete", "deploy", "push"] as Risk[]).map((risk) => (
              <button key={risk} className={risks.includes(risk) ? "pill on" : "pill"} onClick={() => setRisks((current) => current.includes(risk) ? current.filter((item) => item !== risk) : [...current, risk])}>{risk}</button>
            ))}
          </div>
          <button className="text-btn primary" onClick={() => {
            void window.hermesDesk.addCapability({ name, kind, invoke, target, risks }).then(() => {
              setName("");
              setTarget("");
              setRisks([]);
              setNotice("Added that tool.");
              reload();
            }).catch((error: Error) => setNotice(error.message));
          }}>Add tool</button>
        </div>
      </section>
      {notice && <div className="banner">{notice}</div>}
    </>
  );
}
