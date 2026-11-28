// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import type { DeskApi } from "../src/shared/api";
import { clampToolBounds } from "../src/shared/tool-bounds";
import { defaultToolsDocument, resolveTools } from "../src/shared/tools";
import type { BotSummary } from "../src/shared/types";

const space: BotSummary = {
  slug: "space",
  displayName: "Space",
  title: "Chat",
  description: "",
  avatar: "S",
  protected: false,
  pinned: true,
  hidden: false,
  sectionId: null,
  preview: "",
  previewAt: null,
  unread: 0,
  model: "gpt",
  provider: "openai-codex",
  directory: "/tmp/space",
};

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  window.location.hash = "";
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

function deskStub(extra: Partial<DeskApi> = {}): DeskApi {
  return {
    listBots: async () => [space],
    gateway: async () => ({
      reachable: false,
      detail: "",
      hermesVersion: null,
      binaryPath: "",
      binaryFound: false,
      home: "/tmp/hermes",
      homeFound: true,
      provider: null,
      model: null,
      nousAuth: "not-reported",
      chatgptAuth: "not-reported",
    }),
    boot: async () => ({ version: "0.9.6", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    onAccount: () => () => undefined,
    onApproval: () => () => undefined,
    onCursor: () => () => undefined,
    onChat: () => () => undefined,
    messages: async () => [],
    markRead: async () => undefined,
    cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
    routines: async () => [],
    skills: async () => ({ skills: [], configError: null, protected: false }),
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    previewFile: async () => null,
    computer: async () => ({ mode: "laptop", backend: "local", image: "", cpus: 2, memoryMb: 2048, volume: "mybot-space", sharedFolder: "", protected: false }),
    computerStatus: async () => ({ installed: false, detail: "Docker is not installed.", installUrl: "https://www.docker.com/products/docker-desktop/", state: "missing", disk: null, volume: "mybot-space" }),
    updateSettings: async (patch) => ({ ...defaultSettings(), ...patch }),
    hideTool: async () => undefined,
    showTool: async () => true,
    imaginationStatus: async () => ({
      appUp: false,
      comfyUp: false,
      busy: false,
      driveMessage: "",
      detail: "Docker computer is not running.",
      error: "",
      phase: "idle",
      logs: [],
      runtime: "docker",
      container: "mybot-imagination",
    }),
    ...extra,
  } as DeskApi;
}

describe("left rail hide and switcher flyout", () => {
  it("keeps the native tile to the right of the rail", () => {
    expect(clampToolBounds({ left: 0, top: 40, width: 800, height: 600 }, 280)).toEqual({ x: 280, y: 40, width: 520, height: 600 });
    expect(clampToolBounds({ left: 280, top: 40, width: 800, height: 600 }, 280)).toEqual({ x: 280, y: 40, width: 800, height: 600 });
    expect(clampToolBounds({ left: 100, top: 40, width: 50, height: 600 }, 280)).toEqual({ x: 280, y: 40, width: 0, height: 600 });
  });

  it("hides the bot and tool rail and shows it again", async () => {
    const patches: unknown[] = [];
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      updateSettings: async (patch) => {
        patches.push(patch);
        return { ...defaultSettings(), ...patch };
      },
    });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.lastProfile = "space";
    await render(<DeskScreen settings={settings} />);
    expect(document.querySelector(".shell")?.className).not.toContain("rail-hidden");
    expect(document.querySelector(".sidebar")?.textContent).toContain("Your Imagination");
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[aria-label="Hide sidebar"]')?.click();
    });
    expect(document.querySelector(".shell")?.className).toContain("rail-hidden");
    expect(document.querySelector('[aria-label="Show sidebar"]')).toBeTruthy();
    expect(patches.some((patch) => (patch as { window?: { leftOpen?: boolean } }).window?.leftOpen === false)).toBe(true);
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[aria-label="Show sidebar"]')?.click();
    });
    expect(document.querySelector(".shell")?.className).not.toContain("rail-hidden");
  });

  it("opens a tool switcher flyout, lists tools, and hides the native tile", async () => {
    const calls: string[] = [];
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      hideTool: async () => { calls.push("hide"); },
      showTool: async () => { calls.push("show"); return true; },
    });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.window.rightOpen = false;
    await render(<DeskScreen settings={settings} />);
    const imagination = [...document.querySelectorAll(".pin-open")].find((node) => node.textContent?.includes("Your Imagination"));
    await act(async () => { imagination?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(calls).toContain("show");
    const shown = calls.length;
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[aria-label="Search"]')?.click();
    });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector('[aria-label="Switch bot or tool"]')).toBeTruthy();
    expect(document.body.textContent).toContain("Your Imagination");
    expect(document.body.textContent).toContain("Space");
    expect(calls.slice(shown)).toContain("hide");
    await act(async () => {
      document.querySelector(".rail-flyout")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(document.querySelector('[aria-label="Switch bot or tool"]')).toBeNull();
  });
});
