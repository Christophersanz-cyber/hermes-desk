const version = document.body.dataset.version || "";
const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
const state = {
  token: localStorage.getItem("mybot-device") || "",
  screen: "boot",
  bots: [],
  tools: [],
  slug: "",
  title: "",
  messages: [],
  draft: "",
  streaming: "",
  working: false,
  skills: [],
  protected: false,
  skill: null,
  skillText: "",
  error: "",
  pairCode: "",
  installEvent: null,
  installHidden: localStorage.getItem("mybot-install-dismissed") === "1" || standalone,
  modelLabel: "Auto",
  modelChoice: { mode: "auto", provider: "claude", model: "" },
  modelGroups: [],
  modelOpen: false,
  stickToBottom: true,
};

const app = document.querySelector("#app");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[char]));
}

function authHeaders(json) {
  const headers = { authorization: `Bearer ${state.token}` };
  if (json) headers["content-type"] = "application/json";
  return headers;
}

function endpoint(path) {
  return new URL(path.replace(/^\//, ""), new URL(".", location.href)).toString();
}

async function api(path, options = {}) {
  const response = await fetch(endpoint(path), {
    ...options,
    headers: { ...authHeaders(Boolean(options.body)), ...(options.headers || {}) },
  });
  if (response.status === 401) {
    state.token = "";
    localStorage.removeItem("mybot-device");
    state.screen = "pair";
    throw new Error("pair");
  }
  return response;
}

function face(bot) {
  const avatar = String(bot.avatar || "").trim();
  const letter = String(bot.displayName || bot.name || bot.icon || "?").slice(0, 1) || "?";
  const color = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(avatar);
  if (color) return `<span class="avatar" style="background:${color[0]}" aria-hidden="true">${esc(letter)}</span>`;
  if (avatar.startsWith("data:image/")) return `<span class="avatar photo" aria-hidden="true"><img alt="" src="${esc(avatar)}" /></span>`;
  return `<span class="avatar" aria-hidden="true">${esc(avatar || bot.icon || letter)}</span>`;
}

function installBar() {
  if (state.installHidden) return "";
  return `<div class="install"><span>Install My Bot on this phone</span><button class="text-btn primary" id="install">Install</button><button class="text-btn" id="dismiss">Dismiss</button></div>`;
}

function render() {
  if (state.screen === "offline") {
    app.innerHTML = `<section class="offline"><div><h2>Laptop offline</h2><p>My Bot on the laptop is not reachable. Leave the laptop on and signed in to Tailscale, then try again.</p><button class="text-btn primary" id="retry">Retry</button></div></section>`;
    document.querySelector("#retry").onclick = () => void boot();
    return;
  }
  if (state.screen === "pair") {
    app.innerHTML = `<section class="offline"><div><h2>Pair this phone</h2><p>On the laptop, open My Bot, Settings, Mobile, and enter the 8-character code. The phone needs Tailscale as well. Version ${esc(version)}</p><form class="pair-form" id="pair-form"><label for="pair-code">Pairing code</label><input id="pair-code" name="pair-code" aria-label="Pairing code" maxlength="9" autocapitalize="characters" autocomplete="one-time-code" spellcheck="false" value="${esc(state.pairCode)}" placeholder="K7P3-QD2M" /><button class="text-btn primary" type="submit">Pair</button>${state.error ? `<p role="alert">${esc(state.error)}</p>` : ""}</form></div></section>`;
    const input = document.querySelector("#pair-code");
    input.oninput = () => { state.pairCode = input.value; };
    document.querySelector("#pair-form").onsubmit = (event) => {
      event.preventDefault();
      void pairWithCode(input.value);
    };
    return;
  }
  if (state.screen === "settings") {
    app.innerHTML = `<section class="screen"><header class="top"><button class="icon-btn" id="back" aria-label="Back">←</button><div><h1>Settings</h1><div class="sub">Version ${esc(version)}</div></div></header><div class="card"><strong>This phone</strong><p>Chat and skills run on the laptop. My Bot does not start a second Hermes gateway.</p><button class="text-btn" id="forget">Forget this phone</button></div>${installBar()}</section>`;
    document.querySelector("#back").onclick = () => { state.screen = "list"; render(); };
    document.querySelector("#forget").onclick = () => { localStorage.removeItem("mybot-device"); state.token = ""; state.screen = "pair"; render(); };
    wireInstall();
    return;
  }
  if (state.screen === "skill") {
    app.innerHTML = `<section class="screen"><header class="top"><button class="icon-btn" id="back" aria-label="Back">←</button><div class="grow"><h1>${esc(state.skill.name)}</h1><div class="sub">${esc(state.skill.path)}</div></div><button class="text-btn primary" id="save">Save</button></header><textarea class="editor" id="skill-text" ${state.protected || state.skill.binary ? "readonly" : ""}>${esc(state.skillText)}</textarea><p class="empty">${esc(state.error)}</p></section>`;
    document.querySelector("#back").onclick = () => { state.screen = "skills"; render(); };
    const save = document.querySelector("#save");
    if (save) save.onclick = () => void saveSkill();
    return;
  }
  if (state.screen === "skills") {
    const rows = state.skills.map((skill) => `<button class="bot" data-folder="${esc(skill.folder)}"><span class="avatar">✎</span><span><span class="name">${esc(skill.name)}</span><span class="preview">${esc(skill.description || skill.folder)}</span></span></button>`).join("");
    app.innerHTML = `<section class="screen"><header class="top"><button class="icon-btn" id="back" aria-label="Back">←</button><h1>Skills</h1></header><div class="list">${rows || `<p class="empty">No skills on this bot.</p>`}${state.protected ? `<p class="empty">The mail profile is read-only.</p>` : ""}</div></section>`;
    document.querySelector("#back").onclick = () => { state.screen = "chat"; render(); };
    document.querySelectorAll("[data-folder]").forEach((button) => { button.onclick = () => void openSkill(button.dataset.folder); });
    return;
  }
  if (state.screen === "chat") {
    const bubbles = state.messages.map((message) => {
      if (message.role === "approval" && message.approvalState === "pending") {
        return `<div class="bubble approval"><strong>Approval</strong><div>${esc(message.text)}</div><div class="row-actions"><button class="text-btn primary" data-once="${esc(message.id)}">Once</button><button class="text-btn" data-deny="${esc(message.id)}">Deny</button></div></div>`;
      }
      const role = message.role === "user" ? "user" : message.role === "approval" ? "approval" : "assistant";
      return `<div class="bubble ${role}">${esc(message.text)}</div>`;
    }).join("");
    const live = state.streaming ? `<div class="bubble assistant">${esc(state.streaming)}</div>` : "";
    const empty = !state.messages.length && !state.streaming && !state.working
      ? `<div class="empty"><strong>${esc(state.title)}</strong>What can I help with?</div>`
      : "";
    const groups = (state.modelGroups || []).filter((group) => group.connected);
    const modelMenu = state.modelOpen
      ? `<div class="model-menu" role="menu">${[`<button type="button" class="${state.modelChoice.mode === "auto" ? "on" : ""}" data-mode="auto">Auto</button>`, ...groups.flatMap((group) => [`<div class="model-group-head">${esc(group.label)}</div>`, ...(group.models || []).map((model) => `<button type="button" class="${state.modelChoice.mode === "manual" && state.modelChoice.provider === group.id && state.modelChoice.model === model.id ? "on" : ""}" data-mode="manual" data-provider="${esc(group.id)}" data-model="${esc(model.id)}">${esc(model.label)}</button>`)])].join("")}</div>`
      : "";
    app.innerHTML = `<section class="screen"><header class="top"><button class="icon-btn" id="back" aria-label="Back">←</button><div class="grow"><h1>${esc(state.title)}</h1><button class="text-btn model-btn" id="model" aria-label="Model">${esc(state.modelLabel || "Auto")}</button></div><button class="text-btn" id="skills">Skills</button></header>${modelMenu}<div class="messages" id="messages">${empty}${bubbles}${live}${state.working && !state.streaming ? `<div class="bubble assistant">···</div>` : ""}</div><div class="composer-wrap"><form class="composer" id="composer"><textarea id="draft" rows="1" placeholder="Message ${esc(state.title)}" aria-label="Message">${esc(state.draft)}</textarea>${state.working ? `<button class="send" type="button" id="stop" aria-label="Stop">■</button>` : `<button class="send" type="submit" aria-label="Send">↑</button>`}</form></div></section>`;
    const scroller = document.querySelector("#messages");
    if (scroller) {
      if (state.stickToBottom) scroller.scrollTop = scroller.scrollHeight;
      scroller.onscroll = () => {
        const gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
        state.stickToBottom = gap < 120;
      };
    }
    document.querySelector("#back").onclick = () => { state.screen = "list"; state.modelOpen = false; render(); };
    document.querySelector("#skills").onclick = () => void loadSkills();
    const modelBtn = document.querySelector("#model");
    if (modelBtn) modelBtn.onclick = () => { state.modelOpen = !state.modelOpen; render(); };
    document.querySelectorAll(".model-menu [data-mode]").forEach((button) => {
      button.onclick = () => void pickModel(button.dataset.mode, button.dataset.provider, button.dataset.model);
    });
    const draft = document.querySelector("#draft");
    draft.oninput = () => { state.draft = draft.value; };
    document.querySelector("#composer").onsubmit = (event) => { event.preventDefault(); void sendChat(); };
    const stop = document.querySelector("#stop");
    if (stop) stop.onclick = () => void api("/api/stop", { method: "POST", body: JSON.stringify({ slug: state.slug }) });
    document.querySelectorAll("[data-once]").forEach((button) => { button.onclick = () => void decide(button.dataset.once, "once"); });
    document.querySelectorAll("[data-deny]").forEach((button) => { button.onclick = () => void decide(button.dataset.deny, "deny"); });
    return;
  }
  const pinned = state.bots.filter((bot) => bot.pinned);
  const rest = state.bots.filter((bot) => !bot.pinned);
  const botRow = (bot) => `<button class="bot" data-slug="${esc(bot.slug)}">${face(bot)}<span><span class="name">${esc(bot.displayName)}</span><span class="preview">${esc(bot.preview || bot.title || "")}</span></span></button>`;
  const tools = state.tools.map((tool) => `<a class="bot" href="${esc(tool.url)}" target="_blank" rel="noopener noreferrer">${face(tool)}<span><span class="name">${esc(tool.name)}</span><span class="preview">Opens in the phone browser</span></span></a>`).join("");
  app.innerHTML = `<section class="screen"><header class="top"><div class="grow"><h1>My Bot</h1><div class="sub">Version ${esc(version)}</div></div><button class="icon-btn" id="settings" aria-label="Settings">⚙</button></header><div class="list">${pinned.length ? `<div class="label">Pinned</div>${pinned.map(botRow).join("")}` : ""}${rest.map(botRow).join("")}${state.bots.length ? "" : `<p class="empty">No Hermes profiles were found on the laptop.</p>`}${tools ? `<div class="label">Tools</div>${tools}` : ""}</div>${installBar()}</section>`;
  document.querySelector("#settings").onclick = () => { state.screen = "settings"; render(); };
  document.querySelectorAll("[data-slug]").forEach((button) => { button.onclick = () => void openBot(button.dataset.slug); });
  wireInstall();
}

function wireInstall() {
  const install = document.querySelector("#install");
  const dismiss = document.querySelector("#dismiss");
  if (install) install.onclick = async () => {
    if (!state.installEvent) return;
    await state.installEvent.prompt();
    state.installHidden = true;
    render();
  };
  if (dismiss) dismiss.onclick = () => {
    localStorage.setItem("mybot-install-dismissed", "1");
    state.installHidden = true;
    render();
  };
}

async function boot() {
  const code = new URLSearchParams(location.search).get("pair");
  if (code) {
    history.replaceState(null, "", location.pathname);
    state.pairCode = code;
    try {
      const response = await fetch(endpoint("/api/pair"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      if (response.ok) {
        const body = await response.json();
        state.token = body.token;
        localStorage.setItem("mybot-device", body.token);
        state.error = "";
      } else {
        const body = await response.json().catch(() => null);
        state.error = body?.error || "That pairing code is not valid.";
      }
    } catch {
      state.screen = "offline";
      render();
      return;
    }
  }
  if (!state.token) {
    state.screen = "pair";
    render();
    return;
  }
  try {
    const bots = await api("/api/bots");
    const tools = await api("/api/tools");
    if (!bots.ok) throw new Error("offline");
    state.bots = (await bots.json()).bots || [];
    state.tools = tools.ok ? (await tools.json()).tools || [] : [];
    state.screen = "list";
    render();
  } catch (error) {
    if (error instanceof Error && error.message === "pair") { render(); return; }
    state.screen = "offline";
    render();
  }
}

async function pairWithCode(raw) {
  const code = String(raw || "").trim();
  state.pairCode = code;
  if (!code) {
    state.error = "Enter the 8-character pairing code.";
    state.screen = "pair";
    render();
    return;
  }
  try {
    const response = await fetch(endpoint("/api/pair"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      state.error = body?.error || "That pairing code is not valid.";
      state.screen = "pair";
      render();
      return;
    }
    const body = await response.json();
    state.token = body.token || "";
    if (state.token) localStorage.setItem("mybot-device", state.token);
    state.error = "";
    await boot();
  } catch {
    state.screen = "offline";
    render();
  }
}

async function openBot(slug) {
  state.slug = slug;
  state.title = state.bots.find((bot) => bot.slug === slug)?.displayName || slug;
  state.streaming = "";
  state.working = false;
  state.modelOpen = false;
  state.stickToBottom = true;
  try {
    const response = await api(`/api/messages?slug=${encodeURIComponent(slug)}`);
    if (!response.ok) throw new Error("offline");
    state.messages = (await response.json()).messages || [];
    state.screen = "chat";
    render();
    await loadModels(slug);
  } catch (error) {
    if (error instanceof Error && error.message === "pair") { render(); return; }
    state.screen = "offline";
    render();
  }
}

function applyModel(body) {
  if (!body || typeof body !== "object") return;
  state.modelChoice = body.choice && typeof body.choice === "object" ? body.choice : state.modelChoice;
  state.modelLabel = body.label || "Auto";
  state.modelGroups = Array.isArray(body.groups) ? body.groups : [];
  state.modelOpen = false;
}

async function loadModels(slug) {
  try {
    const response = await api(`/api/models?slug=${encodeURIComponent(slug)}`);
    if (!response.ok) return;
    applyModel(await response.json());
    if (state.screen === "chat" && state.slug === slug) render();
  } catch {
    // Keep Auto when the laptop has no catalog yet.
  }
}

async function pickModel(mode, provider, model) {
  const choice = state.modelChoice || {};
  try {
    const response = await api("/api/models", {
      method: "PUT",
      body: JSON.stringify({
        slug: state.slug,
        mode,
        provider: provider || choice.provider,
        model: model || choice.model,
      }),
    });
    if (!response.ok) return;
    applyModel(await response.json());
    render();
  } catch {
    state.modelOpen = false;
    render();
  }
}

async function sendChat() {
  const text = state.draft.trim();
  if (!text || state.working) return;
  state.draft = "";
  state.working = true;
  state.streaming = "";
  state.stickToBottom = true;
  state.messages.push({ id: `local-${Date.now()}`, role: "user", text, approvalState: null });
  render();
  try {
    const response = await api("/api/chat", { method: "POST", body: JSON.stringify({ slug: state.slug, text }) });
    if (!response.ok || !response.body) {
      const message = await response.json().catch(() => null);
      state.messages.push({ id: `err-${Date.now()}`, role: "status", text: message?.error || "Could not send.", approvalState: null });
      state.working = false;
      render();
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      buffer += decoder.decode(step.value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const part of parts) {
        const dataLine = part.split("\n").find((line) => line.startsWith("data:"));
        if (!dataLine) continue;
        const event = JSON.parse(dataLine.slice(5).trim());
        if (event.type === "delta") state.streaming = event.text || "";
        if (event.type === "approval") state.messages.push({ id: event.id, role: "approval", text: event.text, approvalState: "pending" });
        if (event.type === "tool") state.messages.push({ id: `tool-${Date.now()}`, role: "tool", text: event.name, approvalState: null });
        if (event.type === "done") {
          state.messages.push({ id: `done-${Date.now()}`, role: "assistant", text: event.text || state.streaming, approvalState: null });
          state.streaming = "";
        }
        if (event.type === "error") state.messages.push({ id: `err-${Date.now()}`, role: "status", text: event.text, approvalState: null });
        render();
      }
    }
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "pair") state.screen = "offline";
  }
  state.working = false;
  render();
}

async function decide(id, choice) {
  await api("/api/approval", { method: "POST", body: JSON.stringify({ id, choice }) });
  state.messages = state.messages.map((message) => message.id === id ? { ...message, approvalState: choice } : message);
  render();
}

async function loadSkills() {
  const response = await api(`/api/skills?slug=${encodeURIComponent(state.slug)}`);
  const body = await response.json();
  state.skills = body.skills || [];
  state.protected = Boolean(body.protected);
  state.screen = "skills";
  render();
}

async function openSkill(folder) {
  const response = await api(`/api/skill?slug=${encodeURIComponent(state.slug)}&folder=${encodeURIComponent(folder)}&path=SKILL.md`);
  const body = await response.json();
  const skill = state.skills.find((item) => item.folder === folder);
  state.skill = { folder, name: skill?.name || folder, path: "SKILL.md", binary: Boolean(body.binary) };
  state.skillText = body.binary ? "This file is not text." : (body.text || "");
  state.error = "";
  state.screen = "skill";
  render();
}

async function saveSkill() {
  const content = document.querySelector("#skill-text").value;
  const response = await api("/api/skill", { method: "PUT", body: JSON.stringify({ slug: state.slug, folder: state.skill.folder, path: "SKILL.md", content }) });
  const body = await response.json();
  state.error = body.ok ? "Saved on the laptop." : (body.errors || [body.error] || ["Could not save."]).join(" ");
  state.skillText = content;
  render();
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.installEvent = event;
  render();
});

if (window.__MYBOT_TEST__) {
  window.__mybot = { boot, face, pairWithCode, openBot, pickModel, getState: () => state };
} else {
  if ("serviceWorker" in navigator) void navigator.serviceWorker.register("sw.js");
  void boot();
}
