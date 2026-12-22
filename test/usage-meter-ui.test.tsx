// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { DeskApi } from "../src/shared/api";
import { FallbackSettings, moveBrain } from "../src/renderer/components/FallbackSettings";
import { UsageMeter, UsageRing } from "../src/renderer/components/UsageMeter";
import { DEFAULT_FALLBACK } from "../src/shared/fallback";
import type { MeterSnapshot } from "../src/shared/usage-meter";
import type { DeskSettings } from "../src/shared/types";

const NOW = Date.now();
const claude: MeterSnapshot = {
  brain: "claude",
  state: "ok",
  windows: [{ label: "5-hour", usedPercent: 62, resetsAt: NOW + 40 * 60_000 }, { label: "Weekly", usedPercent: 18, resetsAt: NOW + 3 * 86_400_000 }],
  source: "Claude Code",
  fetchedAt: NOW,
};

let root: Root | null = null;
const realFetch = window.fetch;
afterEach(() => {
  window.fetch = realFetch;
  if (root) act(() => { root?.unmount(); });
  root = null;
  document.body.innerHTML = "";
  delete (window as { hermesDesk?: unknown }).hermesDesk;
});

async function mount(node: ReactNode) {
  document.body.innerHTML = `<div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

function stubApi(extra: Partial<DeskApi>) {
  (window as unknown as { hermesDesk: Partial<DeskApi> }).hermesDesk = extra;
}

describe("desktop usage ring", () => {
  it("fills the ring by the busiest window and shows each window on hover", async () => {
    let listener: ((snapshot: MeterSnapshot) => void) | null = null;
    stubApi({
      usageMeter: async () => ({ brain: "claude", snapshot: claude, cooldownUntil: null }),
      onUsageMeter: (next) => { listener = next; return () => { listener = null; }; },
    });
    await mount(<UsageMeter slug="space" timezone="America/New_York" />);
    const svg = document.querySelector("svg.usage-ring")!;
    expect(svg.getAttribute("data-state")).toBe("ok");
    expect(svg.getAttribute("data-percent")).toBe("62");
    expect(document.querySelector(".usage-ring-fill")).toBeTruthy();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    await act(async () => { document.querySelector(".usage-meter")!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    const tip = document.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toContain("Claude");
    expect(tip?.textContent).toMatch(/5-hour: 62% used · resets (?:\w{3} )?\d{1,2}:\d\d [AP]M/);
    expect(tip?.textContent).toMatch(/Weekly: 18% used · resets \w{3} \d{1,2}:\d\d [AP]M/);
    await act(async () => { listener?.({ ...claude, state: "limited", windows: [{ label: "5-hour", usedPercent: 100, resetsAt: NOW + 60_000 }] }); });
    expect(document.querySelector("svg.usage-ring")!.getAttribute("data-state")).toBe("limited");
  });

  it("is grey for unknown usage and a dot for local Ollama", async () => {
    stubApi({});
    await mount(
      <div>
        <UsageRing snapshot={{ brain: "grok", state: "unknown", windows: [], source: "Grok Build", fetchedAt: 0, note: "Grok Build does not share plan usage." }} />
        <UsageRing snapshot={{ brain: "ollama", state: "local", windows: [], source: "Ollama", fetchedAt: 0 }} />
        <UsageMeter slug="space" />
      </div>,
    );
    const rings = [...document.querySelectorAll("svg.usage-ring")];
    expect(rings[0].getAttribute("data-state")).toBe("unknown");
    expect(rings[0].querySelector(".usage-ring-fill")).toBeNull();
    expect(rings[1].querySelector(".usage-ring-dot")).toBeTruthy();
    // No meter API (older preload): still renders a grey ring and says so.
    expect(rings[2].getAttribute("data-state")).toBe("unknown");
    expect(document.querySelector(".usage-meter-btn")?.getAttribute("aria-label")).toBe("Plan usage: No usage data");
  });
});

describe("fallback settings", () => {
  it("lists the order, says paid keys are never used, and saves a reorder", async () => {
    const saved: Partial<DeskSettings>[] = [];
    stubApi({ fallbackStatus: async () => ({ settings: DEFAULT_FALLBACK, cooldowns: { claude: NOW + 40 * 60_000 }, lastSync: null }) });
    const settings = { fallback: DEFAULT_FALLBACK, timezone: "system" } as unknown as DeskSettings;
    await mount(<FallbackSettings settings={settings} save={(patch) => saved.push(patch)} />);
    expect(document.body.textContent).toContain("Paid API keys are never used as a fallback.");
    const names = [...document.querySelectorAll(".fallback-order .fallback-name strong")].map((el) => el.textContent);
    expect(names).toEqual(["Claude", "ChatGPT", "Grok", "Nous", "Ollama"]);
    expect(document.querySelector(".fallback-cool")?.textContent).toMatch(/Resting until/);
    await act(async () => { (document.querySelector('[aria-label="Move Grok up"]') as HTMLButtonElement).click(); });
    expect(saved.at(-1)).toEqual({ fallback: { enabled: true, order: ["claude", "grok", "chatgpt", "nous", "ollama"] } });
    await act(async () => { (document.querySelector('[aria-label="Switch brains when one runs out"]') as HTMLButtonElement).click(); });
    expect(saved.at(-1)?.fallback?.enabled).toBe(false);
    expect(moveBrain(["claude", "chatgpt"], 0, -1)).toEqual(["claude", "chatgpt"]);
  });
});

describe("chat fallback note", () => {
  it("styles a fallback note in the desktop chat", () => {
    const desk = readFileSync("src/renderer/components/DeskScreen.tsx", "utf8");
    expect(desk).toContain('message.fallback ? " fallback" : ""');
    expect(desk).toContain("<UsageMeter slug={bot.slug}");
    expect(readFileSync("src/renderer/styles.css", "utf8")).toContain(".msg.status.notice.fallback .bubble");
  });
});

type PhoneHooks = { openBot: (slug: string) => Promise<void>; loadMeter: (slug: string, refresh?: boolean) => Promise<void>; render: () => void; getState: () => { meterOpen: boolean } };

describe("phone usage ring and fallback note", () => {
  it("shows the ring in the composer, opens the tooltip on tap, and styles fallback notes", async () => {
    const urls: string[] = [];
    window.fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/api/bots")) return new Response(JSON.stringify({ bots: [{ slug: "my-bot", displayName: "Elevate OS" }] }), { status: 200 });
      if (url.includes("/api/messages")) {
        return new Response(JSON.stringify({ messages: [
          { id: "1", role: "user", text: "Hi" },
          { id: "2", role: "status", text: "Claude hit its 5-hour limit, resets 3:40 PM. Switched to ChatGPT.", fallback: true },
          { id: "3", role: "status", text: "Could not send." },
        ] }), { status: 200 });
      }
      if (url.includes("/api/usage/meter")) {
        return new Response(JSON.stringify({ brain: "claude", percent: 62, lines: ["Claude", "5-hour: 62% used · resets 3:40 PM"], snapshot: { brain: "claude", state: "ok", windows: [] } }), { status: 200 });
      }
      if (url.includes("/api/models")) return new Response(JSON.stringify({ label: "Claude", groups: [] }), { status: 200 });
      return new Response(JSON.stringify({ tools: [] }), { status: 200 });
    };
    const w = window as unknown as { __MYBOT_TEST__?: boolean; __mybot?: PhoneHooks };
    w.__MYBOT_TEST__ = true;
    document.body.dataset.version = "1.0.4";
    document.body.innerHTML = `<div id="app"></div>`;
    window.eval(readFileSync("mobile/app.js", "utf8"));
    await w.__mybot!.openBot("my-bot");
    await w.__mybot!.loadMeter("my-bot");
    const ring = document.querySelector(".composer .usage-ring");
    expect(ring?.classList.contains("ok")).toBe(true);
    expect(document.querySelector(".composer .ring-fill")).toBeTruthy();
    expect(document.querySelector(".status-line.fallback")?.textContent).toContain("Switched to ChatGPT");
    expect(document.querySelectorAll(".status-line.fallback")).toHaveLength(1);
    (document.querySelector("#meter") as HTMLButtonElement).click();
    expect(document.querySelector(".usage-tip")?.textContent).toContain("5-hour: 62% used · resets 3:40 PM");
    expect(urls.some((url) => url.includes("/api/usage/meter?slug=my-bot"))).toBe(true);
    delete w.__mybot;
    delete w.__MYBOT_TEST__;
  });
});
