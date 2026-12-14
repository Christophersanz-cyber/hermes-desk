// @vitest-environment happy-dom
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ConnectorsPage } from "../src/renderer/components/ConnectorPane";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import type { DeskApi } from "../src/shared/api";
import type { ConnectorView } from "../src/shared/connectors";
import { defaultToolsDocument, resolveTools, type ToolDraft, type ToolSpec } from "../src/shared/tools";
import { defaultSettings } from "../src/hermes/settings";
import type { DeskSettings } from "../src/shared/types";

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

function account(patch: Partial<ConnectorView>): ConnectorView {
  return {
    id: "gmail-1",
    connectorId: "gmail",
    name: "Gmail",
    label: "Chris",
    blurb: "Search and read mail.",
    auth: "oauth",
    status: "connected",
    multiple: true,
    needsTenant: false,
    tenant: "",
    identity: "chris@example.com",
    preferred: true,
    lastError: "",
    tools: [],
    ...patch,
  };
}

describe("dashboard tiles", () => {
  it("keeps the side rail to the tool bots and opens cursor.com/agents from the Cursor tile", async () => {
    const opened: string[] = [];
    window.hermesDesk = {
      listBots: async () => [],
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
      boot: async () => ({ version: "0.8.0", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
      getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
      onAccount: () => () => undefined,
      onApproval: () => () => undefined,
      onCursor: () => () => undefined,
      onInbox: () => () => undefined,
      onChat: () => () => undefined,
      messages: async () => [],
      markRead: async () => undefined,
      updateSettings: async (patch) => ({ ...defaultSettings(), ...patch }),
      hideTool: async () => undefined,
      showTool: async () => true,
      openDesktopApp: async (id) => {
        opened.push(id);
        return { id, name: "Cursor", file: "C:\\Users\\chris\\AppData\\Local\\Programs\\cursor\\Cursor.exe", opened: true, detail: "Opening Cursor." };
      },
    } as DeskApi;
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.window.rightOpen = false;
    await render(<DeskScreen settings={settings} />);
    const rail = document.querySelector(".sidebar");
    expect(rail?.textContent).toContain("Cursor");
    expect(rail?.textContent).toContain("Claude");
    expect(rail?.textContent).toContain("ChatGPT");
    expect(rail?.textContent).toContain("Grok");
    expect(rail?.textContent).toContain("Your Imagination");
    for (const name of ["Supabase", "Vercel", "Resend", "Tailscale", "Nous", "Ollama"]) {
      expect(rail?.textContent).not.toContain(name);
    }
    const cursor = [...document.querySelectorAll(".tool-open")].find((node) => node.textContent?.includes("Cursor"));
    expect(cursor).toBeTruthy();
    await act(async () => { cursor?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(opened).toEqual([]);
    expect(document.querySelector(".tool-stage")).toBeTruthy();
    expect(document.querySelector(".chat-top")?.textContent).toContain("Cursor");
    const gear = document.querySelector("[aria-label='Tool actions for Cursor']");
    await act(async () => { gear?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(document.body.textContent).toContain("Open Cursor app");
    expect(document.body.textContent).toContain("Cloud agents");
    const openApp = [...document.querySelectorAll(".tool-menu button")].find((node) => node.textContent === "Open Cursor app");
    await act(async () => { openApp?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(opened).toEqual(["cursor"]);
  });

  it("opens each dashboard from Settings without changing connector status", async () => {
    const opened: string[] = [];
    window.addEventListener("mybot-open", (event) => opened.push((event as CustomEvent<string>).detail));
    window.hermesDesk = {
      cursorStatus: async () => ({ keySaved: false, localCli: false, connected: false, account: "" }),
      connectors: async () => [
        account({}),
        account({
          id: "vercel-1",
          connectorId: "vercel",
          name: "Vercel",
          label: "",
          blurb: "List projects and recent deployments with a Vercel token.",
          auth: "api-key",
          status: "not-connected",
          identity: "",
          preferred: false,
        }),
      ],
    } as DeskApi;
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    const dashboards = document.querySelector("[aria-label='Dashboards']");
    expect(dashboards?.textContent).toContain("Dashboards");
    for (const name of ["Supabase", "Vercel", "Resend", "Tailscale", "Nous"]) {
      expect(dashboards?.textContent).toContain(name);
    }
    expect(document.body.textContent).toContain("Connected");
    expect(document.body.textContent).toContain("Not connected");
    const supabase = [...document.querySelectorAll(".dashboard-open")].find((node) => node.textContent?.includes("Supabase"));
    await act(async () => { supabase?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(opened).toEqual(["supabase"]);
    expect(window.location.hash).toBe("");
    expect(document.body.textContent).toContain("Connected");
    expect(document.body.textContent).toContain("Not connected");
    expect(document.querySelector("[aria-label='Pin Supabase to the side rail']")?.textContent).toBe("Pin");
  });

  it("pins a dashboard onto the side rail and opens it as a tool tile", async () => {
    const shown: string[] = [];
    const base = defaultSettings();
    base.tools = resolveTools(defaultToolsDocument());
    base.window.rightOpen = false;
    function Harness() {
      const [current, setCurrent] = useState<DeskSettings>(base);
      window.hermesDesk = {
        listBots: async () => [],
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
        boot: async () => ({ version: "0.9.7", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
        getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
        onAccount: () => () => undefined,
        onApproval: () => () => undefined,
        onCursor: () => () => undefined,
      onInbox: () => () => undefined,
        onChat: () => () => undefined,
        messages: async () => [],
        markRead: async () => undefined,
        updateSettings: async (patch) => ({ ...current, ...patch }),
        hideTool: async () => undefined,
        showTool: async (id) => {
          shown.push(id);
          return true;
        },
        cursorStatus: async () => ({ keySaved: false, localCli: false, connected: false, account: "" }),
        connectors: async () => [],
        restoreTool: async () => true,
        saveTool: async (draft: ToolDraft) => {
          const tools = current.tools.map((tool) => tool.id === draft.id ? { ...tool, pinned: draft.pinned ?? tool.pinned, hidden: draft.pinned === true ? false : tool.hidden } : tool);
          const next = { ...current, tools };
          setCurrent(next);
          return tools.find((tool) => tool.id === draft.id) as ToolSpec;
        },
      } as DeskApi;
      return (
        <>
          <DeskScreen settings={current} />
          <ConnectorsPage settings={current} save={async () => undefined} />
        </>
      );
    }
    await render(<Harness />);
    const rail = document.querySelector(".sidebar");
    expect(rail?.textContent).not.toContain("Supabase");
    const pin = document.querySelector("[aria-label='Pin Supabase to the side rail']");
    expect(pin?.textContent).toBe("Pin");
    await act(async () => { pin?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).toContain("Supabase");
    expect(document.querySelector("[aria-label='Unpin Supabase from the side rail']")?.textContent).toBe("Pinned");
    const tile = [...document.querySelectorAll(".tool-open")].find((node) => node.textContent?.includes("Supabase"));
    expect(tile).toBeTruthy();
    await act(async () => { tile?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".tool-stage")).toBeTruthy();
    expect(document.querySelector(".chat-top")?.textContent).toContain("Supabase");
    expect(document.querySelector(".modal-back")).toBeNull();
    expect(shown).toContain("supabase");
  });

  it("unpins a dashboard from the card and from Hide on the rail", async () => {
    const base = defaultSettings();
    base.tools = resolveTools(defaultToolsDocument()).map((tool) => tool.id === "vercel" ? { ...tool, pinned: true } : tool);
    base.window.rightOpen = false;
    function Harness() {
      const [current, setCurrent] = useState<DeskSettings>(base);
      window.hermesDesk = {
        listBots: async () => [],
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
        boot: async () => ({ version: "0.9.7", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
        getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
        onAccount: () => () => undefined,
        onApproval: () => () => undefined,
        onCursor: () => () => undefined,
      onInbox: () => () => undefined,
        onChat: () => () => undefined,
        messages: async () => [],
        markRead: async () => undefined,
        updateSettings: async (patch) => ({ ...current, ...patch }),
        hideTool: async () => undefined,
        showTool: async () => true,
        cursorStatus: async () => ({ keySaved: false, localCli: false, connected: false, account: "" }),
        connectors: async () => [],
        restoreTool: async () => true,
        saveTool: async (draft: ToolDraft) => {
          const tools = current.tools.map((tool) => tool.id === draft.id ? { ...tool, pinned: draft.pinned ?? tool.pinned } : tool);
          setCurrent({ ...current, tools });
          return tools.find((tool) => tool.id === draft.id) as ToolSpec;
        },
        removeTool: async (id) => {
          const tools = current.tools.map((tool) => tool.id === id ? { ...tool, hidden: true } : tool);
          setCurrent({ ...current, tools });
          return true;
        },
      } as DeskApi;
      return (
        <>
          <DeskScreen settings={current} />
          <ConnectorsPage settings={current} save={async () => undefined} />
        </>
      );
    }
    await render(<Harness />);
    expect(document.querySelector(".sidebar")?.textContent).toContain("Vercel");
    const hideGear = [...document.querySelectorAll(".row-gear")].find((node) => node.getAttribute("aria-label")?.includes("Vercel"));
    await act(async () => { hideGear?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const hide = [...document.querySelectorAll(".tool-menu button")].find((node) => node.textContent === "Hide");
    const unpinMenu = [...document.querySelectorAll(".tool-menu button")].find((node) => node.textContent === "Unpin");
    expect(hide).toBeTruthy();
    expect(unpinMenu).toBeTruthy();
    await act(async () => { hide?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).not.toContain("Vercel");
    expect(document.querySelector("[aria-label='Pin Vercel to the side rail']")?.textContent).toBe("Pin");
    const pin = document.querySelector("[aria-label='Pin Vercel to the side rail']");
    await act(async () => { pin?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).toContain("Vercel");
    const unpin = document.querySelector("[aria-label='Unpin Vercel from the side rail']");
    await act(async () => { unpin?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".sidebar")?.textContent).not.toContain("Vercel");
    expect(document.querySelector("[aria-label='Pin Vercel to the side rail']")?.textContent).toBe("Pin");
  });
});
