const version = document.body.dataset.version || "";
const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
// Theme colours: "mybot" (default periwinkle) or "desktop" (matches the laptop app).
const themeColors = {
  mybot: { label: "My Bot (default)", hint: "Periwinkle accent, deep black", dark: ["#0b0b0c", "#7c9cff", "#232327"], light: ["#ffffff", "#3d63f5", "#f0f0f2"] },
  desktop: { label: "Match desktop", hint: "Same colours as My Bot on the laptop", dark: ["#121212", "#116dd2", "#3c3c3c"], light: ["#f7f7f7", "#116dd2", "#d7d7d7"] },
};
function themeCard() {
  const dark = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  const options = Object.entries(themeColors).map(([id, item]) => {
    const [bg, accent, bubble] = item[dark];
    const on = state.colors === id;
    return `<button class="theme-option" role="radio" aria-checked="${on}" data-colors="${id}" aria-label="Theme colors ${esc(item.label)}"><span class="swatch" style="background:${bg}"><i style="background:${bubble}"></i><i style="background:${accent}"></i></span><span class="grow"><strong>${esc(item.label)}</strong><span class="hint">${esc(item.hint)}</span></span><span class="tick" aria-hidden="true">✓</span></button>`;
  }).join("");
  return `<div class="card"><strong>Theme colors</strong><div class="theme-options" role="radiogroup" aria-label="Theme colors">${options}</div><p class="note">Light or dark follows the phone setting.</p></div>`;
}
function readColors() {
  try { return localStorage.getItem("mybot-colors") === "desktop" ? "desktop" : "mybot"; } catch { return "mybot"; }
}
function applyColors(value) {
  const colors = value === "desktop" ? "desktop" : "mybot";
  if (colors === "desktop") document.documentElement.dataset.colors = "desktop";
  else delete document.documentElement.dataset.colors;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const light = (meta.getAttribute("media") || "").includes("light");
    meta.setAttribute("content", themeColors[colors][light ? "light" : "dark"][0]);
  }
  return colors;
}
function setColors(value) {
  const colors = applyColors(value);
  try {
    if (colors === "desktop") localStorage.setItem("mybot-colors", "desktop");
    else localStorage.removeItem("mybot-colors");
  } catch { /* storage can be blocked in private mode; the colours still apply for this visit */ }
  state.colors = colors;
}
const state = {
  colors: applyColors(readColors()),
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
  activity: "",
  remote: { busy: false, text: "" },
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
  meter: null,
  meterOpen: false,
  drawer: false,
  renderedSlug: "",
  forceBottom: false,
  lastRender: "",
  lastOverlays: "",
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
  const key = `${state.screen}:${state.screen === "chat" ? state.slug : ""}`;
  const overlays = `${state.modelOpen ? "m" : ""}${state.drawer ? "d" : ""}`;
  const changed = key !== state.lastRender;
  const overlayChanged = overlays !== state.lastOverlays;
  state.lastRender = key;
  state.lastOverlays = overlays;
  draw();
  const screen = app.querySelector(".screen, .offline");
  if (changed && screen) screen.classList.add("enter");
  if (overlayChanged) app.querySelectorAll(".sheet, .drawer").forEach((element) => element.classList.add("enter"));
}

function draw() {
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
    app.innerHTML = `<section class="screen"><header class="top"><button class="icon-btn" id="back" aria-label="Back">←</button><div><h1>Settings</h1><div class="sub">Version ${esc(version)}</div></div></header><div class="card"><strong>This phone</strong><p>Chat and skills run on the laptop. My Bot does not start a second Hermes gateway.</p><button class="text-btn" id="forget">Forget this phone</button></div>${themeCard()}${installBar()}</section>`;
    document.querySelector("#back").onclick = () => { state.screen = "list"; render(); };
    for (const button of document.querySelectorAll(".theme-option[data-colors]")) {
      button.onclick = () => { setColors(button.dataset.colors); render(); };
    }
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
    const previous = document.querySelector("#messages");
    const sameChat = state.renderedSlug === state.slug;
    const wasAtBottom = !previous || nearBottom(previous);
    const previousTop = previous ? previous.scrollTop : 0;
    const bubbles = state.messages.map((message) => {
      if (message.role === "approval") {
        const pending = message.approvalState === "pending";
        const head = pending ? "Needs your OK" : message.approvalState === "once" ? "Allowed once" : "Denied";
        return `<div class="approval${pending ? " pending" : ""}"><strong>${icons.shield}${head}</strong><div>${esc(message.text)}</div>${pending ? `<div class="row-actions"><button class="text-btn primary" data-once="${esc(message.id)}">Once</button><button class="text-btn danger" data-deny="${esc(message.id)}">Deny</button></div>` : ""}</div>`;
      }
      if (message.role === "user") return `<div class="bubble user">${esc(message.text)}</div>`;
      if (message.role === "tool") return `<div class="tool-line">${icons.tool}<span>${esc(message.text || "Used a tool")}</span></div>`;
      if (message.role === "status") return `<div class="status-line${message.fallback ? " fallback" : ""}">${message.fallback ? "↪ " : ""}${esc(message.text)}</div>`;
      return `<div class="reply">${md(message.text)}</div>`;
    }).join("");
    const live = state.streaming ? `<div class="reply">${md(state.streaming)}</div>` : "";
    const thinking = liveStatusHtml();
    const bot = state.bots.find((item) => item.slug === state.slug) || { slug: state.slug, displayName: state.title };
    const empty = state.messages.length || live || thinking ? "" : `<div class="empty-chat">${face(bot)}<h2>${esc(state.title)}</h2><p class="ask">What can I help with?</p><p>Chats sync with My Bot on your laptop.</p></div>`;
    app.innerHTML = `<section class="screen chat"><header class="top"><button class="icon-btn ghost" id="menu" aria-label="Chats">${icons.menu}</button><div class="grow title-row">${face(bot)}<h1>${esc(state.title)}</h1><button class="chip model-btn" id="model" aria-label="Model">${icons.spark}<span>${esc(state.modelLabel || "Auto")}</span>${icons.down}</button></div><button class="icon-btn ghost" id="skills" aria-label="Skills">${icons.skills}</button></header><div class="messages-wrap"><div class="messages" id="messages">${empty}${bubbles}${live}${thinking}</div><button class="jump" id="jump" aria-label="Jump to latest" hidden>${icons.downArrow}</button></div><div class="composer-wrap"><form class="composer" id="composer"><textarea id="draft" rows="1" placeholder="Message ${esc(state.title)}" aria-label="Message">${esc(state.draft)}</textarea><div class="composer-row">${meterRing()}${state.working ? `<button class="send" type="button" id="stop" aria-label="Stop">${icons.stop}</button>` : `<button class="send" type="submit" aria-label="Send"${state.draft.trim() ? "" : " data-empty"}>${icons.up}</button>`}</div></form></div>${modelSheet()}${drawer()}</section>`;
    const scroller = document.querySelector("#messages");
    const jump = document.querySelector("#jump");
    // Opening or switching a chat always lands on the newest message. While the same chat
    // re-renders (streaming), it stays pinned only if you were already at the bottom.
    const stick = !sameChat || wasAtBottom || state.forceBottom;
    const place = () => {
      if (!scroller) return;
      scroller.scrollTop = stick ? scroller.scrollHeight : previousTop;
      if (jump) jump.hidden = nearBottom(scroller);
    };
    place();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(place);
    state.renderedSlug = state.slug;
    state.forceBottom = false;
    if (scroller && jump) {
      scroller.onscroll = () => { jump.hidden = nearBottom(scroller); };
      jump.onclick = () => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" }); };
    }
    document.querySelector("#menu").onclick = () => { state.drawer = true; render(); };
    const meterBtn = document.querySelector("#meter");
    if (meterBtn) {
      meterBtn.onclick = () => { state.meterOpen = !state.meterOpen; render(); if (state.meterOpen) void loadMeter(state.slug, true); };
      meterBtn.oncontextmenu = (event) => { event.preventDefault(); state.meterOpen = true; render(); };
    }
    document.querySelector("#skills").onclick = () => void loadSkills();
    const modelBtn = document.querySelector("#model");
    if (modelBtn) modelBtn.onclick = () => { state.modelOpen = !state.modelOpen; render(); };
    document.querySelectorAll(".sheet [data-mode]").forEach((button) => {
      button.onclick = () => void pickModel(button.dataset.mode, button.dataset.provider, button.dataset.model);
    });
    const sheetClose = document.querySelector("#sheet-close");
    if (sheetClose) sheetClose.onclick = () => { state.modelOpen = false; render(); };
    wireDrawer();
    const draft = document.querySelector("#draft");
    const send = document.querySelector(".send[type=submit]");
    const grow = () => { draft.style.height = "auto"; draft.style.height = `${Math.min(draft.scrollHeight, 160)}px`; };
    draft.oninput = () => {
      state.draft = draft.value;
      if (send) { if (draft.value.trim()) send.removeAttribute("data-empty"); else send.setAttribute("data-empty", ""); }
      grow();
    };
    draft.onkeydown = (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && window.matchMedia("(pointer: fine)").matches) {
        event.preventDefault();
        void sendChat();
      }
    };
    document.querySelector("#composer").onsubmit = (event) => { event.preventDefault(); void sendChat(); };
    const stop = document.querySelector("#stop");
    if (stop) stop.onclick = () => void api("/api/stop", { method: "POST", body: JSON.stringify({ slug: state.slug }) });
    document.querySelectorAll("[data-once]").forEach((button) => { button.onclick = () => void decide(button.dataset.once, "once"); });
    document.querySelectorAll("[data-deny]").forEach((button) => { button.onclick = () => void decide(button.dataset.deny, "deny"); });
    return;
  }
  state.renderedSlug = "";
  const pinned = state.bots.filter((bot) => bot.pinned);
  const tools = state.tools.map((tool) => `<a class="bot" href="${esc(tool.url)}" target="_blank" rel="noopener noreferrer">${face(tool)}<span class="bot-text"><span class="name">${esc(tool.name)}</span><span class="preview">Opens in the phone browser</span></span></a>`).join("");
  const pins = pinned.map((bot) => `<button class="pin" data-slug="${esc(bot.slug)}"><span class="pin-face">${face(bot)}${Number(bot.unread) > 0 ? `<span class="pin-dot"></span>` : ""}</span><span>${esc(bot.displayName)}</span></button>`).join("");
  app.innerHTML = `<section class="screen home"><header class="top"><span class="mark" aria-hidden="true">${icons.spark}</span><div class="grow"><h1>My Bot</h1></div><button class="icon-btn ghost" id="settings" aria-label="Settings">${icons.gear}</button></header><div class="list"><div class="hello"><h2>${greeting()}</h2><p>Which bot do you want to talk to?</p></div>${pins ? `<div class="label">Pinned</div><div class="pins">${pins}</div>` : ""}<div class="label">Chats</div>${state.bots.map((bot) => botRow(bot)).join("")}${state.bots.length ? "" : `<p class="empty">No Hermes profiles were found on the laptop.</p>`}${tools ? `<div class="label">Tools</div>${tools}` : ""}<p class="version">Version ${esc(version)}</p></div>${installBar()}</section>`;
  document.querySelector("#settings").onclick = () => { state.screen = "settings"; render(); };
  document.querySelectorAll("[data-slug]").forEach((button) => { button.onclick = () => void openBot(button.dataset.slug); });
  wireInstall();
}

const svg = (path, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const icons = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h10"/>', 22),
  spark: svg('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>', 14),
  down: svg('<path d="M6 9l6 6 6-6"/>', 14),
  downArrow: svg('<path d="M12 5v14M5 12l7 7 7-7"/>', 18),
  up: svg('<path d="M12 19V5M5 12l7-7 7 7"/>', 18),
  stop: svg('<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>', 18),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  skills: svg('<path d="M4 19.5V5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-1.5z"/><path d="M8 7h6M8 11h6"/>'),
  shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>', 15),
  tool: svg('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>', 14),
};

function nearBottom(element) {
  return element.scrollHeight - element.scrollTop - element.clientHeight < 80;
}

function greeting() {
  const hour = new Date().getHours();
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}

function botRow(bot, selected = false) {
  const unread = Number(bot.unread) || 0;
  const badge = unread > 1 ? `<span class="badge">${unread > 99 ? "99+" : unread}</span>` : unread === 1 ? `<span class="dot" aria-label="Unread"></span>` : "";
  return `<button class="bot${selected ? " on" : ""}${unread ? " unread" : ""}" data-slug="${esc(bot.slug)}">${face(bot)}<span class="bot-text"><span class="name">${esc(bot.displayName)}</span><span class="preview">${esc(bot.preview || bot.title || "Start a conversation")}</span></span>${badge}</button>`;
}

function drawer() {
  if (!state.drawer) return "";
  return `<div class="backdrop" id="drawer-close"></div><aside class="drawer" aria-label="Chats"><div class="drawer-head"><span class="mark" aria-hidden="true">${icons.spark}</span><strong>My Bot</strong></div><div class="label">Chats</div><div class="drawer-list">${state.bots.map((bot) => botRow(bot, bot.slug === state.slug)).join("")}</div><button class="drawer-foot" id="drawer-home">All chats</button></aside>`;
}

function wireDrawer() {
  const close = document.querySelector("#drawer-close");
  if (close) close.onclick = () => { state.drawer = false; render(); };
  const home = document.querySelector("#drawer-home");
  if (home) home.onclick = () => { state.drawer = false; state.screen = "list"; state.modelOpen = false; render(); };
  document.querySelectorAll(".drawer [data-slug]").forEach((button) => {
    button.onclick = () => { state.drawer = false; void openBot(button.dataset.slug); };
  });
}

function modelSheet() {
  if (!state.modelOpen) return "";
  const groups = (state.modelGroups || []).filter((group) => group.connected);
  const option = (label, detail, on, attrs) => `<button type="button" class="option${on ? " on" : ""}" ${attrs}><span><span class="name">${esc(label)}</span>${detail ? `<span class="preview">${esc(detail)}</span>` : ""}</span>${on ? "✓" : ""}</button>`;
  const rows = [
    option("Auto", "Picks the best connected brain for each message", state.modelChoice.mode === "auto", `data-mode="auto"`),
    ...groups.flatMap((group) => [
      `<div class="label">${esc(group.label)}</div>`,
      ...(group.models || []).map((model) => option(model.label, "", state.modelChoice.mode === "manual" && state.modelChoice.provider === group.id && state.modelChoice.model === model.id, `data-mode="manual" data-provider="${esc(group.id)}" data-model="${esc(model.id)}"`)),
    ]),
  ].join("");
  return `<div class="backdrop" id="sheet-close"></div><div class="sheet model-menu" role="menu"><div class="grabber"></div><h2>Choose a brain</h2><p>Applies to this bot on the laptop too.</p>${rows}</div>`;
}

/** A small Markdown subset. Everything is escaped first, so replies cannot inject HTML. */
function inline(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`);
}

function md(source) {
  const lines = String(source ?? "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let para = [];
  let list = null;
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`);
    para = [];
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line.startsWith("```")) {
      flush();
      const code = [];
      for (i += 1; i < lines.length && !lines[i].trim().startsWith("```"); i += 1) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (!line) { flush(); continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d{1,3}[.)]\s+(.*)$/.exec(line);
    if (heading) { flush(); out.push(`<h${Math.min(heading[1].length + 2, 6)}>${inline(heading[2])}</h${Math.min(heading[1].length + 2, 6)}>`); continue; }
    if (bullet || numbered) {
      const kind = bullet ? "ul" : "ol";
      if (para.length) { out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; }
      if (list !== kind) { if (list) out.push(`</${list}>`); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline((bullet || numbered)[1])}</li>`);
      continue;
    }
    if (line.startsWith(">")) { flush(); out.push(`<blockquote>${inline(line.replace(/^>\s?/, ""))}</blockquote>`); continue; }
    if (list) { out.push(`</${list}>`); list = null; }
    para.push(line);
  }
  flush();
  return out.join("");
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
  state.activity = "";
  state.remote = { busy: false, text: "" };
  state.modelOpen = false;
  state.drawer = false;
  state.draft = "";
  try {
    const response = await api(`/api/messages?slug=${encodeURIComponent(slug)}`);
    if (!response.ok) throw new Error("offline");
    const messages = (await response.json()).messages || [];
    if (state.slug !== slug) return;
    state.messages = messages;
    state.screen = "chat";
    state.renderedSlug = "";
    state.meter = null;
    state.meterOpen = false;
    render();
    await loadModels(slug);
    void loadMeter(slug);
  } catch (error) {
    if (error instanceof Error && error.message === "pair") { render(); return; }
    state.screen = "offline";
    render();
  }
}

// Plan usage ring. The laptop reads the numbers; the phone only shows them.
function meterRing() {
  const meter = state.meter;
  const stateName = meter && meter.snapshot ? meter.snapshot.state : "unknown";
  const percent = meter && typeof meter.percent === "number" ? Math.max(0, Math.min(100, meter.percent)) : null;
  const lines = meter && Array.isArray(meter.lines) && meter.lines.length ? meter.lines : ["Usage unknown"];
  const circumference = 2 * Math.PI * 7;
  const fill = stateName === "local"
    ? `<circle class="ring-dot" cx="9" cy="9" r="3"/>`
    : percent ? `<circle class="ring-fill" cx="9" cy="9" r="7" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="${((percent / 100) * circumference).toFixed(2)} ${circumference.toFixed(2)}" transform="rotate(-90 9 9)"/>` : "";
  const tip = state.meterOpen ? `<div class="usage-tip" role="tooltip">${lines.map((line, index) => `<span class="${index === 0 ? "tip-title" : "tip-line"}">${esc(line)}</span>`).join("")}</div>` : "";
  return `<span class="usage-meter"><button class="icon-btn ghost meter-btn" type="button" id="meter" aria-label="${esc(`Plan usage: ${lines.join(". ")}`)}" aria-expanded="${state.meterOpen ? "true" : "false"}"><svg class="usage-ring ${esc(stateName)}" width="20" height="20" viewBox="0 0 18 18" aria-hidden="true"><circle class="ring-track" cx="9" cy="9" r="7" fill="none" stroke-width="2.4"/>${fill}</svg></button>${tip}</span>`;
}

async function loadMeter(slug, refresh = false) {
  try {
    const response = await api(`/api/usage/meter?slug=${encodeURIComponent(slug)}${refresh ? "&refresh=1" : ""}`);
    if (!response.ok) return;
    const body = await response.json();
    if (state.slug !== slug) return;
    state.meter = body;
    if (state.screen === "chat") render();
  } catch {
    // Grey ring stays when the laptop cannot read usage.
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
    void loadMeter(state.slug);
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
  state.activity = "";
  state.messages.push({ id: `local-${Date.now()}`, role: "user", text, approvalState: null });
  state.forceBottom = true;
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
        // The live line only ever shows a step the brain really reported on the laptop.
        if (event.type === "activity" || (event.type === "status" && !event.notice)) state.activity = event.text || "";
        if (event.type === "approval") state.messages.push({ id: event.id, role: "approval", text: event.text, approvalState: "pending" });
        if (event.type === "tool") state.messages.push({ id: `tool-${Date.now()}`, role: "tool", text: event.name, approvalState: null });
        if (event.type === "done") {
          state.messages.push({ id: `done-${Date.now()}`, role: "assistant", text: event.text || state.streaming, approvalState: null });
          state.streaming = "";
        }
        if (event.type === "status" && event.notice) state.messages.push({ id: `note-${Date.now()}-${state.messages.length}`, role: "status", text: event.text, approvalState: null, fallback: event.fallback === true });
        if (event.type === "error") state.messages.push({ id: `err-${Date.now()}`, role: "status", text: event.text, approvalState: null });
        render();
      }
    }
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "pair") state.screen = "offline";
  }
  state.working = false;
  state.activity = "";
  render();
  void loadMeter(state.slug);
}

const THINKING = "Thinking…";

/** The live status line: the latest real step, or "Thinking…" when the brain has not reported one. */
function liveStatusText(latest) {
  const clean = typeof latest === "string" ? latest.replace(/\s+/g, " ").trim() : "";
  return clean || THINKING;
}

function liveStatusHtml() {
  const busy = state.working || state.remote.busy;
  if (!busy) return "";
  const line = liveStatusText(state.working ? state.activity : state.remote.text);
  return `<div class="live-status" id="live-status" role="status" aria-live="polite"><span class="shimmer-text">${esc(line)}</span></div>`;
}

/** Repaint only the live line, so a chat that is working on the laptop never steals the draft's focus. */
function paintLive() {
  const scroller = document.querySelector("#messages");
  if (!scroller) return;
  const pinned = nearBottom(scroller);
  const current = document.querySelector("#live-status");
  const html = liveStatusHtml();
  if (!html) { if (current) current.remove(); return; }
  if (current) current.outerHTML = html;
  else scroller.insertAdjacentHTML("beforeend", html);
  if (pinned) scroller.scrollTop = scroller.scrollHeight;
}

async function reloadMessages(slug) {
  const response = await api(`/api/messages?slug=${encodeURIComponent(slug)}`);
  if (!response.ok) return;
  const messages = (await response.json()).messages || [];
  if (state.slug !== slug || state.working) return;
  state.messages = messages;
  render();
}

/** Chats started on the laptop: show the same live line the desktop shows, then the reply. */
async function pollActivity() {
  if (state.screen !== "chat" || !state.slug || state.working) return;
  if (typeof document !== "undefined" && document.hidden) return;
  const slug = state.slug;
  try {
    const response = await api(`/api/activity?slug=${encodeURIComponent(slug)}`);
    if (!response.ok) return;
    const body = await response.json();
    if (state.slug !== slug || state.working || state.screen !== "chat") return;
    const next = { busy: body.busy === true, text: body.busy === true ? String(body.text || "") : "" };
    const was = state.remote;
    state.remote = next;
    if (was.busy !== next.busy) { await reloadMessages(slug); return; }
    if (was.text !== next.text) paintLive();
  } catch {
    /* The next poll tries again. */
  }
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
  window.__mybot = { boot, face, pairWithCode, openBot, pickModel, loadMeter, md, render, sendChat, pollActivity, liveStatusText, getState: () => state };
} else {
  if ("serviceWorker" in navigator) void navigator.serviceWorker.register("sw.js");
  void boot();
  setInterval(() => { void pollActivity(); }, 2000);
}
