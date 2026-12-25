import { BaseWindow, session, WebContentsView, shell, type WebContents } from "electron";
import { IMAGINATION_TOOL_ID } from "../shared/imagination";
import { imaginationPackFix } from "../shared/imagination-pack";
import { navigationAllowed, oauthRedirectPolicy, SIGN_IN_REDIRECT_MESSAGE, toolPopupAllowed, toolSessionPartition, type ToolSpec } from "../shared/tools";

const views = new Map<string, WebContentsView>();
const specs = new Map<string, ToolSpec>();
const guarded = new WeakSet<WebContents>();

function showSignInHold(contents: WebContents): void {
  const script = `(() => {
    const id = "mybot-signin-hold";
    const text = ${JSON.stringify(SIGN_IN_REDIRECT_MESSAGE)};
    let node = document.getElementById(id);
    if (!node) {
      node = document.createElement("div");
      node.id = id;
      node.setAttribute("role", "alert");
      node.style.cssText = "position:fixed;z-index:2147483647;left:16px;right:16px;top:16px;padding:12px 14px;border-radius:12px;background:#1f1f1f;color:#f5f5f5;font:600 14px/1.4 Segoe UI,sans-serif";
      (document.body || document.documentElement).appendChild(node);
    }
    node.textContent = text;
  })()`;
  void contents.executeJavaScript(script, true).catch(() => undefined);
}

function partitionFor(id: string): string {
  return toolSessionPartition(id);
}

function preferences(id: string) {
  return {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    partition: partitionFor(id),
    spellcheck: false,
  };
}

function attachGuards(contents: WebContents, id: string): void {
  if (guarded.has(contents)) return;
  guarded.add(contents);
  const allow = (url: string) => {
    const tool = specs.get(id);
    if (!tool) return false;
    return navigationAllowed(url, tool.hosts, tool.openAllHttps);
  };
  contents.setWindowOpenHandler(({ url }) => {
    const tool = specs.get(id);
    const popupOk = Boolean(tool) && toolPopupAllowed(url, tool?.hosts ?? [], tool?.openAllHttps === true);
    if (!popupOk) {
      if (url.startsWith("https:")) void shell.openExternal(url);
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        autoHideMenuBar: true,
        title: tool?.name ?? "Elevate OS",
        webPreferences: preferences(id),
      },
    };
  });
  const block = (url: string) => {
    if (allow(url)) return false;
    if (url.startsWith("https:")) void shell.openExternal(url);
    return true;
  };
  contents.on("will-navigate", (event, url) => {
    if (block(url)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    const tool = specs.get(id);
    const target = event.url || url;
    const decision = tool ? oauthRedirectPolicy(target, tool.hosts, tool.openAllHttps) : "hold";
    if (decision === "allow") return;
    event.preventDefault();
    if (event.isMainFrame !== false) showSignInHold(contents);
  });
  contents.on("did-create-window", (popup) => {
    attachGuards(popup.webContents, id);
  });
  if (id === IMAGINATION_TOOL_ID) attachPackFix(contents);
}

function attachPackFix(contents: WebContents): void {
  const { css, script } = imaginationPackFix();
  let painted = false;
  const run = () => {
    if (!painted) {
      painted = true;
      void contents.insertCSS(css).catch(() => { painted = false; });
    }
    void contents.executeJavaScript(script, true).catch(() => undefined);
  };
  contents.on("did-finish-load", run);
  contents.on("did-navigate-in-page", run);
  contents.on("dom-ready", run);
}

export type ToolBounds = { x: number; y: number; width: number; height: number };

let shown: { id: string; bounds: ToolBounds } | null = null;

export function shownTool(): { view: WebContentsView; bounds: ToolBounds } | null {
  if (!shown) return null;
  const view = views.get(shown.id);
  if (!view || view.webContents.isDestroyed()) return null;
  return { view, bounds: shown.bounds };
}

export function rememberTool(tool: ToolSpec): void {
  specs.set(tool.id, tool);
}

export function showToolView(win: BaseWindow, tool: ToolSpec, bounds: ToolBounds): void {
  specs.set(tool.id, tool);
  let view = views.get(tool.id);
  if (!view || view.webContents.isDestroyed()) {
    view = new WebContentsView({ webPreferences: preferences(tool.id) });
    view.setBackgroundColor("#121212");
    attachGuards(view.webContents, tool.id);
    views.set(tool.id, view);
    void view.webContents.loadURL(tool.url);
  }
  for (const [id, other] of views) {
    if (id === tool.id) continue;
    try { win.contentView.removeChildView(other); } catch { /* already detached */ }
  }
  try { win.contentView.removeChildView(view); } catch { /* not attached yet */ }
  win.contentView.addChildView(view);
  const width = Math.max(0, Math.round(bounds.width));
  const height = Math.max(0, Math.round(bounds.height));
  const placed = {
    x: Math.max(0, Math.round(bounds.x)),
    y: Math.max(0, Math.round(bounds.y)),
    width,
    height,
  };
  view.setBounds(placed);
  view.setVisible(width > 0 && height > 0);
  shown = { id: tool.id, bounds: placed };
}

export function hideToolViews(win: BaseWindow): void {
  shown = null;
  for (const view of views.values()) {
    try { view.setVisible(false); } catch { /* destroyed */ }
    try { win.contentView.removeChildView(view); } catch { /* already detached */ }
  }
}

export function commandTool(id: string, command: "back" | "forward" | "reload" | "external" | "home"): void {
  const view = views.get(id);
  const tool = specs.get(id);
  if (!view || view.webContents.isDestroyed() || !tool) return;
  const contents = view.webContents;
  if (command === "back" && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
  if (command === "forward" && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
  if (command === "reload") contents.reload();
  if (command === "home") void contents.loadURL(tool.url);
  if (command === "external") {
    const url = contents.getURL() || tool.url;
    if (url.startsWith("https:")) void shell.openExternal(url);
  }
}

export async function resetToolSession(id: string): Promise<void> {
  const tool = specs.get(id);
  const ses = session.fromPartition(partitionFor(id));
  await ses.clearStorageData();
  await ses.clearCache();
  const view = views.get(id);
  if (tool && view && !view.webContents.isDestroyed()) void view.webContents.loadURL(tool.url);
}

export function dropToolView(win: BaseWindow, id: string): void {
  const view = views.get(id);
  views.delete(id);
  specs.delete(id);
  if (!view) return;
  try { win.contentView.removeChildView(view); } catch { /* already detached */ }
  if (!view.webContents.isDestroyed()) view.webContents.close();
  if (shown?.id === id) shown = null;
}
