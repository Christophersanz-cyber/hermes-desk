// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { defaultBotColor } from "../src/shared/bot-color";

type Hooks = {
  boot: () => Promise<void>;
  openBot: (slug: string) => Promise<void>;
  render: () => void;
  botColor: (bot: { slug?: string; color?: string }) => string;
  getState: () => { screen: string; working: boolean; streaming: string; colors: string };
};

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  delete (window as unknown as { __mybot?: Hooks }).__mybot;
  delete (window as unknown as { __MYBOT_TEST__?: boolean }).__MYBOT_TEST__;
  delete document.documentElement.dataset.colors;
});

function load(keepStorage = false): Hooks {
  (window as unknown as { __MYBOT_TEST__?: boolean }).__MYBOT_TEST__ = true;
  if (!keepStorage) localStorage.clear();
  localStorage.setItem("mybot-device", "device-token");
  document.body.dataset.version = "1.0.0";
  document.body.innerHTML = `<div id="app"></div>`;
  window.eval(readFileSync("mobile/app.js", "utf8"));
  return (window as unknown as { __mybot: Hooks }).__mybot;
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function serve(bots: unknown[], messages: Record<string, unknown[]> = {}) {
  window.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/api/bots")) return json({ bots });
    if (url.includes("/api/messages")) {
      const slug = new URL(url).searchParams.get("slug") ?? "";
      return json({ messages: messages[slug] ?? [] });
    }
    if (url.includes("/api/models")) return json({ slug: "", choice: { mode: "auto", provider: "claude", model: "" }, label: "Auto", groups: [] });
    return json({ tools: [] });
  };
}

const hc = (node: Element | null | undefined) => (node as HTMLElement | null)?.style.getPropertyValue("--hc");

describe("phone web app: bot colours and bubbles", () => {
  it("rings each bot in the laptop's colour and falls back to the default for an older laptop", async () => {
    serve([
      { slug: "mail", displayName: "Mail", avatar: "M", pinned: true, preview: "", color: "#2DD4BF" },
      // An older laptop: no color field at all.
      { slug: "scout", displayName: "Scout", avatar: "S", pinned: false, preview: "" },
      { slug: "my-bot", displayName: "Elevate OS", avatar: "", pinned: false, preview: "", color: "not-a-colour" },
    ]);
    const app = load();
    await app.boot();
    const row = (slug: string) => document.querySelector(`.bot[data-slug="${slug}"] .bot-face .halo`);
    expect(hc(row("mail"))).toBe("#2DD4BF");
    expect(hc(row("scout"))).toBe(defaultBotColor("scout"));
    expect(hc(document.querySelector(".brand .halo"))).toBe("#3DA5FF");
    expect(hc(document.querySelector(".pin .halo"))).toBe("#2DD4BF");
    expect(row("mail")?.querySelector(".halo-core .avatar")?.textContent).toBe("M");
    expect(app.botColor({ slug: "scout" })).toBe(defaultBotColor("scout"));
  });

  it("draws the Elevate OS pin as the Halo mark when the laptop still sends the old M avatar", async () => {
    serve([
      { slug: "my-bot", displayName: "Elevate OS", avatar: "M", pinned: true, preview: "", color: "#3DA5FF" },
      { slug: "mail", displayName: "Mail", avatar: "M", pinned: true, preview: "", color: "#2DD4BF" },
    ]);
    const app = load();
    await app.boot();
    const pin = (slug: string) => document.querySelector(`.pin[data-slug="${slug}"] .halo`);
    expect(pin("my-bot")?.querySelector(".halo-core .avatar")).toBeNull();
    expect(pin("my-bot")?.textContent).not.toContain("M");
    expect(pin("mail")?.querySelector(".halo-core .avatar")?.textContent).toBe("M");
  });

  it("tints each bot's replies, keeps your bubbles neutral, and moves the header halo with the reply", async () => {
    const chat = (who: string) => [
      { id: "u", role: "user", text: "Anything new?", createdAt: "2026-12-01T00:00:00.000Z", attachments: [] },
      { id: "a", role: "assistant", text: `News from ${who}.`, createdAt: "2026-12-01T00:00:01.000Z", attachments: [] },
    ];
    serve([
      { slug: "mail", displayName: "Mail", avatar: "M", pinned: false, preview: "", color: "#2DD4BF" },
      { slug: "scout", displayName: "Scout", avatar: "S", pinned: false, preview: "" },
    ], { mail: chat("Mail"), scout: chat("Scout") });
    const app = load();
    await app.boot();
    await app.openBot("mail");
    const list = () => document.querySelector<HTMLElement>("#messages")!;
    expect(list().style.getPropertyValue("--bot")).toBe("#2DD4BF");
    expect(document.querySelector(".reply.bot-bubble")?.textContent).toContain("News from Mail.");
    expect(document.querySelector(".bubble.user")?.textContent).toBe("Anything new?");
    const halo = () => document.querySelector<HTMLElement>(".title-row .halo")!;
    expect(hc(halo())).toBe("#2DD4BF");
    expect(halo().dataset.state).toBe("idle");
    app.getState().working = true;
    app.render();
    expect(halo().dataset.state).toBe("thinking");
    app.getState().streaming = "Hel";
    app.render();
    expect(halo().dataset.state).toBe("speaking");
    expect(document.querySelectorAll(".reply.bot-bubble").length).toBe(2);
    app.getState().streaming = "";
    app.getState().working = false;
    app.render();
    expect(halo().dataset.state).toBe("idle");

    await app.openBot("scout");
    expect(list().style.getPropertyValue("--bot")).toBe(defaultBotColor("scout"));
    expect(list().style.getPropertyValue("--bot")).not.toBe("#2DD4BF");
  });

  it("uses the same bubble mix as the laptop", () => {
    const css = readFileSync("mobile/app.css", "utf8");
    expect(css).toContain("background: color-mix(in srgb, var(--bot, var(--accent)) 16%, var(--bg));");
    expect(css).toContain("border: 1px solid color-mix(in srgb, var(--bot, var(--accent)) 70%, var(--text));");
    expect(css).toContain("background: color-mix(in srgb, var(--text) 10%, var(--bg));");
    expect(css).toContain("border: 1px solid color-mix(in srgb, var(--text) 42%, var(--bg));");
    expect(css).toMatch(/:root\[data-colors="cortana"\] \{[^}]*--bg: #0a1730[^}]*--accent: #3da5ff/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.halo, \.halo \* \{ animation: none !important; \}/);
  });
});

describe("phone web app: layout like the laptop rail (0.14)", () => {
  it("shows Elevate OS with its live status, then Bots and Tools, in the list and the drawer", async () => {
    serve([
      { slug: "my-bot", displayName: "Elevate OS", avatar: "", pinned: false, preview: "" },
      { slug: "hermes", displayName: "Hermes", title: "Chief of staff", avatar: "H", pinned: false, preview: "Done." },
      { slug: "mail", displayName: "Mail", title: "Inbox helper", avatar: "M", pinned: false, preview: "" },
    ], { hermes: [] });
    window.fetch = ((inner) => async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/api/tools")) return json({ tools: [{ id: "cursor", name: "Cursor", url: "https://cursor.com/agents", icon: "⌘", iconData: null }] });
      return inner(input, init);
    })(window.fetch);
    const app = load();
    await app.boot();
    const status = () => document.querySelector<HTMLElement>(".brand-status");
    expect(document.querySelector(".brand strong")?.textContent).toBe("Elevate OS");
    expect(status()?.textContent).toBe("Idle");
    // Order: Elevate OS, Bots, Tools. Elevate OS is not repeated in the Bots list.
    const order = [...document.querySelectorAll(".brand, h2.label, .bot")].map((node) => node.classList.contains("brand") ? "brand" : node.tagName === "H2" ? node.textContent : (node as HTMLElement).dataset.slug || "tool");
    expect(order.indexOf("brand")).toBe(0);
    expect(order.indexOf("Bots")).toBeLessThan(order.indexOf("hermes"));
    expect(order.indexOf("hermes")).toBeLessThan(order.indexOf("Tools"));
    expect(order.indexOf("Tools")).toBeLessThan(order.indexOf("tool"));
    expect(order).not.toContain("my-bot");

    await app.openBot("hermes");
    expect(document.querySelector("#chat-sub")?.textContent).toBe("Chief of staff");
    app.getState().working = true;
    app.render();
    document.querySelector<HTMLButtonElement>("#menu")?.click();
    expect(document.querySelector(".drawer .brand-status")?.textContent).toBe("Thinking");
    expect([...document.querySelectorAll(".drawer h2.label")].map((node) => node.textContent)).toEqual(["Bots", "Tools"]);
    app.getState().streaming = "Hel";
    app.render();
    expect(document.querySelector(".drawer .brand-status")?.textContent).toBe("Speaking");
    app.getState().streaming = "";
    app.getState().working = false;
    app.render();
    expect(document.querySelector(".drawer .brand-status")?.textContent).toBe("Idle");
  });
});

describe("phone web app: Cortana colour set", () => {
  it("offers Cortana in Settings, keeps it after a reload, and switches back", async () => {
    serve([{ slug: "mail", displayName: "Mail", avatar: "M", pinned: false, preview: "" }]);
    let app = load();
    await app.boot();
    document.querySelector<HTMLButtonElement>("#settings")?.click();
    const options = [...document.querySelectorAll<HTMLButtonElement>(".theme-option")];
    expect(options.map((node) => node.dataset.colors)).toEqual(["mybot", "desktop", "cortana"]);
    document.querySelector<HTMLButtonElement>('.theme-option[data-colors="cortana"]')?.click();
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(localStorage.getItem("mybot-colors")).toBe("cortana");
    expect(document.querySelector('.theme-option[data-colors="cortana"]')?.getAttribute("aria-checked")).toBe("true");

    delete document.documentElement.dataset.colors;
    app = load(true);
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(app.getState().colors).toBe("cortana");
    await app.boot();
    document.querySelector<HTMLButtonElement>("#settings")?.click();
    document.querySelector<HTMLButtonElement>('.theme-option[data-colors="mybot"]')?.click();
    expect(document.documentElement.dataset.colors).toBeUndefined();
    expect(localStorage.getItem("mybot-colors")).toBe("mybot");
    document.querySelector<HTMLButtonElement>('.theme-option[data-colors="desktop"]')?.click();
    expect(document.documentElement.dataset.colors).toBe("desktop");
  });
});
