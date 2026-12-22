// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import type { DeskApi } from "../src/shared/api";
import { defaultToolsDocument, resolveTools } from "../src/shared/tools";
import type { BotSummary } from "../src/shared/types";
import { elevationDeskStub } from "./elevation-stub";

const myBot: BotSummary = {
  slug: "my-bot",
  displayName: "Elevate OS",
  title: "Orchestrator",
  description: "",
  avatar: "M",
  protected: true,
  pinned: true,
  hidden: false,
  sectionId: null,
  preview: "",
  previewAt: null,
  unread: 0,
  model: "claude",
  provider: "claude",
  directory: "/tmp/my-bot",
};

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
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

function deskStub(): DeskApi {
  return {
    listBots: async () => [myBot, space],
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
    boot: async () => ({ version: "0.15.8", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    onAccount: () => () => undefined,
    onApproval: () => () => undefined,
    onCursor: () => () => undefined,
    onInbox: () => () => undefined,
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
    removeTool: async () => true,
    restoreTool: async () => true,
    connections: async () => ({
      reachable: false,
      hermesVersion: null,
      nousAuth: "not-reported",
      chatgptAuth: "not-reported",
      bots: [],
    }),
    orchestratorStatus: async () => ({
      brain: "claude",
      model: "claude",
      label: "Claude",
      substituted: false,
      preferred: "claude",
      keySaved: false,
      tools: [],
    }),
    cursorStatus: async () => ({ keySaved: false }),
    subscriptionStatus: async () => ({ claude: "unknown", chatgpt: "unknown", grok: "missing" }),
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
    groups: async () => [],
    elevation: elevationDeskStub(),
  } as DeskApi;
}

describe("elevation workspace rail", () => {
  it("hides Workspaces when elevationWorkspaceEnabled is false", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = deskStub();
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.lastProfile = "space";
    await render(<DeskScreen settings={settings} />);
    expect(document.querySelector(".workspace-section")).toBeNull();
  });

  it("shows Elevation HFC when enabled and switches the center pane", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = deskStub();
    const settings = defaultSettings();
    settings.elevationWorkspaceEnabled = true;
    settings.tools = resolveTools(defaultToolsDocument());
    settings.lastProfile = "space";
    await render(<DeskScreen settings={settings} />);
    expect(document.querySelector(".workspace-section")?.textContent).toContain("Elevation HFC");
    const workspace = document.querySelector(".workspace-row") as HTMLButtonElement;
    await act(async () => { workspace.click(); });
    expect(document.querySelector(".elevation-shell")).toBeTruthy();
    const spaceRow = [...document.querySelectorAll(".bot-row")].find((node) => node.textContent?.includes("Space")) as HTMLButtonElement | undefined;
    expect(spaceRow).toBeTruthy();
    await act(async () => { spaceRow!.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".elevation-shell")).toBeNull();
    expect(document.querySelector("main.chat")?.textContent).toContain("Space");
  });
});