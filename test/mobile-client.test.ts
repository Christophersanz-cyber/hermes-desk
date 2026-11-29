// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

type MobileHooks = {
  boot: () => Promise<void>;
  face: (bot: { avatar?: string; displayName?: string; icon?: string }) => string;
  pairWithCode: (code: string) => Promise<void>;
  openBot: (slug: string) => Promise<void>;
  pickModel: (mode: string, provider?: string, model?: string) => Promise<void>;
  getState: () => { modelChoice?: { mode: string; provider: string; model: string } };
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
});

async function loadApp(href: string) {
  window.__MYBOT_TEST__ = true;
  localStorage.clear();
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
});
