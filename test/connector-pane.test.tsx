// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ConnectorsPage } from "../src/renderer/components/ConnectorPane";
import type { DeskApi } from "../src/shared/api";
import { CONNECTORS, oauthClientHelp, type ConnectorView } from "../src/shared/connectors";
import { defaultSettings } from "../src/hermes/settings";
import { defaultToolsDocument, resolveTools } from "../src/shared/tools";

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
  await act(async () => { await Promise.resolve(); });
}

function view(patch: Partial<ConnectorView> & { connectorId: string }): ConnectorView {
  const def = CONNECTORS.find((item) => item.id === patch.connectorId)!;
  return {
    id: patch.id ?? def.id,
    connectorId: def.id,
    name: def.name,
    label: "",
    blurb: def.blurb,
    auth: def.auth,
    status: "not-connected",
    multiple: def.multiple,
    needsTenant: def.needsTenant,
    tenant: "",
    identity: "",
    preferred: false,
    lastError: "",
    tools: def.tools,
    ...patch,
  };
}

function stubDesk(options: {
  items: ConnectorView[];
  connect?: (id: string) => Promise<boolean>;
  saveKey?: (id: string, secret: string) => Promise<boolean>;
}) {
  const connected: string[] = [];
  window.hermesDesk = {
    cursorStatus: async () => ({ keySaved: false, localCli: false, connected: false, account: "" }),
    channels: async () => [],
    connectors: async () => options.items,
    connectConnector: async (id) => {
      connected.push(id);
      if (options.connect) return options.connect(id);
      return true;
    },
    saveConnectorKey: async (id, secret) => {
      if (options.saveKey) return options.saveKey(id, secret);
      connected.push(id);
      return true;
    },
    patchConnector: async () => true,
    addConnectorAccount: async () => ({ id: "gmail-2", label: "" }),
    disconnectConnector: async () => true,
    testConnector: async () => "ok",
  } as DeskApi;
  return connected;
}

describe("Gmail consent Continue", () => {
  it("shows the missing Google client ID in the modal and does not call connect", async () => {
    const connected = stubDesk({ items: [view({ connectorId: "gmail" })] });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    expect(document.body.textContent).toContain("Add a Google client ID");
    const connect = [...document.querySelectorAll("button")].find((node) => node.textContent === "Connect");
    await act(async () => { connect?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const dialog = document.querySelector("[aria-label='Connect Gmail']");
    expect(dialog?.textContent).toContain("Add a Google client ID");
    expect(dialog?.textContent).toContain("Sign-in apps");
    expect(dialog?.textContent).toContain("Desktop app");
    const continueBtn = [...dialog!.querySelectorAll("button")].find((node) => node.textContent?.startsWith("Continue to Gmail"));
    expect(continueBtn).toBeTruthy();
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { continueBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(connected).toEqual([]);
  });

  it("invokes the connect IPC when a Google client ID is saved", async () => {
    const connected = stubDesk({ items: [view({ connectorId: "gmail" })] });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.googleClientId = "123456789-abc.apps.googleusercontent.com";
    const patches: Partial<typeof settings>[] = [];
    await render(<ConnectorsPage settings={settings} save={async (patch) => { patches.push(patch); }} />);
    const connect = [...document.querySelectorAll("button")].find((node) => node.textContent === "Connect");
    await act(async () => { connect?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const dialog = document.querySelector("[aria-label='Connect Gmail']");
    const continueBtn = [...dialog!.querySelectorAll("button")].find((node) => node.textContent === "Continue to Gmail");
    expect((continueBtn as HTMLButtonElement).disabled).toBe(false);
    await act(async () => { continueBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect(connected).toEqual(["gmail"]);
    expect(patches.some((patch) => patch.bots?.["my-bot"]?.connectorAccounts?.includes("gmail"))).toBe(true);
  });

  it("keeps the modal open and shows an IPC error instead of a fake success", async () => {
    stubDesk({
      items: [view({ connectorId: "gmail" })],
      connect: async () => {
        throw new Error(oauthClientHelp("google"));
      },
    });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.googleClientId = "123456789-abc.apps.googleusercontent.com";
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    const connect = [...document.querySelectorAll("button")].find((node) => node.textContent === "Connect");
    await act(async () => { connect?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const continueBtn = [...document.querySelectorAll("button")].find((node) => node.textContent === "Continue to Gmail");
    await act(async () => { continueBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    const dialog = document.querySelector("[aria-label='Connect Gmail']");
    expect(dialog).toBeTruthy();
    expect(dialog?.querySelector("[role='alert']")?.textContent).toContain("Google client ID");
    expect(document.body.textContent).not.toMatch(/Connected accounts[\s\S]*gmail@/i);
  });

  it("disables Outlook Continue until a Microsoft client ID is set", async () => {
    const connected = stubDesk({ items: [view({ connectorId: "outlook" })] });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    expect(document.body.textContent).toContain("Add a Microsoft client ID");
    const connect = [...document.querySelectorAll("button")].find((node) => node.textContent === "Connect");
    await act(async () => { connect?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const dialog = document.querySelector("[aria-label='Connect Outlook']");
    const continueBtn = [...dialog!.querySelectorAll("button")].find((node) => node.textContent?.startsWith("Continue to Outlook"));
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { continueBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(connected).toEqual([]);
  });

  it("does not treat a Google client ID as enough for Outlook", async () => {
    const connected = stubDesk({ items: [view({ connectorId: "outlook" })] });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.googleClientId = "123456789-abc.apps.googleusercontent.com";
    settings.microsoftClientId = "123456789-abc.apps.googleusercontent.com";
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    const connect = [...document.querySelectorAll("button")].find((node) => node.textContent === "Connect");
    await act(async () => { connect?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const dialog = document.querySelector("[aria-label='Connect Outlook']");
    expect(dialog?.textContent).toContain("Application (client) ID");
    expect(dialog?.textContent).not.toContain("Google rejected the redirect URI");
    const continueBtn = [...dialog!.querySelectorAll("button")].find((node) => node.textContent?.startsWith("Continue to Outlook"));
    expect((continueBtn as HTMLButtonElement).disabled).toBe(true);
    expect(connected).toEqual([]);
  });

  it("shows a Microsoft redirect error on Outlook instead of the Google helper", async () => {
    stubDesk({
      items: [view({ connectorId: "outlook" })],
      connect: async () => {
        throw new Error("Microsoft rejected the redirect URI (AADSTS50011). Elevate OS sends http://localhost:<port>/callback. In Azure → App registration → Authentication → Mobile and desktop applications, add http://localhost and http://localhost/callback (no trailing slash). Turn on Allow public client flows.");
      },
    });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.microsoftClientId = "11111111-1111-1111-1111-111111111111";
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    const connect = [...document.querySelectorAll("button")].find((node) => node.textContent === "Connect");
    await act(async () => { connect?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const continueBtn = [...document.querySelectorAll("button")].find((node) => node.textContent === "Continue to Outlook");
    await act(async () => { continueBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    const dialog = document.querySelector("[aria-label='Connect Outlook']");
    expect(dialog?.querySelector("[role='alert']")?.textContent).toMatch(/AADSTS50011|http:\/\/localhost/);
    expect(dialog?.querySelector("[role='alert']")?.textContent).not.toMatch(/Google rejected/);
    expect(dialog?.querySelector("[role='alert']")?.textContent).not.toMatch(/127\.0\.0\.1/);
  });

  it("asks for an API key in the GitHub sheet instead of silently continuing", async () => {
    const saved: string[] = [];
    stubDesk({
      items: [view({ connectorId: "github" })],
      saveKey: async (id, secret) => {
        saved.push(`${id}:${secret}`);
        return true;
      },
    });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    const connect = [...document.querySelectorAll("button")].find((node) => node.textContent === "Connect");
    await act(async () => { connect?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const continueBtn = [...document.querySelectorAll("button")].find((node) => node.textContent === "Continue to GitHub");
    await act(async () => { continueBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(saved).toEqual([]);
    expect(document.querySelector("[role='alert']")?.textContent).toContain("Paste an API key");
  });

  it("saves the Desktop client secret from the downloaded JSON", async () => {
    const patches: Partial<ReturnType<typeof defaultSettings>>[] = [];
    stubDesk({ items: [view({ connectorId: "gmail" })] });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    await render(<ConnectorsPage settings={settings} save={async (patch) => { patches.push(patch); }} />);
    const idField = document.querySelector<HTMLInputElement>('[aria-label="Google client ID"]');
    const json = '{"installed":{"client_id":"123456789-abc.apps.googleusercontent.com","client_secret":"GOCSPX-desktopsecret"}}';
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      set?.call(idField, json);
      idField?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const saveBtn = [...document.querySelectorAll("button")].find((node) => node.textContent === "Save client IDs");
    await act(async () => { saveBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(patches.some((patch) => patch.googleClientId === "123456789-abc.apps.googleusercontent.com" && patch.googleClientSecret === "GOCSPX-desktopsecret")).toBe(true);
  });
});
