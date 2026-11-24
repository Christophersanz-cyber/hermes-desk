import { BaseWindow, WebContentsView, shell, type WebContents } from "electron";
import { navigationAllowed, type ToolSpec } from "../shared/tools";

const views = new Map<string, WebContentsView>();

function partitionFor(id: string): string {
  return `persist:mybot-${id}`;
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

function attachGuards(contents: WebContents, tool: ToolSpec): void {
  const allow = (url: string) => navigationAllowed(url, tool.hosts);
  contents.setWindowOpenHandler(({ url }) => {
    if (!allow(url)) {
      if (url.startsWith("https:")) void shell.openExternal(url);
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        autoHideMenuBar: true,
        title: tool.name,
        webPreferences: preferences(tool.id),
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
    if (block(url)) event.preventDefault();
  });
  contents.on("did-create-window", (popup) => {
    attachGuards(popup.webContents, tool);
  });
}

export type ToolBounds = { x: number; y: number; width: number; height: number };

let shown: { id: string; bounds: ToolBounds } | null = null;

export function shownTool(): { view: WebContentsView; bounds: ToolBounds } | null {
  if (!shown) return null;
  const view = views.get(shown.id);
  if (!view || view.webContents.isDestroyed()) return null;
  return { view, bounds: shown.bounds };
}

export function showToolView(win: BaseWindow, tool: ToolSpec, bounds: ToolBounds): void {
  let view = views.get(tool.id);
  if (!view || view.webContents.isDestroyed()) {
    view = new WebContentsView({ webPreferences: preferences(tool.id) });
    view.setBackgroundColor("#1b1c1f");
    attachGuards(view.webContents, tool);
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
    try { win.contentView.removeChildView(view); } catch { /* already detached */ }
  }
}

export function commandTool(id: string, command: "back" | "forward" | "reload" | "external"): void {
  const view = views.get(id);
  if (!view || view.webContents.isDestroyed()) return;
  const contents = view.webContents;
  if (command === "back" && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
  if (command === "forward" && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
  if (command === "reload") contents.reload();
  if (command === "external") {
    const url = contents.getURL();
    if (url.startsWith("https:")) void shell.openExternal(url);
  }
}
