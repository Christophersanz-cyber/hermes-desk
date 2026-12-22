// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { defaultSettings } from "../src/hermes/settings";
import { settingsConnectorsHash, settingsPageFromHash, settingsUpdatesHash } from "../src/shared/settings-route";
import { blankUpdate, updateRailTitle, updateRailVisible, type UpdateView } from "../src/shared/updates";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { handleRailUpdateClick, LeftRailFooter } from "../src/renderer/components/LeftRailFooter";
import { sourceActionFor, renderBriefDetailBody } from "../src/renderer/components/DetailModal";
import type { DeskCalendarEvent } from "../src/shared/desk-brief";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  window.location.hash = "";
  vi.restoreAllMocks();
});

async function flush(times = 6) {
  for (let i = 0; i < times; i += 1) await act(async () => { await Promise.resolve(); });
}

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await flush();
}

function mockDesk(over: Record<string, unknown> = {}) {
  const installUpdate = vi.fn(async () => true);
  const checkUpdates = vi.fn(async () => blankUpdate("0.16.3", true));
  const api: Record<string, unknown> = {
    listBots: async () => [{
      slug: "my-bot", displayName: "Elevate OS", title: "", description: "", avatar: "M", protected: true,
      pinned: true, hidden: false, sectionId: null, preview: "", previewAt: null, unread: 0, model: null, provider: null, directory: "",
    }],
    groups: async () => [],
    messages: async () => [],
    gateway: async () => ({ reachable: true, detail: "", hermesVersion: null, binaryPath: "", binaryFound: true, home: "", homeFound: true, provider: null, model: null, nousAuth: "not-reported", chatgptAuth: "not-reported" }),
    boot: async () => ({ version: "0.16.3", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    modelCatalog: async () => [],
    routines: async () => [],
    tasks: async () => [],
    library: async () => [],
    skills: async () => ({ skills: [], configError: null, protected: false }),
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    cron: async () => ({ ok: true, jobs: [], runs: [], error: null }),
    updateSettings: async (patch: object) => ({ ...defaultSettings(), ...patch }),
    updateState: async () => blankUpdate("0.16.3", true),
    checkUpdates,
    installUpdate,
    openExternal: vi.fn(async () => undefined),
    connectors: async () => [],
    connections: async () => ({ nousAuth: "not-reported" as const, chatgptAuth: "not-reported" as const }),
    ...over,
  };
  window.hermesDesk = new Proxy(api, {
    get(target, prop) {
      if (typeof prop === "string" && prop in target) return target[prop];
      if (typeof prop === "string" && prop.startsWith("on")) {
        if (prop === "onUpdate") return (listener: (view: UpdateView) => void) => {
          listener(blankUpdate("0.16.3", true));
          return () => undefined;
        };
        return () => () => undefined;
      }
      return () => Promise.resolve(undefined);
    },
  }) as typeof window.hermesDesk;
  return { installUpdate, checkUpdates };
}

describe("settings route v0.16.3", () => {
  it("maps connectors tab hash to Connectors page", () => {
    expect(settingsPageFromHash(settingsConnectorsHash())).toBe("Connectors");
    expect(settingsPageFromHash(settingsUpdatesHash())).toBe("Updates");
  });
});

describe("left rail footer v0.16.3", () => {
  it("opens Settings on Connectors when Connected Apps is clicked", async () => {
    mockDesk();
    const settings = defaultSettings();
    settings.lastProfile = "my-bot";
    settings.window.rightOpen = false;
    await render(
      <LeftRailFooter
        account={{ schema: 1, displayName: "Christopher", avatar: "" }}
        accountName="Christopher"
        accountOpen={false}
        onToggleAccount={() => undefined}
        onCloseAccount={() => undefined}
        onOpenShortcuts={() => undefined}
      />,
    );
    const button = document.querySelector(".rail-connectors-btn") as HTMLButtonElement;
    expect(button?.getAttribute("aria-label")).toBe("Connected Apps");
    await act(async () => { button.click(); });
    expect(window.location.hash).toBe(settingsConnectorsHash());
  });

  it("hides the update icon when idle and shows it for ready updates", async () => {
    const ready = { ...blankUpdate("0.16.2", true), phase: "ready" as const, latest: "0.16.3", percent: 100 };
    mockDesk({ updateState: async () => ready, onUpdate: (listener: (view: UpdateView) => void) => { listener(ready); return () => undefined; } });
    await render(
      <LeftRailFooter
        account={{ schema: 1, displayName: "Christopher", avatar: "" }}
        accountName="Christopher"
        accountOpen={false}
        onToggleAccount={() => undefined}
        onCloseAccount={() => undefined}
        onOpenShortcuts={() => undefined}
      />,
    );
    expect(document.querySelector(".rail-update-btn")).toBeTruthy();
    expect(document.querySelector(".rail-update-btn")?.getAttribute("title")).toBe("Update available — open Updates");
    expect(document.querySelector(".rail-update-btn .halo-update-icon")).toBeTruthy();
    expect(document.querySelector(".rail-update-btn .halo-update-icon--pulse")).toBeTruthy();

    const idle = blankUpdate("0.16.3", true);
    expect(updateRailVisible(idle.phase)).toBe(false);
    expect(updateRailVisible("available")).toBe(true);
    expect(updateRailTitle({ ...ready, phase: "downloading", percent: 42 })).toContain("42%");
  });

  it("opens Settings → Updates from the left-rail icon even when ready, and never installs", async () => {
    const { installUpdate, checkUpdates } = mockDesk();
    const ready = { ...blankUpdate("0.16.2", true), phase: "ready" as const, latest: "0.16.3", percent: 100 };
    handleRailUpdateClick(ready);
    expect(window.location.hash).toBe(settingsUpdatesHash());
    expect(installUpdate).not.toHaveBeenCalled();
    expect(checkUpdates).not.toHaveBeenCalled();

    window.location.hash = "";
    const available = { ...blankUpdate("0.16.2", true), phase: "available" as const, latest: "0.16.3", percent: null };
    handleRailUpdateClick(available);
    expect(window.location.hash).toBe(settingsUpdatesHash());
    expect(installUpdate).not.toHaveBeenCalled();
    expect(checkUpdates).toHaveBeenCalled();
  });

  it("wires DeskScreen Connected Apps into Settings Connectors", async () => {
    mockDesk();
    const settings = defaultSettings();
    settings.lastProfile = "my-bot";
    settings.window.rightOpen = false;
    window.location.hash = "";
    await render(<DeskScreen settings={settings} />);
    const connectors = document.querySelector(".rail-connectors-btn") as HTMLButtonElement;
    await act(async () => { connectors.click(); });
    expect(window.location.hash).toBe(settingsConnectorsHash());
    expect(settingsPageFromHash(window.location.hash)).toBe("Connectors");
  });
});

describe("calendar DetailModal v0.16.3", () => {
  it("renders a single Open calendar action in the footer", () => {
    const event: DeskCalendarEvent = {
      id: "ev-1",
      title: "Sync",
      start: "2026-12-21T15:00:00.000Z",
      end: "2026-12-21T16:00:00.000Z",
      meetingUrl: "https://meet.example.com/room",
      sourceUrl: "https://calendar.google.com/event/1",
      provider: "google",
    };
    const bodyHost = document.createElement("div");
    document.body.appendChild(bodyHost);
    const bodyRoot = createRoot(bodyHost);
    act(() => {
      bodyRoot.render(<div>{renderBriefDetailBody({ kind: "calendar", event })}</div>);
    });
    expect(bodyHost.textContent).not.toContain("Open in Google Calendar");

    const footHost = document.createElement("div");
    document.body.appendChild(footHost);
    const footRoot = createRoot(footHost);
    act(() => {
      footRoot.render(<div className="detail-modal-foot">{sourceActionFor({ kind: "calendar", event }, {})}</div>);
    });
    const labels = [...footHost.querySelectorAll("button")].map((btn) => btn.textContent?.trim() ?? "");
    expect(labels.filter((label) => label.includes("Google Calendar") || label === "Open calendar")).toHaveLength(1);
    expect(labels).toContain("Join meeting");
    act(() => { bodyRoot.unmount(); footRoot.unmount(); });
  });
});