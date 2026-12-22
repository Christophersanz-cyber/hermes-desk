// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

type MobileHooks = {
  boot: () => Promise<void>;
  face: (bot: { avatar?: string; displayName?: string; icon?: string }) => string;
  pairWithCode: (code: string) => Promise<void>;
  openBot: (slug: string) => Promise<void>;
  pickModel: (mode: string, provider?: string, model?: string) => Promise<void>;
  getState: () => { modelChoice?: { mode: string; provider: string; model: string }; streaming?: string; screen?: string; colors?: string };
  md: (text: string) => string;
  render: () => void;
};

declare global {
  interface Window {
    __MYBOT_TEST__?: boolean;
    __mybot?: MobileHooks;
  }
}

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  delete window.__mybot;
  delete window.__MYBOT_TEST__;
  delete document.documentElement.dataset.colors;
});

async function loadApp(href: string, keepStorage = false) {
  window.__MYBOT_TEST__ = true;
  if (!keepStorage) localStorage.clear();
  const current = new URL(window.location.href);
  current.search = href.includes("?") ? href.slice(href.indexOf("?")) : "";
  window.history.replaceState(null, "", `${current.pathname}${current.search}`);
  document.body.dataset.version = "0.9.6";
  document.body.innerHTML = `<div id="app"></div>`;
  window.eval(readFileSync("mobile/app.js", "utf8"));
  if (!window.__mybot) throw new Error("The phone page did not load.");
}

describe("phone pairing page", () => {
  it("asks for the 8-character code when the page has no pair query", async () => {
    const calls: { url: string; body: string }[] = [];
    window.fetch = async (input, init) => {
      const url = String(input);
      const body = String(init?.body ?? "");
      calls.push({ url, body });
      if (url.includes("/api/pair")) {
        return new Response(JSON.stringify({ token: "device-token" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/api/bots")) {
        return new Response(JSON.stringify({
          bots: [
            { slug: "mail", displayName: "Mail", avatar: "#116dd2", pinned: false, preview: "" },
            { slug: "front-desk", displayName: "Front desk", avatar: "data:image/png;base64,aaaa", pinned: false, preview: "" },
          ],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ tools: [] }), { status: 200, headers: { "content-type": "application/json" } });
    };
    await loadApp("http://127.0.0.1:18791/");
    expect(new URL(window.location.href).searchParams.get("pair")).toBeNull();
    await window.__mybot?.boot();
    const input = document.querySelector("#pair-code");
    expect(input).toBeTruthy();
    expect(input?.getAttribute("maxlength")).toBe("9");
    expect(input?.getAttribute("aria-label")).toBe("Pairing code");
    (input as HTMLInputElement).value = "K7P3-QD2M";
    const form = document.querySelector("#pair-form") as HTMLFormElement;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    for (let i = 0; i < 20 && !document.body.textContent?.includes("Front desk"); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(calls.some((call) => call.url.includes("/api/pair") && call.body.includes("K7P3-QD2M"))).toBe(true);
    expect(document.body.textContent).toContain("Front desk");
    expect(document.body.textContent).not.toContain("#116dd2");
    const color = document.querySelector(".avatar") as HTMLElement;
    expect(color.getAttribute("style")).toContain("background:#116dd2");
    expect(color.textContent).toBe("M");
    const photo = document.querySelector(".avatar.photo img") as HTMLImageElement;
    expect(photo.getAttribute("src")).toBe("data:image/png;base64,aaaa");
    const letter = window.__mybot?.face({ avatar: "#116dd2", displayName: "Mail" }) ?? "";
    expect(letter).toContain("background:#116dd2");
    expect(letter).not.toContain(">#116dd2<");
  });

  it("shows the current brain in an open chat and can change it", async () => {
    let choice = { mode: "auto", provider: "claude", model: "claude-opus-4-6" };
    window.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/pair")) {
        return new Response(JSON.stringify({ token: "device-token" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/api/bots")) {
        return new Response(JSON.stringify({ bots: [{ slug: "front-desk", displayName: "Front desk", avatar: "F", pinned: false, preview: "" }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/api/messages")) {
        return new Response(JSON.stringify({ messages: [] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/api/models") && init?.method === "PUT") {
        const body = JSON.parse(String(init.body ?? "{}")) as { mode?: string; provider?: string; model?: string };
        choice = { mode: body.mode === "manual" ? "manual" : "auto", provider: body.provider || "nous", model: body.model || "nous" };
        return new Response(JSON.stringify({
          slug: "front-desk",
          choice,
          label: choice.mode === "auto" ? "Auto" : "Nous",
          groups: [{ id: "nous", label: "Nous", connected: true, models: [{ id: "nous", label: "Nous" }] }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/api/models")) {
        return new Response(JSON.stringify({
          slug: "front-desk",
          choice,
          label: choice.mode === "auto" ? "Auto" : "Nous",
          groups: [
            { id: "nous", label: "Nous", connected: true, models: [{ id: "nous", label: "Nous" }] },
            { id: "grok", label: "Grok Build", connected: false, models: [{ id: "grok", label: "Grok Build" }] },
          ],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ tools: [] }), { status: 200, headers: { "content-type": "application/json" } });
    };
    await loadApp("http://127.0.0.1:18791/?pair=K7P3QD2M");
    await window.__mybot?.boot();
    await window.__mybot?.openBot("front-desk");
    expect(document.body.textContent).toContain("Auto");
    expect(document.querySelector("#model")).toBeTruthy();
    await window.__mybot?.pickModel("manual", "nous", "nous");
    expect(document.body.textContent).toContain("Nous");
    expect(window.__mybot?.getState?.().modelChoice).toEqual({ mode: "manual", provider: "nous", model: "nous" });
  });

  it("opens every chat on the newest message, even after scrolling up in another bot", async () => {
    // happy-dom has no layout, so give every element a tall scroll area.
    const heights = Object.getOwnPropertyDescriptors(HTMLElement.prototype);
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 5000 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 });
    try {
      const history = (slug: string) => Array.from({ length: 40 }, (_, i) => ({ id: `${slug}${i}`, role: i % 2 ? "assistant" : "user", text: `${slug} message ${i}` }));
      window.fetch = async (input) => {
        const url = String(input);
        if (url.includes("/api/bots")) {
          return new Response(JSON.stringify({ bots: [{ slug: "my-bot", displayName: "Elevate OS" }, { slug: "mail", displayName: "Mail", unread: 2 }] }), { status: 200 });
        }
        if (url.includes("/api/messages")) {
          const slug = new URL(url).searchParams.get("slug") || "";
          return new Response(JSON.stringify({ messages: history(slug) }), { status: 200 });
        }
        if (url.includes("/api/models")) return new Response(JSON.stringify({ label: "Auto", groups: [] }), { status: 200 });
        return new Response(JSON.stringify({ tools: [] }), { status: 200 });
      };
      await loadApp("http://127.0.0.1:18791/");
      await window.__mybot?.openBot("my-bot");
      const first = document.querySelector("#messages") as HTMLElement;
      expect(first.scrollTop).toBe(5000);
      // Read older messages, then a streaming re-render must not yank the view down.
      first.scrollTop = 120;
      window.__mybot?.render();
      expect((document.querySelector("#messages") as HTMLElement).scrollTop).toBe(120);
      // Switch to Mail: lands on its newest message.
      await window.__mybot?.openBot("mail");
      const mail = document.querySelector("#messages") as HTMLElement;
      expect(document.body.textContent).toContain("mail message 39");
      expect(mail.scrollTop).toBe(5000);
    } finally {
      Object.defineProperty(HTMLElement.prototype, "scrollHeight", heights.scrollHeight ?? { configurable: true, get: () => 0 });
      Object.defineProperty(HTMLElement.prototype, "clientHeight", heights.clientHeight ?? { configurable: true, get: () => 0 });
    }
  });

  it("shows a down arrow after scrolling up and hides it again at the bottom", async () => {
    const heights = Object.getOwnPropertyDescriptors(HTMLElement.prototype);
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 5000 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 });
    try {
      const history = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "assistant" : "user", text: `note ${i}` }));
      window.fetch = async (input) => {
        const url = String(input);
        if (url.includes("/api/bots")) return new Response(JSON.stringify({ bots: [{ slug: "my-bot", displayName: "Elevate OS" }] }), { status: 200 });
        if (url.includes("/api/messages")) return new Response(JSON.stringify({ messages: history }), { status: 200 });
        if (url.includes("/api/models")) return new Response(JSON.stringify({ label: "Auto", groups: [] }), { status: 200 });
        return new Response(JSON.stringify({ tools: [] }), { status: 200 });
      };
      await loadApp("http://127.0.0.1:18791/");
      await window.__mybot?.openBot("my-bot");
      const scroller = document.querySelector("#messages") as HTMLElement;
      const jump = document.querySelector("#jump") as HTMLButtonElement;
      expect(jump.hidden).toBe(true);
      scroller.scrollTop = 40;
      scroller.dispatchEvent(new Event("scroll"));
      expect(jump.hidden).toBe(false);
      const state = window.__mybot?.getState() as { messages: { id: string; role: string; text: string }[]; pendingNew?: number };
      state.messages = [...state.messages, { id: "new", role: "assistant", text: "A new reply" }];
      window.__mybot?.render();
      const again = document.querySelector("#jump") as HTMLButtonElement;
      expect(again.hidden).toBe(false);
      expect(again.querySelector(".jump-badge")?.textContent).toBe("1");
      expect((document.querySelector("#messages") as HTMLElement).scrollTop).toBe(40);
      const settled = document.querySelector("#messages") as HTMLElement;
      let scrolled: ScrollToOptions | undefined;
      settled.scrollTo = ((options?: ScrollToOptions) => {
        scrolled = options;
        settled.scrollTop = options?.top ?? settled.scrollTop;
        settled.dispatchEvent(new Event("scroll"));
      }) as HTMLElement["scrollTo"];
      again.click();
      expect(scrolled).toMatchObject({ top: 5000, behavior: "smooth" });
      expect(settled.scrollTop).toBe(5000);
      expect(again.hidden).toBe(true);
    } finally {
      Object.defineProperty(HTMLElement.prototype, "scrollHeight", heights.scrollHeight ?? { configurable: true, get: () => 0 });
      Object.defineProperty(HTMLElement.prototype, "clientHeight", heights.clientHeight ?? { configurable: true, get: () => 0 });
    }
  });

  it("gives the chat its own scroller so scrolling to the bottom works", () => {
    const css = readFileSync("mobile/app.css", "utf8");
    expect(css).toMatch(/#app \{[^}]*height: 100dvh/);
    expect(css).toMatch(/#app \{[^}]*overflow: hidden/);
    expect(css).toMatch(/\.messages \{[^}]*overflow-y: auto/);
  });

  it("renders assistant Markdown without letting a reply inject HTML", async () => {
    window.fetch = async () => new Response("{}", { status: 200 });
    await loadApp("http://127.0.0.1:18791/");
    const html = window.__mybot?.md("**Bold** and `code`\n\n- one\n- two\n\n<img src=x onerror=alert(1)> [x](javascript:alert(1))") ?? "";
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain('href="javascript');
    expect(window.__mybot?.md("snake_case_name")).toBe("<p>snake_case_name</p>");
  });

  it("uses Cortana by default and remembers Match desktop and Elevate OS from Settings", async () => {
    window.fetch = async () => new Response("{}", { status: 200 });
    await loadApp("http://127.0.0.1:18791/");
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(window.__mybot?.getState().colors).toBe("cortana");
    expect(localStorage.getItem("mybot-colors-migrated014")).toBe("1");
    const state = window.__mybot?.getState();
    if (state) state.screen = "settings";
    window.__mybot?.render();
    const cortana = document.querySelector('[aria-label="Theme colors Cortana (default)"]');
    const desk = document.querySelector('[aria-label="Theme colors Match desktop"]') as HTMLButtonElement;
    expect(cortana?.getAttribute("aria-checked")).toBe("true");
    expect(desk.getAttribute("aria-checked")).toBe("false");
    desk.click();
    expect(document.documentElement.dataset.colors).toBe("desktop");
    expect(localStorage.getItem("mybot-colors")).toBe("desktop");
    expect(document.querySelector('[aria-label="Theme colors Match desktop"]')?.getAttribute("aria-checked")).toBe("true");

    // A fresh page load keeps the choice.
    delete document.documentElement.dataset.colors;
    await loadApp("http://127.0.0.1:18791/", true);
    expect(document.documentElement.dataset.colors).toBe("desktop");
    expect(window.__mybot?.getState().colors).toBe("desktop");

    // An explicit Elevate OS is stored and kept after reloads (it is never migrated back to Cortana).
    const again = window.__mybot?.getState();
    if (again) again.screen = "settings";
    window.__mybot?.render();
    (document.querySelector('[aria-label="Theme colors Elevate OS"]') as HTMLButtonElement).click();
    expect(document.documentElement.dataset.colors).toBeUndefined();
    expect(localStorage.getItem("mybot-colors")).toBe("mybot");
    await loadApp("http://127.0.0.1:18791/", true);
    expect(window.__mybot?.getState().colors).toBe("mybot");
    await loadApp("http://127.0.0.1:18791/", true);
    expect(window.__mybot?.getState().colors).toBe("mybot");
  });

  it("moves an older phone that never picked colours to Cortana once", async () => {
    window.fetch = async () => new Response("{}", { status: 200 });
    // 0.13 stored nothing for the default.
    localStorage.clear();
    await loadApp("http://127.0.0.1:18791/", true);
    expect(window.__mybot?.getState().colors).toBe("cortana");
    expect(localStorage.getItem("mybot-colors")).toBe("cortana");
    // 0.13 with Match desktop picked keeps it.
    localStorage.clear();
    localStorage.setItem("mybot-colors", "desktop");
    await loadApp("http://127.0.0.1:18791/", true);
    expect(window.__mybot?.getState().colors).toBe("desktop");
  });

  it("keeps the periwinkle palette as the default and the desk palette as an option", () => {
    const css = readFileSync("mobile/app.css", "utf8");
    expect(css).toMatch(/:root \{[^}]*--accent: #7c9cff/);
    expect(css).toMatch(/:root\[data-colors="desktop"\] \{[^}]*--accent: #116dd2[^}]*--bg: #121212|:root\[data-colors="desktop"\] \{[^}]*--bg: #121212[^}]*--accent: #116dd2/);
    expect(css).toMatch(/:root\[data-colors="desktop"\] \{[^}]*--bg: #f7f7f7/);
  });
});

describe("phone live status line", () => {
  type LiveHooks = MobileHooks & {
    sendChat: () => Promise<void>;
    pollActivity: () => Promise<void>;
    liveStatusText: (text: string) => string;
    getState: () => { draft: string; working: boolean; activity: string; remote: { busy: boolean; text: string }; messages: { role: string; text: string }[] };
  };
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  it("shows each real step from the laptop while sending, with Thinking… before the first", async () => {
    localStorage.setItem("mybot-device", "device-token");
    let release: (() => void) | null = null;
    const seen: string[] = [];
    window.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages: [] });
      if (url.includes("/api/chat")) {
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            await new Promise<void>((resolve) => { release = resolve; });
            controller.enqueue(encoder.encode(`event: activity\ndata: ${JSON.stringify({ type: "activity", text: "Searching mail for “invoice”…" })}\n\n`));
            await new Promise<void>((resolve) => { release = resolve; });
            controller.enqueue(encoder.encode(`event: done\ndata: ${JSON.stringify({ type: "done", text: "Found it." })}\n\n`));
            controller.close();
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return json({});
    };
    await loadApp("/", true);
    const app = window.__mybot as LiveHooks;
    await app.openBot("front-desk");
    app.getState().draft = "Find the invoice";
    const sending = app.sendChat();
    await new Promise((resolve) => setTimeout(resolve, 10));
    seen.push(document.querySelector("#live-status .shimmer-text")?.textContent ?? "");
    (release as (() => void) | null)?.();
    await new Promise((resolve) => setTimeout(resolve, 10));
    seen.push(document.querySelector("#live-status .shimmer-text")?.textContent ?? "");
    (release as (() => void) | null)?.();
    await sending;
    expect(seen).toEqual(["Thinking…", "Searching mail for “invoice”…"]);
    expect(document.querySelector("#live-status")).toBeNull();
    expect(app.getState().activity).toBe("");
  });

  it("shows the live line for a chat started on the laptop and reloads when it finishes", async () => {
    localStorage.setItem("mybot-device", "device-token");
    let live = { busy: false, text: "" };
    let messages: { id: string; role: string; text: string }[] = [{ id: "1", role: "user", text: "hi" }];
    window.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages });
      if (url.includes("/api/activity")) return json(live);
      return json({});
    };
    await loadApp("/", true);
    const app = window.__mybot as LiveHooks;
    await app.openBot("front-desk");
    expect(document.querySelector("#live-status")).toBeNull();
    live = { busy: true, text: "" };
    await app.pollActivity();
    expect(document.querySelector("#live-status .shimmer-text")?.textContent).toBe("Thinking…");
    const draft = document.querySelector<HTMLTextAreaElement>("#draft");
    live = { busy: true, text: "Running: npm test…" };
    await app.pollActivity();
    expect(document.querySelector("#live-status .shimmer-text")?.textContent).toBe("Running: npm test…");
    // Only the line was repainted; the composer is the same element, so typing is not interrupted.
    expect(document.querySelector("#draft")).toBe(draft);
    live = { busy: false, text: "" };
    messages = [...messages, { id: "2", role: "assistant", text: "All green." }];
    await app.pollActivity();
    expect(document.querySelector("#live-status")).toBeNull();
    expect(app.getState().messages.at(-1)?.text).toBe("All green.");
    expect(app.liveStatusText("  ")).toBe("Thinking…");
  });

  it("styles the shimmer from theme tokens and respects reduced motion", () => {
    const css = readFileSync("mobile/app.css", "utf8");
    expect(css).toMatch(/\.shimmer-text \{[^}]*background-clip: text/);
    expect(css).toMatch(/\.shimmer-text \{[^}]*var\(--soft\)[^}]*var\(--text\)/);
    expect(css).toMatch(/animation: shimmer-sweep 1\.8s linear infinite/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*\.shimmer-text \{ animation: none/);
  });
});

describe("phone thinking timer and background catch-up", () => {
  type TimerHooks = MobileHooks & {
    sendChat: () => Promise<void>;
    pollActivity: () => Promise<void>;
    catchUp: (slug?: string) => Promise<boolean>;
    notifyReply: (slug: string, text: string) => boolean;
    formatElapsed: (ms: number) => string;
    formatWorked: (ms: number) => string;
    tickTimers: () => void;
    getState: () => { draft: string; working: boolean; workStart: string | null; remote: { busy: boolean; startedAt: string | null }; messages: { role: string; text: string; worked?: unknown }[]; chatAbort: AbortController | null };
  };
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const setHidden = (hidden: boolean) => Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  afterEach(() => {
    setHidden(false);
    delete (window as { Notification?: unknown }).Notification;
  });

  it("formats the counter and the worked stamp", async () => {
    await loadApp("/");
    const app = window.__mybot as TimerHooks;
    expect(app.formatElapsed(7_900)).toBe("0:07");
    expect(app.formatElapsed(72_000)).toBe("1:12");
    expect(app.formatElapsed(3_723_000)).toBe("1:02:03");
    expect(app.formatWorked(34_000)).toBe("34s");
    expect(app.formatWorked(72_000)).toBe("1m 12s");
  });

  it("counts from the laptop's start time for a chat started on the laptop, and ticks", async () => {
    localStorage.setItem("mybot-device", "device-token");
    const startedAt = new Date(Date.now() - 34_000).toISOString();
    window.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages: [{ id: "1", role: "user", text: "hi" }] });
      if (url.includes("/api/activity")) return json({ busy: true, text: "Running: npm test…", startedAt });
      return json({});
    };
    await loadApp("/", true);
    const app = window.__mybot as TimerHooks;
    await app.openBot("front-desk");
    await app.pollActivity();
    const timer = document.querySelector<HTMLElement>("#live-status .elapsed");
    expect(timer?.dataset.started).toBe(startedAt);
    expect(timer?.textContent).toMatch(/^0:3[45]$/);
    timer!.dataset.started = new Date(Date.now() - 72_000).toISOString();
    app.tickTimers();
    expect(timer?.textContent).toMatch(/^1:1[23]$/);
  });

  it("shows no timer until a real start time is known", async () => {
    localStorage.setItem("mybot-device", "device-token");
    window.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages: [] });
      if (url.includes("/api/activity")) return json({ busy: true, text: "" });
      return json({});
    };
    await loadApp("/", true);
    const app = window.__mybot as TimerHooks;
    await app.openBot("front-desk");
    await app.pollActivity();
    expect(document.querySelector("#live-status .shimmer-text")?.textContent).toBe("Thinking…");
    expect(document.querySelector("#live-status .elapsed")).toBeNull();
  });

  it("uses the start event while sending and keeps the Worked for stamp on the reply after a reload", async () => {
    localStorage.setItem("mybot-device", "device-token");
    const worked = { startedAt: "2026-11-29T17:00:00.000Z", finishedAt: "2026-11-29T17:01:12.000Z" };
    let release: (() => void) | null = null;
    let stored: unknown[] = [];
    window.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages: stored });
      if (url.includes("/api/chat")) {
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(encoder.encode(`event: start\ndata: ${JSON.stringify({ type: "start", startedAt: worked.startedAt })}\n\n`));
            await new Promise<void>((resolve) => { release = resolve; });
            controller.enqueue(encoder.encode(`event: done\ndata: ${JSON.stringify({ type: "done", text: "Found it.", worked })}\n\n`));
            controller.close();
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return json({});
    };
    await loadApp("/", true);
    const app = window.__mybot as TimerHooks;
    await app.openBot("front-desk");
    app.getState().draft = "Find the invoice";
    const sending = app.sendChat();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(app.getState().workStart).toBe(worked.startedAt);
    expect(document.querySelector<HTMLElement>("#live-status .elapsed")?.dataset.started).toBe(worked.startedAt);
    (release as (() => void) | null)?.();
    await sending;
    expect(document.querySelector("#live-status")).toBeNull();
    expect(document.querySelector(".worked-stamp")?.textContent).toBe("Worked for 1m 12s");
    // Reload: the stamp comes from what the laptop saved.
    stored = [{ id: "u", role: "user", text: "Find the invoice" }, { id: "a", role: "assistant", text: "Found it.", worked }];
    await loadApp("/", true);
    await (window.__mybot as TimerHooks).openBot("front-desk");
    expect(document.querySelector(".worked-stamp")?.textContent).toBe("Worked for 1m 12s");
    expect(document.querySelectorAll(".worked-stamp")).toHaveLength(1);
  });

  it("on resume, stops waiting on a dead stream and pulls the reply the laptop finished", async () => {
    localStorage.setItem("mybot-device", "device-token");
    let stored: unknown[] = [];
    let aborted = false;
    window.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages: stored });
      if (url.includes("/api/activity")) return json({ busy: false, text: "" });
      if (url.includes("/api/chat")) {
        // A stream that went silent while the phone was in another app.
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => { aborted = true; controller.error(new DOMException("aborted", "AbortError")); });
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return json({});
    };
    await loadApp("/", true);
    const app = window.__mybot as TimerHooks;
    await app.openBot("front-desk");
    app.getState().draft = "Summarize my mail";
    const sending = app.sendChat();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(app.getState().working).toBe(true);
    stored = [{ id: "u", role: "user", text: "Summarize my mail" }, { id: "a", role: "assistant", text: "Three new emails." }];
    expect(await app.catchUp()).toBe(true);
    await sending;
    expect(aborted).toBe(true);
    expect(app.getState().working).toBe(false);
    expect(app.getState().messages.at(-1)?.text).toBe("Three new emails.");
    expect(document.querySelector("#live-status")).toBeNull();
  });

  it("on resume while the laptop is still working, keeps the live line and the true timer", async () => {
    localStorage.setItem("mybot-device", "device-token");
    const startedAt = new Date(Date.now() - 90_000).toISOString();
    window.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages: [{ id: "u", role: "user", text: "hi" }] });
      if (url.includes("/api/activity")) return json({ busy: true, text: "Reading notes.md…", startedAt });
      return json({});
    };
    await loadApp("/", true);
    const app = window.__mybot as TimerHooks;
    await app.openBot("front-desk");
    expect(await app.catchUp()).toBe(true);
    expect(app.getState().remote).toMatchObject({ busy: true, startedAt });
    expect(document.querySelector("#live-status .elapsed")?.textContent).toMatch(/^1:3[01]$/);
  });

  it("notifies only when hidden and notifications are allowed, and the tap opens that chat", async () => {
    localStorage.setItem("mybot-device", "device-token");
    window.fetch = async () => json({ messages: [] });
    const shown: { title: string; options: { body: string; data: { slug: string } } }[] = [];
    class FakeNotification {
      static permission = "default";
      static requestPermission = async () => "granted";
      constructor(title: string, options: { body: string; data: { slug: string } }) { shown.push({ title, options }); }
    }
    (window as { Notification?: unknown }).Notification = FakeNotification;
    await loadApp("/", true);
    const app = window.__mybot as TimerHooks;
    app.getState().bots = [{ slug: "front-desk", displayName: "Front Desk" }] as never;
    setHidden(false);
    FakeNotification.permission = "granted";
    expect(app.notifyReply("front-desk", "Done.")).toBe(false);
    setHidden(true);
    FakeNotification.permission = "default";
    expect(app.notifyReply("front-desk", "Done.")).toBe(false);
    FakeNotification.permission = "granted";
    expect(app.notifyReply("front-desk", "Three   new\nemails.")).toBe(true);
    expect(shown).toEqual([{ title: "Front Desk replied", options: { body: "Three new emails.", tag: "reply-front-desk", data: { slug: "front-desk" } } }]);
    const sw = readFileSync("mobile/sw.js", "utf8");
    expect(sw).toContain("notificationclick");
    expect(sw).toMatch(/#chat=/);
  });

  it("notifies when a laptop chat finishes while the phone page is hidden", async () => {
    localStorage.setItem("mybot-device", "device-token");
    let live: Record<string, unknown> = { busy: true, text: "", startedAt: new Date().toISOString() };
    let messages: unknown[] = [{ id: "u", role: "user", text: "hi" }];
    window.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/messages")) return json({ messages });
      if (url.includes("/api/activity")) return json(live);
      return json({});
    };
    const shown: string[] = [];
    class FakeNotification {
      static permission = "granted";
      constructor(title: string) { shown.push(title); }
    }
    (window as { Notification?: unknown }).Notification = FakeNotification;
    await loadApp("/", true);
    const app = window.__mybot as TimerHooks;
    await app.openBot("front-desk");
    await app.pollActivity();
    setHidden(true);
    live = { busy: false, text: "" };
    messages = [...messages, { id: "a", role: "assistant", text: "All green." }];
    await app.pollActivity();
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatch(/ replied$/);
    // Hidden and idle: no more polling.
    let calls = 0;
    window.fetch = async () => { calls += 1; return json({}); };
    await app.pollActivity();
    expect(calls).toBe(0);
  });
});
