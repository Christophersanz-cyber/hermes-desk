const version = document.body.dataset.version || "";
const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
// Theme colours: "mybot" (default periwinkle) or "desktop" (matches the laptop app).
const themeColors = {
  mybot: { label: "Elevate OS", hint: "Periwinkle accent, deep black", dark: ["#0b0b0c", "#7c9cff", "#232327"], light: ["#ffffff", "#3d63f5", "#f0f0f2"] },
  desktop: { label: "Match desktop", hint: "Same colours as Elevate OS on the laptop", dark: ["#121212", "#116dd2", "#3c3c3c"], light: ["#f7f7f7", "#116dd2", "#d7d7d7"] },
  cortana: { label: "Cortana (default)", hint: "Navy glass with a blue halo", dark: ["#0a1730", "#3da5ff", "#1c3f73"], light: ["#f3f8ff", "#0b63c7", "#d6e8ff"] },
};
function cleanColors(value) {
  // Cortana is the default from 0.14.0.
  return value === "desktop" || value === "mybot" ? value : "cortana";
}
// Bot colours: the same rule as src/shared/bot-color.ts. The laptop sends "color" (0.13.0 and
// later); an older laptop does not, so the phone picks the same default itself.
const MAIN_BOT_COLOR = "#3DA5FF";
const BOT_COLOR_PALETTE = ["#2DD4BF", "#A78BFA", "#FBBF24", "#F472B6", "#34D399", "#FB923C"];
function botColorHash(text) {
  let hash = 0;
  for (const char of String(text).toLowerCase()) hash = (hash * 31 + (char.codePointAt(0) || 0)) % 1000003;
  return hash;
}
function botColor(bot) {
  const saved = /^#([0-9a-f]{6})$/i.exec(String((bot && bot.color) || "").trim());
  if (saved) return `#${saved[1].toUpperCase()}`;
  const slug = String((bot && bot.slug) || "").trim().toLowerCase();
  if (!slug || slug === "my-bot" || slug === "hermes" || slug === "default") return MAIN_BOT_COLOR;
  return BOT_COLOR_PALETTE[botColorHash(slug) % BOT_COLOR_PALETTE.length];
}
/** The halo (same markup and classes as the laptop). The delay keeps the sweep moving smoothly across re-renders. */
function haloHtml(color, size, haloState, inner = "") {
  const sizeClass = size >= 56 ? "" : size > 30 ? " halo--md" : " halo--sm";
  const small = sizeClass === " halo--sm";
  const ripples = small ? "" : `<span class="ripple r1"><span class="ripple-ring"></span></span><span class="ripple r2"><span class="ripple-ring"></span></span><span class="ripple r3"><span class="ripple-ring"></span></span>`;
  const phase = -(Date.now() % 144000);
  return `<span class="halo${sizeClass}" style="--size:${size}px;--hc:${color};--t0:${phase}ms" data-state="${haloState || "idle"}" aria-hidden="true">${small ? "" : `<span class="bloom"></span>`}<span class="glass"></span><span class="ring-o"></span>${sizeClass ? "" : `<span class="ring-i"></span>`}<span class="sweep-wrap"><span class="sweep"></span></span>${ripples}${inner ? `<span class="halo-core">${inner}</span>` : ""}</span>`;
}
function ringFace(bot, size) {
  return `<span class="bot-face" style="width:${size}px;height:${size}px">${haloHtml(botColor(bot), size, "idle", face(bot))}</span>`;
}
function toolLineLabel(text) {
  const clean = String(text || "").trim();
  if (!clean) return "Used a tool";
  const cut = clean.indexOf(": ");
  const name = (cut > 0 && cut <= 60 ? clean.slice(0, cut) : clean).trim() || "a tool";
  return name.toLowerCase().startsWith("used ") ? name : `Used ${name}`;
}
function chatHaloState() {
  if (state.streaming) return "speaking";
  if (state.working || (state.remote && state.remote.busy)) return "thinking";
  return "idle";
}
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
  try {
    const stored = localStorage.getItem("mybot-colors");
    if (localStorage.getItem("mybot-colors-migrated014") !== "1") {
      // One time: before 0.14 only a real pick (Match desktop or Cortana) was stored, so nothing
      // stored, or the old default, moves to Cortana. Picks made after this are kept forever.
      localStorage.setItem("mybot-colors-migrated014", "1");
      if (stored !== "desktop" && stored !== "cortana") {
        localStorage.setItem("mybot-colors", "cortana");
        return "cortana";
      }
    }
    return cleanColors(stored);
  } catch { return "cortana"; }
}
function applyColors(value) {
  const colors = cleanColors(value);
  if (colors !== "mybot") document.documentElement.dataset.colors = colors;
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
    // Every pick is stored, Elevate OS included, so it is never migrated again.
    localStorage.setItem("mybot-colors", colors);
    localStorage.setItem("mybot-colors-chosen", "1");
    localStorage.setItem("mybot-colors-migrated014", "1");
  } catch { /* storage can be blocked in private mode; the colours still apply for this visit */ }
  state.colors = colors;
}
const state = {
  colors: applyColors(readColors()),
  token: localStorage.getItem("mybot-device") || "",
  screen: "boot",
  bots: [],
  tools: [],
  groups: [],
  group: null,
  slug: "",
  title: "",
  messages: [],
  draft: "",
  streaming: "",
  working: false,
  activity: "",
  workStart: null,
  remote: { busy: false, text: "", startedAt: null },
  chatAbort: null,
  skills: [],
  protected: false,
  skill: null,
  skillText: "",
  openPage: null,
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
  pendingNew: 0,
  seenMessageIds: [],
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
  if (bot.slug === "my-bot" && (!avatar || avatar === "M" || avatar === "halo")) return "";
  const color = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(avatar);
  if (color) return `<span class="avatar" style="background:${color[0]}" aria-hidden="true">${esc(letter)}</span>`;
  if (avatar.startsWith("data:image/")) return `<span class="avatar photo" aria-hidden="true"><img alt="" src="${esc(avatar)}" /></span>`;
  return `<span class="avatar" aria-hidden="true">${esc(avatar || bot.icon || letter)}</span>`;
}

function installBar() {
  if (state.installHidden) return "";
  return `<div class="install"><span>Install Elevate OS on this phone</span><button class="text-btn primary" id="install">Install</button><button class="text-btn" id="dismiss">Dismiss</button></div>`;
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
    app.innerHTML = `<section class="offline"><div><h2>Laptop offline</h2><p>Elevate OS on the laptop is not reachable. Leave the laptop on and signed in to Tailscale, then try again.</p><button class="text-btn primary" id="retry">Retry</button></div></section>`;
    document.querySelector("#retry").onclick = () => void boot();
    return;
  }
  if (state.screen === "pair") {
    app.innerHTML = `<section class="offline"><div><h2>Pair this phone</h2><p>On the laptop, open Elevate OS, Settings, Mobile, and enter the 8-character code. The phone needs Tailscale as well. Version ${esc(version)}</p><form class="pair-form" id="pair-form"><label for="pair-code">Pairing code</label><input id="pair-code" name="pair-code" aria-label="Pairing code" maxlength="9" autocapitalize="characters" autocomplete="one-time-code" spellcheck="false" value="${esc(state.pairCode)}" placeholder="K7P3-QD2M" /><button class="text-btn primary" type="submit">Pair</button>${state.error ? `<p role="alert">${esc(state.error)}</p>` : ""}</form></div></section>`;
    const input = document.querySelector("#pair-code");
    input.oninput = () => { state.pairCode = input.value; };
    document.querySelector("#pair-form").onsubmit = (event) => {
      event.preventDefault();
      void pairWithCode(input.value);
    };
    return;
  }
  if (state.screen === "settings") {
    app.innerHTML = `<section class="screen"><header class="top"><button class="icon-btn" id="back" aria-label="Back">←</button><div><h1>Settings</h1><div class="sub">Version ${esc(version)}</div></div></header><div class="card"><strong>This phone</strong><p>Chat and skills run on the laptop. Elevate OS does not start a second Hermes gateway.</p><button class="text-btn" id="forget">Forget this phone</button></div>${notifyCard()}${themeCard()}${installBar()}</section>`;
    document.querySelector("#back").onclick = () => { state.screen = "list"; render(); };
    for (const button of document.querySelectorAll(".theme-option[data-colors]")) {
      button.onclick = () => { setColors(button.dataset.colors); render(); };
    }
    const notify = document.querySelector("#notify");
    if (notify) notify.onclick = () => { void Notification.requestPermission().then(() => render()); };
    document.querySelector("#forget").onclick = () => { localStorage.removeItem("mybot-device"); state.token = ""; state.screen = "pair"; render(); };
    wireInstall();
    return;
  }
  if (state.screen === "page" && state.openPage) {
    const page = state.openPage;
    const sections = (page.document && page.document.sections) || [{ type: "markdown", body: page.body || "" }];
    const parts = [];
    let stats = [];
    const flushStats = () => {
      if (!stats.length) return;
      parts.push(`<div class="page-stat-grid">${stats.join("")}</div>`);
      stats = [];
    };
    for (const section of sections) {
      if (section.type === "stat") {
        stats.push(`<div class="page-stat"><strong>${esc(section.value)}</strong><span>${esc(section.label)}</span></div>`);
        continue;
      }
      flushStats();
      if (section.type === "table") {
        const head = `<tr>${(section.columns || []).map((col) => `<th>${esc(col)}</th>`).join("")}</tr>`;
        const rows = (section.rows || []).map((row) => `<tr>${(section.columns || []).map((_, i) => `<td>${esc(row[i] || "")}</td>`).join("")}</tr>`).join("");
        parts.push(`<div class="page-table"><table>${head}${rows}</table></div>`);
      } else if (section.type === "chart") {
        const labels = section.labels || [];
        const values = ((section.series && section.series[0] && section.series[0].values) || []).map((n) => Number(n) || 0);
        const max = Math.max(1, ...values.map((n) => Math.abs(n)));
        const bars = labels.map((label, i) => {
          const h = Math.round(((Math.abs(values[i] || 0) / max) * 80));
          return `<div class="page-bar"><i style="height:${h}px"></i><span>${esc(label)}</span></div>`;
        }).join("");
        parts.push(`<figure class="page-chart-wrap"><figcaption>${esc(section.title || "Chart")}</figcaption><div class="page-bars">${bars}</div></figure>`);
      } else if (section.type === "checklist") {
        parts.push(`<ul>${(section.items || []).map((item) => `<li>${item.done ? "☑" : "☐"} ${esc(item.text)}</li>`).join("")}</ul>`);
      } else if (section.type === "callout") {
        parts.push(`<aside class="page-callout">${esc(section.body)}</aside>`);
      } else {
        parts.push(`<div class="reply">${md(section.body || "")}</div>`);
      }
    }
    flushStats();
    app.innerHTML = `<section class="screen"><header class="top"><button class="icon-btn" id="back" aria-label="Back">←</button><div class="grow"><h1>${esc(page.title)}</h1></div></header><div class="page-view"><p class="page-kicker">Page</p><p class="page-lede">Stored on this computer.</p>${parts.join("")}</div></section>`;
    document.querySelector("#back").onclick = () => { state.screen = "chat"; state.openPage = null; render(); };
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
      if (message.role === "tool") return `<div class="tool-line">${icons.tool}<span>${esc(toolLineLabel(message.text))}</span></div>`;
      if (message.role === "status") return `<div class="status-line${message.fallback ? " fallback" : ""}">${message.fallback ? "↪ " : ""}${esc(message.text)}</div>`;
      if (state.group && message.role === "error") return `<div class="status-line error">${esc(message.text)}</div>`;
      if (state.group && !message.clarify) return `${groupReply(message)}${cardHtml(message)}${workedHtml(message.worked)}`;
      return `${message.clarify ? "" : `<div class="reply bot-bubble">${md(message.text)}</div>`}${cardHtml(message)}${workedHtml(message.worked)}`;
    }).join("");
    const live = state.streaming ? `<div class="reply bot-bubble">${md(state.streaming)}</div>` : "";
    const thinking = liveStatusHtml();
    const bot = state.group
      ? { slug: state.slug, displayName: state.title, title: groupMembers(state.group).length === 1 ? "1 bot" : `${groupMembers(state.group).length} bots`, color: MAIN_BOT_COLOR }
      : state.bots.find((item) => item.slug === state.slug) || { slug: state.slug, displayName: state.title };
    const color = botColor(bot);
    const halo = chatHaloState();
    const empty = state.messages.length || live || thinking ? "" : `<div class="empty-chat">${haloHtml(color, 120, halo)}<h2>${esc(state.title)}</h2><p class="ask">What can I help with?</p><p>Chats sync with Elevate OS on your laptop.</p></div>`;
    const ids = state.messages.map((message) => message.id);
    const stickNow = !sameChat || wasAtBottom || state.forceBottom;
    if (stickNow) state.pendingNew = 0;
    else {
      const seen = new Set(state.seenMessageIds || []);
      const added = ids.filter((id) => id && !seen.has(id)).length;
      if (added) state.pendingNew = (state.pendingNew || 0) + added;
    }
    state.seenMessageIds = ids;
    const badge = state.pendingNew > 0 ? `<span class="jump-badge">${state.pendingNew > 9 ? "9+" : state.pendingNew}</span>` : "";
    app.innerHTML = `<section class="screen chat"><header class="top"><button class="icon-btn ghost" id="menu" aria-label="Chats">${icons.menu}</button><div class="grow title-row">${haloHtml(color, 34, halo)}<div class="title-stack"><h1>${esc(state.title)}</h1>${bot.title ? `<span class="sub" id="chat-sub">${esc(bot.title)}</span>` : ""}</div>${state.group ? "" : `<button class="chip model-btn" id="model" aria-label="Model">${icons.spark}<span>${esc(state.modelLabel || "Auto")}</span>${icons.down}</button>`}</div>${state.group ? "" : `<button class="icon-btn ghost" id="skills" aria-label="Skills">${icons.skills}</button>`}</header><div class="messages-wrap"><div class="messages" id="messages" style="--bot:${color}">${empty}${bubbles}${live}${thinking}</div><button class="jump" id="jump" aria-label="Jump to latest" hidden>${icons.downArrow}${badge}</button></div><div class="composer-wrap"><form class="composer" id="composer"><textarea id="draft" rows="1" placeholder="Message ${esc(state.title)}" aria-label="Message">${esc(state.draft)}</textarea><div class="composer-row">${state.group ? "" : meterRing()}${state.working ? `<button class="send" type="button" id="stop" aria-label="Stop">${icons.stop}</button>` : `<button class="send" type="submit" aria-label="Send"${state.draft.trim() ? "" : " data-empty"}>${icons.up}</button>`}</div></form></div>${state.group ? "" : modelSheet()}${drawer()}</section>`;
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
      scroller.onscroll = () => {
        const atBottom = nearBottom(scroller);
        jump.hidden = atBottom;
        if (atBottom) {
          state.pendingNew = 0;
          jump.querySelector(".jump-badge")?.remove();
        }
      };
      jump.onclick = () => {
        state.pendingNew = 0;
        jump.querySelector(".jump-badge")?.remove();
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduce ? "auto" : "smooth" });
      };
    }
    document.querySelector("#menu").onclick = () => { state.drawer = true; render(); };
    const meterBtn = document.querySelector("#meter");
    if (meterBtn) {
      meterBtn.onclick = () => { state.meterOpen = !state.meterOpen; render(); if (state.meterOpen) void loadMeter(state.slug, true); };
      meterBtn.oncontextmenu = (event) => { event.preventDefault(); state.meterOpen = true; render(); };
    }
    const skillsBtn = document.querySelector("#skills");
    if (skillsBtn) skillsBtn.onclick = () => void loadSkills();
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
    if (stop) stop.onclick = () => void (state.group
      ? api("/api/group/stop", { method: "POST", body: JSON.stringify({ id: state.group.id }) })
      : api("/api/stop", { method: "POST", body: JSON.stringify({ slug: state.slug }) }));
    document.querySelectorAll("[data-once]").forEach((button) => { button.onclick = () => void decide(button.dataset.once, "once"); });
    document.querySelectorAll("[data-deny]").forEach((button) => { button.onclick = () => void decide(button.dataset.deny, "deny"); });
    document.querySelectorAll("[data-option]").forEach((button) => { button.onclick = () => void pickOption(button.dataset.id, button.dataset.option); });
    document.querySelectorAll("[data-clarify]").forEach((form) => {
      form.onsubmit = (event) => {
        event.preventDefault();
        const id = form.dataset.clarify;
        const answers = {};
        form.querySelectorAll("input[data-qid]").forEach((input) => {
          if (input.value.trim()) answers[input.dataset.qid] = input.value.trim();
        });
        void sendClarify(id, answers);
      };
    });
    document.querySelectorAll("[data-choice]").forEach((button) => {
      button.onclick = () => {
        const input = button.closest("label")?.querySelector("input[data-qid]");
        if (input) input.value = button.dataset.choice;
      };
    });
    document.querySelectorAll("[data-draft-send]").forEach((form) => {
      form.onsubmit = (event) => {
        event.preventDefault();
        void sendDraft(form.dataset.draftSend, {
          recipients: form.querySelector("[name=recipients]")?.value || "",
          subject: form.querySelector("[name=subject]")?.value || "",
          body: form.querySelector("[name=body]")?.value || "",
          from: form.querySelector("[name=from]")?.value || "",
        });
      };
    });
    document.querySelectorAll("[data-draft-discard]").forEach((button) => { button.onclick = () => void discardDraft(button.dataset.draftDiscard); });
    document.querySelectorAll("[data-page]").forEach((button) => { button.onclick = () => void openPage(button.dataset.page); });
    document.querySelectorAll("[data-open-bot]").forEach((button) => { button.onclick = () => void openNewBot(button.dataset.openBot); });
    return;
  }
  state.renderedSlug = "";
  const pinned = state.bots.filter((bot) => bot.pinned);
  const tools = state.tools.map((tool) => `<a class="bot tool-row" href="${esc(tool.url)}" target="_blank" rel="noopener noreferrer">${face(tool)}<span class="bot-text"><span class="name">${esc(tool.name)}</span><span class="preview">Opens in the phone browser</span></span></a>`).join("");
  const pins = pinned.map((bot) => `<button class="pin" data-slug="${esc(bot.slug)}"><span class="pin-face">${ringFace(bot, 56)}${Number(bot.unread) > 0 ? `<span class="pin-dot"></span>` : ""}</span><span>${esc(bot.displayName)}</span></button>`).join("");
  const others = state.bots.filter((bot) => bot.slug !== "my-bot");
  const groupRows = groupsHtml(false);
  app.innerHTML = `<section class="screen home"><header class="top brand-top">${brandHtml()}<button class="icon-btn ghost" id="settings" aria-label="Settings">${icons.gear}</button></header><div class="list"><div class="hello"><h2>${greeting()}</h2><p>Which bot do you want to talk to?</p></div>${pins ? `<div class="label">Pinned</div><div class="pins">${pins}</div>` : ""}<h2 class="label" id="bots-label">Bots</h2>${others.map((bot) => botRow(bot)).join("")}${others.length ? "" : `<p class="empty">No Hermes profiles were found on the laptop.</p>`}${groupRows}${tools ? `<h2 class="label" id="tools-label">Tools</h2>${tools}` : ""}<p class="version">Version ${esc(version)}</p></div>${installBar()}</section>`;  document.querySelector("#settings").onclick = () => { state.screen = "settings"; render(); };
  document.querySelectorAll("[data-slug]").forEach((button) => { button.onclick = () => void openBot(button.dataset.slug); });
  document.querySelectorAll("[data-group]").forEach((button) => { button.onclick = () => void openGroup(button.dataset.group); });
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

/** Elevate OS at the top: its halo and the live status of the chat (Idle, Thinking, Speaking). */
function brandHtml(id = "brand") {
  const me = state.bots.find((bot) => bot.slug === "my-bot") || { slug: "my-bot", displayName: "Elevate OS" };
  const live = chatHaloState();
  const label = live.charAt(0).toUpperCase() + live.slice(1);
  return `<button type="button" class="brand" id="${id}" data-slug="my-bot" aria-label="Elevate OS, ${label}">${haloHtml(botColor(me), 40, live)}<span class="brand-copy"><strong>Elevate OS</strong><span class="brand-status" data-state="${live}" role="status">${label}</span></span></button>`;
}

/** Group chats (0.14.1). An older laptop answers 404 and the list stays empty, so the section never shows. */
async function loadGroups() {
  try {
    const response = await api("/api/groups");
    if (!response.ok) { state.groups = []; return; }
    const groups = (await response.json()).groups;
    state.groups = Array.isArray(groups) ? groups.filter((group) => group && typeof group.id === "string") : [];
  } catch (error) {
    if (error instanceof Error && error.message === "pair") throw error;
    state.groups = [];
  }
}

function groupMembers(group) {
  if (Array.isArray(group.memberBots) && group.memberBots.length) return group.memberBots;
  return (Array.isArray(group.members) ? group.members : []).map((slug) => state.bots.find((bot) => bot.slug === slug) || { slug, displayName: slug });
}

function groupRow(group, selected = false) {
  const members = groupMembers(group);
  const dots = members.slice(0, 5).map((member) => `<i style="background:${botColor(member)}"></i>`).join("");
  const count = members.length === 1 ? "1 bot" : `${members.length} bots`;
  return `<button class="bot group-row${selected ? " on" : ""}" data-group="${esc(group.id)}"><span class="group-dots" aria-hidden="true">${dots}</span><span class="bot-text"><span class="name">${esc(group.name)}</span><span class="preview">${esc(group.preview || count)}</span></span></button>`;
}

function groupsHtml(inDrawer) {
  if (!state.groups.length) return "";
  return `<h2 class="label" id="${inDrawer ? "drawer-groups-label" : "groups-label"}">Groups</h2>${state.groups.map((group) => groupRow(group, inDrawer && !!state.group && state.group.id === group.id)).join("")}`;
}

/** Each group reply wears the colour and name of the member who wrote it (matches the laptop). */
function groupReply(message) {
  const speaker = message.speaker || (message.bot && message.bot.slug ? groupMembers(state.group).find((m) => m.slug === message.bot.slug) : null);
  const tint = speaker ? ` style="--bot:${botColor(speaker)}"` : "";
  const tag = `<span class="bot-tag"${tint}><i aria-hidden="true"></i>${esc(speaker ? speaker.displayName : message.model || "Bot")}</span>`;
  return `<div class="group-reply"${tint}>${tag}<div class="reply bot-bubble">${md(message.text)}</div></div>`;
}

async function openGroup(id) {
  const group = state.groups.find((item) => item.id === id);
  if (!group) return;
  state.group = group;
  state.slug = `group-${id}`;
  state.title = group.name;
  state.streaming = "";
  state.working = false;
  state.activity = "";
  state.workStart = null;
  state.remote = { busy: false, text: "", startedAt: null };
  state.modelOpen = false;
  state.drawer = false;
  state.draft = "";
  try {
    const response = await api(`/api/group/messages?id=${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error("offline");
    const body = await response.json();
    if (state.slug !== `group-${id}`) return;
    state.messages = body.messages || [];
    state.screen = "chat";
    state.renderedSlug = "";
    state.meter = null;
    state.meterOpen = false;
    render();
  } catch (error) {
    if (error instanceof Error && error.message === "pair") { render(); return; }
    state.screen = "offline";
    render();
  }
}

/** Fresh history for whichever chat is open: a group or a bot. */
async function fetchHistory(slug) {
  const url = state.group ? `/api/group/messages?id=${encodeURIComponent(state.group.id)}` : `/api/messages?slug=${encodeURIComponent(slug)}`;
  const response = await api(url);
  if (!response.ok) return null;
  return (await response.json()).messages || [];
}

function botRow(bot, selected = false) {
  const unread = Number(bot.unread) || 0;
  const badge = unread > 1 ? `<span class="badge">${unread > 99 ? "99+" : unread}</span>` : unread === 1 ? `<span class="dot" aria-label="Unread"></span>` : "";
  return `<button class="bot${selected ? " on" : ""}${unread ? " unread" : ""}" data-slug="${esc(bot.slug)}">${ringFace(bot, 44)}<span class="bot-text"><span class="name">${esc(bot.displayName)}</span><span class="preview">${esc(bot.preview || bot.title || "Start a conversation")}</span></span>${badge}</button>`;
}

function drawer() {
  if (!state.drawer) return "";
  const others = state.bots.filter((bot) => bot.slug !== "my-bot");
  const tools = state.tools.map((tool) => `<a class="bot tool-row" href="${esc(tool.url)}" target="_blank" rel="noopener noreferrer">${face(tool)}<span class="bot-text"><span class="name">${esc(tool.name)}</span></span></a>`).join("");
  return `<div class="backdrop" id="drawer-close"></div><aside class="drawer" aria-label="Chats"><div class="drawer-head">${brandHtml("drawer-brand")}</div><div class="drawer-list"><h2 class="label">Bots</h2>${others.map((bot) => botRow(bot, !state.group && bot.slug === state.slug)).join("")}${groupsHtml(true)}${tools ? `<h2 class="label">Tools</h2>${tools}` : ""}</div><button class="drawer-foot" id="drawer-home">All chats</button></aside>`;
}

function wireDrawer() {
  const close = document.querySelector("#drawer-close");
  if (close) close.onclick = () => { state.drawer = false; render(); };
  const home = document.querySelector("#drawer-home");
  if (home) home.onclick = () => { state.drawer = false; state.screen = "list"; state.modelOpen = false; render(); };
  document.querySelectorAll(".drawer [data-slug]").forEach((button) => {
    button.onclick = () => { state.drawer = false; void openBot(button.dataset.slug); };
  });
  document.querySelectorAll(".drawer [data-group]").forEach((button) => {
    button.onclick = () => { state.drawer = false; void openGroup(button.dataset.group); };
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
    await loadGroups();
    state.screen = "list";
    render();
    const wanted = new URLSearchParams(location.hash.slice(1)).get("chat");
    if (wanted && state.bots.some((bot) => bot.slug === wanted)) {
      history.replaceState(null, "", location.pathname + location.search);
      await openBot(wanted);
    }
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

/** A bot Elevate OS just created from chat: reload the list so it shows, then open it. */
async function refreshBotList() {
  try {
    const bots = await api("/api/bots");
    if (bots.ok) state.bots = (await bots.json()).bots || state.bots;
  } catch {
    /* The list catches up on the next load. */
  }
}

async function openNewBot(slug) {
  await refreshBotList();
  if (state.bots.some((bot) => bot.slug === slug)) await openBot(slug);
}

async function openBot(slug) {
  state.group = null;
  state.slug = slug;
  state.title = state.bots.find((bot) => bot.slug === slug)?.displayName || slug;
  state.streaming = "";
  state.working = false;
  state.activity = "";
  state.workStart = null;
  state.remote = { busy: false, text: "", startedAt: null };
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
  const lines = meter && Array.isArray(meter.lines) && meter.lines.length ? meter.lines : ["No usage data"];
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
  state.workStart = null;
  const slug = state.slug;
  const abort = typeof AbortController === "function" ? new AbortController() : null;
  state.chatAbort = abort;
  state.messages.push({ id: `local-${Date.now()}`, role: "user", text, approvalState: null });
  state.forceBottom = true;
  render();
  try {
    const group = state.group;
    const response = await (group
      ? api("/api/group/chat", { method: "POST", body: JSON.stringify({ id: group.id, text }), ...(abort ? { signal: abort.signal } : {}) })
      : api("/api/chat", { method: "POST", body: JSON.stringify({ slug, text }), ...(abort ? { signal: abort.signal } : {}) }));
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
        if (event.type === "clarify" && !state.messages.some((message) => message.id === event.id)) {
          state.messages.push({
            id: event.id,
            role: "assistant",
            text: event.prompt,
            approvalState: null,
            question: { prompt: event.prompt, options: (event.questions || []).flatMap((item) => item.choices || []), picked: "" },
            clarify: { state: "pending", answer: "", questions: event.questions || [] },
          });
        }
        if (event.type === "tool") state.messages.push({ id: `tool-${Date.now()}`, role: "tool", text: event.name, approvalState: null });
        if (event.type === "step") state.messages.push({ id: `step-${Date.now()}-${state.messages.length}`, role: "tool", text: event.tool || "a tool", approvalState: null });
        // The timer counts from the start time the laptop reports.
        if (event.type === "start" && event.startedAt) state.workStart = event.startedAt;
        if (event.type === "done" && state.group) {
          // Every member replies in turn: the laptop's saved thread says who wrote each reply.
          const fresh = await fetchHistory(slug);
          if (fresh && state.slug === slug) state.messages = fresh;
          state.streaming = "";
        } else if (event.type === "done") {
          const reply = event.text || state.streaming;
          state.messages.push({ id: `done-${Date.now()}`, role: "assistant", text: reply, approvalState: null, ...(event.worked ? { worked: event.worked } : {}), ...(event.page ? { page: event.page } : {}), ...(event.bot ? { bot: event.bot } : {}) });
          if (event.bot) void refreshBotList();
          state.streaming = "";
          notifyReply(slug, reply);
          const fresh = await fetchHistory(slug);
          if (fresh && fresh.length && state.slug === slug) state.messages = fresh;
        }
        if (event.type === "status" && event.notice) state.messages.push({ id: `note-${Date.now()}-${state.messages.length}`, role: "status", text: event.text, approvalState: null, fallback: event.fallback === true });
        if (event.type === "error") state.messages.push({ id: `err-${Date.now()}`, role: "status", text: event.text, approvalState: null });
        render();
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message === "pair") {
      /* pairing screen already shown */
    } else if (state.chatAbort === abort) {
      // The stream broke (the phone slept or switched apps). The laptop keeps working, so catch
      // up instead of showing "offline": reload the chat and follow the live line.
      state.working = false;
      state.chatAbort = null;
      state.activity = "";
      if (!(await catchUp(slug))) state.screen = "offline";
      render();
      return;
    }
  }
  if (state.chatAbort === abort) state.chatAbort = null;
  state.working = false;
  state.activity = "";
  state.workStart = null;
  if (state.group && state.slug === slug) {
    try {
      const fresh = await fetchHistory(slug);
      if (fresh && !state.working) state.messages = fresh;
    } catch { /* the next catch-up loads it */ }
  }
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
  const started = state.working ? state.workStart : state.remote.startedAt;
  const ms = spanMs(started, Date.now());
  const timer = ms === null ? "" : `<span class="elapsed" data-started="${esc(started)}">${formatElapsed(ms)}</span>`;
  return `<div class="live-status" id="live-status" role="status" aria-live="polite"><span class="shimmer-text">${esc(line)}</span>${timer}</div>`;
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
  const messages = await fetchHistory(slug);
  if (!messages) return;
  if (state.slug !== slug || state.working) return;
  state.messages = messages;
  render();
}

/** Chats started on the laptop: show the same live line the desktop shows, then the reply. */
async function pollActivity() {
  if (state.screen !== "chat" || !state.slug || state.working || state.group) return;
  // In the background, keep checking only while a reply is pending (the browser may slow this down).
  if (typeof document !== "undefined" && document.hidden && !state.remote.busy) return;
  const slug = state.slug;
  try {
    const response = await api(`/api/activity?slug=${encodeURIComponent(slug)}`);
    if (!response.ok) return;
    const body = await response.json();
    if (state.slug !== slug || state.working || state.screen !== "chat") return;
    const next = liveFrom(body);
    const was = state.remote;
    state.remote = next;
    if (was.busy !== next.busy) {
      await reloadMessages(slug);
      if (was.busy && !next.busy) {
        const last = [...state.messages].reverse().find((message) => message.role === "assistant");
        if (last) notifyReply(slug, last.text);
      }
      return;
    }
    if (was.text !== next.text || was.startedAt !== next.startedAt) paintLive();
  } catch {
    /* The next poll tries again. */
  }
}

function liveFrom(body) {
  const busy = body && body.busy === true;
  return { busy, text: busy ? String(body.text || "") : "", startedAt: busy && typeof body.startedAt === "string" ? body.startedAt : null };
}

/** Milliseconds between two real timestamps, or null when one is missing. */
function spanMs(startedAt, finishedAt) {
  if (!startedAt || finishedAt === null || finishedAt === undefined) return null;
  const start = Date.parse(startedAt);
  const end = typeof finishedAt === "number" ? finishedAt : Date.parse(finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, end - start);
}

/** Live counter: m:ss (h:mm:ss past an hour). */
function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const ss = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}` : `${minutes}:${ss}`;
}

/** Finished stamp: 34s, 1m 12s, 1h 5m. */
function formatWorked(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function workedHtml(worked) {
  const ms = worked ? spanMs(worked.startedAt, worked.finishedAt) : null;
  return ms === null ? "" : `<div class="worked-stamp">Worked for ${formatWorked(ms)}</div>`;
}

/** Tick every live counter on screen once a second without re-rendering the chat. */
function tickTimers() {
  for (const node of document.querySelectorAll(".live-status .elapsed[data-started]")) {
    const ms = spanMs(node.dataset.started, Date.now());
    if (ms !== null) node.textContent = formatElapsed(ms);
  }
}

function notifyCard() {
  if (typeof Notification === "undefined") return "";
  const granted = Notification.permission === "granted";
  const denied = Notification.permission === "denied";
  return `<div class="card"><strong>Reply notifications</strong><p>${granted ? "On. When a reply finishes while Elevate OS is in the background, this phone shows a notification." : denied ? "Blocked in this browser's site settings. Replies still appear when you come back." : "Get a notification when a reply finishes while Elevate OS is in the background."}</p>${granted || denied ? "" : `<button class="text-btn primary" id="notify">Turn on</button>`}</div>`;
}

/** Only when the page is hidden and the person allowed notifications; otherwise the chat catches up on return. */
function notifyReply(slug, text) {
  if (typeof document === "undefined" || !document.hidden) return false;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  const raw = state.bots.find((bot) => bot.slug === slug)?.displayName || state.title || "Elevate OS";
  const name = (!raw || raw === "My Bot") ? "Elevate OS" : raw;
  const body = String(text || "").replace(/\s+/g, " ").trim().slice(0, 140);
  const options = { body, tag: `reply-${slug}`, data: { slug } };
  const title = `${name} replied`;
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      void navigator.serviceWorker.ready.then((registration) => registration.showNotification(title, options)).catch(() => { new Notification(title, options); });
    } else {
      new Notification(title, options);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Coming back to the app (or a dropped stream): pull the saved chat and the live line from the
 * laptop. A reply that finished while away appears; a reply still running keeps its true timer.
 */
async function catchUp(slug = state.slug) {
  if (state.screen !== "chat" || !slug) return true;
  if (state.group) {
    try {
      const fresh = await fetchHistory(slug);
      if (fresh && state.slug === slug && !state.working) { state.messages = fresh; render(); }
      return fresh !== null;
    } catch {
      return false;
    }
  }
  try {
    const response = await api(`/api/activity?slug=${encodeURIComponent(slug)}`);
    if (!response.ok) return false;
    const live = liveFrom(await response.json());
    if (state.slug !== slug) return true;
    if (state.working && !live.busy && state.chatAbort) {
      // Our stream went quiet in the background but the laptop already finished.
      state.chatAbort.abort();
      state.chatAbort = null;
      state.working = false;
      state.activity = "";
      state.workStart = null;
    }
    if (!state.working) state.remote = live;
    const messages = await api(`/api/messages?slug=${encodeURIComponent(slug)}`);
    if (messages.ok && state.slug === slug && !state.working) state.messages = (await messages.json()).messages || [];
    render();
    return true;
  } catch {
    return false;
  }
}

function cardHtml(message) {
  const parts = [];
  if (message.page) {
    parts.push(`<div class="page-card"><strong>Page</strong><p>${esc(message.page.title)}</p><button class="text-btn primary" data-page="${esc(message.page.id)}">Open</button></div>`);
  }
  if (message.bot) {
    parts.push(`<div class="page-card"><strong>New bot</strong><p>${esc(message.bot.displayName)}</p><button class="text-btn primary" data-open-bot="${esc(message.bot.slug)}">Open bot</button></div>`);
  }
  const clarify = message.clarify;
  if (clarify && clarify.state === "pending") {
    const questions = (clarify.questions && clarify.questions.length) ? clarify.questions : [{ qid: "q0", question: message.text, choices: [] }];
    const fields = questions.map((item) => {
      const choices = (item.choices || []).map((choice) => `<button class="text-btn" type="button" data-choice="${esc(choice)}">${esc(choice)}</button>`).join("");
      return `<label class="field"><span>${esc(item.question)}</span>${choices ? `<div class="row-actions">${choices}</div>` : ""}<input data-qid="${esc(item.qid)}" aria-label="Answer: ${esc(item.question)}"></label>`;
    }).join("");
    parts.push(`<form class="question-card" data-clarify="${esc(message.id)}">${fields}<button class="text-btn primary" type="submit">Send answer</button></form>`);
  } else if (message.question && message.question.options && message.question.options.length) {
    const buttons = message.question.options.map((option) => `<button class="text-btn${message.question.picked === option ? " primary" : ""}" type="button" data-id="${esc(message.id)}" data-option="${esc(option)}" ${message.question.picked ? "disabled" : ""}>${esc(option)}</button>`).join("");
    parts.push(`<div class="question-card"><p>${esc(message.question.prompt)}</p><div class="row-actions">${buttons}</div></div>`);
  }
  const draft = message.draft;
  if (draft && draft.state === "pending") {
    const from = draft.channel === "resend" || draft.from ? `<label class="field"><span>From</span><input name="from" value="${esc(draft.from || "")}"></label>` : "";
    parts.push(`<form class="draft-card" data-draft-send="${esc(message.id)}"><strong>Draft</strong>${from}<label class="field"><span>To</span><input name="recipients" value="${esc(draft.recipients || "")}"></label><label class="field"><span>Subject</span><input name="subject" value="${esc(draft.subject || "")}"></label><label class="field"><span>Message</span><textarea name="body" rows="4">${esc(draft.body || "")}</textarea></label><div class="row-actions"><button class="text-btn primary" type="submit">Send</button><button class="text-btn" type="button" data-draft-discard="${esc(message.id)}">Discard</button></div></form>`);
  } else if (draft) {
    parts.push(`<p class="meta">${draft.state === "sent" ? "Sent" : "Discarded"}</p>`);
  }
  return parts.join("");
}

async function pickOption(id, option) {
  await api("/api/question", { method: "POST", body: JSON.stringify({ slug: state.slug, id, option }) });
  state.messages = state.messages.map((message) => message.id === id && message.question ? { ...message, question: { ...message.question, picked: option } } : message);
  render();
  state.draft = option;
  void sendChat();
}

async function sendClarify(id, answers) {
  await api("/api/clarify", { method: "POST", body: JSON.stringify({ id, answers }) });
  const answer = Object.values(answers).join("\n");
  state.messages = state.messages.map((message) => message.id === id && message.clarify ? { ...message, clarify: { ...message.clarify, state: "answered", answer } } : message);
  render();
}

async function sendDraft(id, fields) {
  state.error = "";
  try {
    const response = await api("/api/outgoing", { method: "POST", body: JSON.stringify({ slug: state.slug, id, action: "send", ...fields }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.ok === false) {
      state.error = body?.error || body?.message || "The draft was not sent.";
      render();
    }
  } catch (error) {
    state.error = error instanceof Error ? error.message : "The draft was not sent.";
    render();
  }
  await catchUp();
}

async function discardDraft(id) {
  await api("/api/outgoing", { method: "POST", body: JSON.stringify({ slug: state.slug, id, action: "discard" }) });
  await catchUp();
}

async function openPage(id) {
  const response = await api(`/api/page?id=${encodeURIComponent(id)}`);
  if (!response.ok) return;
  const body = await response.json();
  state.openPage = body.page;
  state.screen = "page";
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
  window.__mybot = { boot, face, botColor, haloHtml, chatHaloState, setColors, pairWithCode, openBot, pickModel, loadMeter, md, render, sendChat, pollActivity, liveStatusText, catchUp, notifyReply, formatElapsed, formatWorked, tickTimers, getState: () => state };
} else {
  if ("serviceWorker" in navigator) void navigator.serviceWorker.register("sw.js");
  void boot();
  setInterval(() => { void pollActivity(); }, 2000);
  setInterval(tickTimers, 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void catchUp(); });
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      const slug = event.data && event.data.type === "open-chat" ? String(event.data.slug || "") : "";
      if (slug && state.bots.some((bot) => bot.slug === slug)) void openBot(slug);
    });
  }
}
