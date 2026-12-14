// @vitest-environment happy-dom
import { act, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { SettingsScreen } from "../src/renderer/components/SettingsScreen";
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
    ...extra,
  } as DeskApi;
}

describe("left rail hide and switcher flyout", () => {
  it("keeps the native tile to the right of the rail", () => {
    expect(clampToolBounds({ left: 0, top: 40, width: 800, height: 600 }, 280)).toEqual({ x: 280, y: 40, width: 520, height: 600 });
    expect(clampToolBounds({ left: 280, top: 40, width: 800, height: 600 }, 280)).toEqual({ x: 280, y: 40, width: 800, height: 600 });
    expect(clampToolBounds({ left: 100, top: 40, width: 50, height: 600 }, 280)).toEqual({ x: 280, y: 40, width: 0, height: 600 });
  });

  it("keeps Skills inside the right rail instead of taking over the chat", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      skills: async () => ({
        skills: [{ folder: "filing", name: "filing", description: "A very long description that would push the rail wider than it should be", category: "mail", enabled: true, essential: false, files: [], frontmatterErrors: [] }],
        configError: null,
        protected: false,
      }),
      readSkill: async () => ({ text: "---\nname: filing\n---\n# Filing", binary: false }),
      backups: async () => [],
    } as unknown as Partial<DeskApi>);
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.lastProfile = "space";
    settings.window = { ...settings.window, rightOpen: true };
    await render(<DeskScreen settings={settings} />);
    const skillsTab = [...document.querySelectorAll('.info [role="tab"]')].find((node) => node.textContent === "Skills") as HTMLButtonElement;
    expect(skillsTab).toBeTruthy();
    await act(async () => { skillsTab.click(); });
    await act(async () => { await Promise.resolve(); });
    const shell = document.querySelector(".shell");
    expect(shell?.className).not.toContain("skills-wide");
    // The chat stays on screen and Skills renders in the rail's own scroll area.
    expect(document.querySelector("main.chat, .chat")).toBeTruthy();
    expect(document.querySelector(".info .info-scroll .skill-editor")).toBeTruthy();
    const css = (await import("node:fs")).readFileSync("src/renderer/styles.css", "utf8");
    expect(css).not.toMatch(/skills-wide/);
    expect(css).toMatch(/\.skill-editor input, \.skill-editor select, \.skill-editor textarea \{[^}]*max-width: 100%/);
  });

  it("does not put a whole-rail Hide on the account bar", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = deskStub();
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.lastProfile = "space";
    await render(<DeskScreen settings={settings} />);
    expect(document.querySelector('[aria-label="Hide sidebar"]')).toBeNull();
    expect(document.querySelector('[aria-label="Show sidebar"]')).toBeNull();
    expect(document.querySelector(".shell")?.className).not.toContain("rail-hidden");
    expect(document.querySelector(".account-bar")?.textContent).not.toMatch(/\bHide\b/);
  });

  it("hides a tool from the rail when Hide is chosen", async () => {
    window.innerWidth = 1400;
    let tools = resolveTools(defaultToolsDocument());
    const base = defaultSettings();
    base.tools = tools;
    base.lastProfile = "space";
    function Harness() {
      const [current, setCurrent] = useState({ ...base, tools });
      window.hermesDesk = deskStub({
        listBots: async () => [space],
        removeTool: async (id) => {
          tools = tools.map((tool) => tool.id === id ? { ...tool, hidden: true } : tool);
          setCurrent({ ...base, tools: [...tools] });
          return true;
        },
      });
      return <DeskScreen settings={current} />;
    }
    await render(<Harness />);
    expect(document.querySelector(".sidebar")?.textContent).toContain("Your Imagination");
    const imagination = [...document.querySelectorAll(".row-gear")].find((node) => node.getAttribute("aria-label")?.includes("Your Imagination"));
    await act(async () => { imagination?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const hide = [...document.querySelectorAll(".tool-menu button")].find((node) => node.textContent === "Hide");
    expect(hide).toBeTruthy();
    await act(async () => { hide?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).not.toContain("Your Imagination");
    expect(document.querySelector(".modal-back")).toBeNull();
  });

  it("lists a hidden tool in Settings and Unhide shows it on the rail again", async () => {
    window.innerWidth = 1400;
    const tools = resolveTools(defaultToolsDocument()).map((tool) => tool.id === "your-imagination" ? { ...tool, hidden: true } : tool);
    const base = defaultSettings();
    base.tools = tools;
    base.lastProfile = "space";
    function Harness() {
      const [current, setCurrent] = useState({ ...base, tools });
      window.hermesDesk = deskStub({
        listBots: async () => [space],
        restoreTool: async (id) => {
          const next = current.tools.map((tool) => tool.id === id ? { ...tool, hidden: false } : tool);
          setCurrent({ ...current, tools: next });
          return true;
        },
      });
      return (
        <>
          <DeskScreen settings={current} />
          <SettingsScreen settings={current} />
        </>
      );
    }
    await render(<Harness />);
    expect(document.querySelector(".sidebar")?.textContent).not.toContain("Your Imagination");
    const toolsTab = [...document.querySelectorAll("nav button")].find((node) => node.textContent?.includes("Tools"));
    await act(async () => { toolsTab?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Hidden from the side rail");
    const unhide = [...document.querySelectorAll("button")].find((node) => node.textContent === "Unhide");
    expect(unhide).toBeTruthy();
    await act(async () => { unhide?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).toContain("Your Imagination");
  });

  it("hides a bot from the rail and unhides it from Settings", async () => {
    window.innerWidth = 1400;
    const base = defaultSettings();
    base.tools = resolveTools(defaultToolsDocument());
    base.lastProfile = "space";
    function Harness() {
      const [current, setCurrent] = useState({ ...base });
      const currentRef = useRef(current);
      currentRef.current = current;
      window.hermesDesk = deskStub({
        listBots: async () => [{ ...space, hidden: currentRef.current.hidden.includes("space") }],
        updateSettings: async (patch) => {
          const next = { ...currentRef.current, ...patch, hidden: patch.hidden ?? currentRef.current.hidden };
          currentRef.current = next;
          setCurrent(next);
          return next;
        },
      });
      return (
        <>
          <DeskScreen settings={current} />
          <SettingsScreen settings={current} />
        </>
      );
    }
    await render(<Harness />);
    expect(document.querySelector(".sidebar")?.textContent).toContain("Space");
    const row = [...document.querySelectorAll(".bot-row, .pin-cell")].find((node) => node.textContent?.includes("Space"));
    await act(async () => { row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 40, clientY: 80 })); });
    const hide = [...document.querySelectorAll(".bot-menu button")].find((node) => node.textContent === "Hide");
    expect(hide).toBeTruthy();
    await act(async () => { hide?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).not.toContain("Space");
    const toolsTab = [...document.querySelectorAll("nav button")].find((node) => node.textContent?.includes("Tools"));
    await act(async () => { toolsTab?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    const unhide = [...document.querySelectorAll("button")].find((node) => node.textContent === "Unhide");
    expect(unhide).toBeTruthy();
    await act(async () => { unhide?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).toContain("Space");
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
    const imagination = [...document.querySelectorAll(".tool-open")].find((node) => node.textContent?.includes("Your Imagination"));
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
