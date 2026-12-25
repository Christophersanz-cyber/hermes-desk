import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ToolCatalog } from "../src/hermes/tool-store";
import {
  BUILTIN_TOOLS,
  DASHBOARD_TOOL_IDS,
  defaultToolsDocument,
  hideOrRemoveTool,
  restoreHiddenTool,
  navigationAllowed,
  oauthRedirectPolicy,
  toolPopupAllowed,
  onSideRail,
  RAIL_TOOL_IDS,
  SIGN_IN_REDIRECT_MESSAGE,
  normalizeCustomTool,
  resolveTools,
  restoreDefaultTools,
  saveToolDraft,
  toolSessionPartition,
} from "../src/shared/tools";

describe("tool navigation", () => {
  const cursor = BUILTIN_TOOLS.find((tool) => tool.id === "cursor");
  if (!cursor) throw new Error("missing cursor");

  it("keeps the built-in tools on their real addresses", () => {
    expect(BUILTIN_TOOLS.map((tool) => [tool.id, tool.url])).toEqual([
      ["cursor", "https://cursor.com/agents"],
      ["claude", "https://claude.ai"],
      ["chatgpt", "https://chatgpt.com"],
      ["grok", "https://grok.com"],
      ["supabase", "https://supabase.com/dashboard"],
      ["vercel", "https://vercel.com/dashboard"],
      ["resend", "https://resend.com/emails"],
      ["tailscale", "https://login.tailscale.com/admin"],
      ["nous", "https://portal.nousresearch.com"],
      ["ollama", "https://ollama.com/download"],
      ["your-imagination", "http://127.0.0.1:7860"],
      ["t3code", "http://127.0.0.1"],
    ]);
  });

  it("allows the tool and sign-in hosts, and nothing else", () => {
    expect(navigationAllowed("https://cursor.com/agents", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://authenticator.cursor.sh/login", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://accounts.google.com/o/oauth2/v2/auth", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://login.microsoftonline.com/common", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://github.com/login", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://evil.com", cursor.hosts)).toBe(false);
    expect(navigationAllowed("https://cursor.com.evil.com", cursor.hosts)).toBe(false);
    expect(navigationAllowed("http://cursor.com/agents", cursor.hosts)).toBe(false);
    expect(navigationAllowed("file:///etc/passwd", cursor.hosts)).toBe(false);
    expect(navigationAllowed("https://user:pass@cursor.com", cursor.hosts)).toBe(false);
    expect(navigationAllowed("https://auth.privy.io/api/v1/oauth/callback?code=x&state=y", ["nousresearch.com"])).toBe(true);
    expect(navigationAllowed("https://privy.nousresearch.com/", ["nousresearch.com"])).toBe(true);
    expect(navigationAllowed("https://privy.io.evil.com/callback", ["nousresearch.com"])).toBe(false);
    expect(oauthRedirectPolicy("https://auth.privy.io/api/v1/oauth/callback?code=x&state=y", ["nousresearch.com"])).toBe("allow");
    expect(oauthRedirectPolicy("https://evil.example/oauth/callback?code=x&state=y", ["nousresearch.com"])).toBe("hold");
    expect(SIGN_IN_REDIRECT_MESSAGE).toContain("email code");
    expect(SIGN_IN_REDIRECT_MESSAGE).toContain("Open links from other domains in this view");
  });

  it("keeps Grok sign-in and standard identity providers in the tile", () => {
    const grok = BUILTIN_TOOLS.find((tool) => tool.id === "grok");
    if (!grok) throw new Error("missing grok");
    const allowed = [
      "https://accounts.x.ai/sign-in?redirect=grok-com",
      "https://accounts.google.com/o/oauth2/v2/auth",
      "https://x.com/i/oauth2/authorize",
      "https://appleid.apple.com/auth/authorize",
      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
      "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/",
      "https://github.com/login/oauth/authorize",
      "https://oauth2.googleapis.com/",
      "https://login.windows.net/common",
      "https://login.microsoftonline.com/",
      "https://newassets.hcaptcha.com/captcha/",
      "https://www.google.com/recaptcha/api2/anchor",
      "https://www.recaptcha.net/recaptcha/api2/anchor",
    ];
    for (const url of allowed) {
      expect(navigationAllowed(url, grok.hosts, false), url).toBe(true);
      expect(oauthRedirectPolicy(url, grok.hosts, false), url).toBe("allow");
    }
    expect(navigationAllowed("https://grok.com/", grok.hosts, false)).toBe(true);
    expect(navigationAllowed("https://example.com/", grok.hosts, false)).toBe(false);
    expect(navigationAllowed("https://news.example.net/world", grok.hosts, false)).toBe(false);
    expect(navigationAllowed("https://example.com/", grok.hosts, true)).toBe(true);
    expect(navigationAllowed("https://github.com/", grok.hosts, false)).toBe(false);
    expect(navigationAllowed("https://abcd.supabase.co/auth/v1/authorize", grok.hosts, false)).toBe(true);
    expect(navigationAllowed("https://abcd.supabase.co/rest/v1/notes", grok.hosts, false)).toBe(false);
    expect(navigationAllowed("https://www.google.com/", grok.hosts, false)).toBe(false);
    expect(toolPopupAllowed("about:blank", grok.hosts, false)).toBe(true);
    expect(toolPopupAllowed("https://accounts.google.com/o/oauth2/v2/auth", grok.hosts, false)).toBe(true);
    expect(toolPopupAllowed("https://example.com/", grok.hosts, false)).toBe(false);
  });

  it("rejects a custom tool that is not https", () => {
    expect(normalizeCustomTool({ name: "Local", url: "http://127.0.0.1:3000", icon: "L" })?.url).toBe("http://127.0.0.1:3000/");
    expect(normalizeCustomTool({ name: "Remote", url: "http://example.com", icon: "R" })).toBeNull();
    expect(normalizeCustomTool({ name: "Lan", url: "https://10.0.0.5/admin", icon: "L" })).toBeNull();
    expect(normalizeCustomTool({ name: "Script", url: "javascript:alert(1)", icon: "S" })).toBeNull();
    const tool = normalizeCustomTool({ name: "Notes", url: "https://notes.example.com/app", icon: "N" });
    expect(tool?.hosts).toEqual(["notes.example.com"]);
    expect(tool && navigationAllowed("https://accounts.google.com/", tool.hosts)).toBe(true);
    expect(tool && navigationAllowed("https://elsewhere.test", tool.hosts)).toBe(false);
    expect(navigationAllowed("https://elsewhere.test", tool?.hosts ?? [], true)).toBe(true);
    expect(navigationAllowed("http://elsewhere.test", tool?.hosts ?? [], true)).toBe(false);
    expect(navigationAllowed("https://127.0.0.1/secret", tool?.hosts ?? [], true)).toBe(false);
    const imagination = BUILTIN_TOOLS.find((item) => item.id === "your-imagination");
    expect(imagination && navigationAllowed("http://127.0.0.1:7860/", imagination.hosts)).toBe(true);
    expect(imagination && navigationAllowed("http://127.0.0.1:7860/api/library", imagination.hosts)).toBe(true);
    expect(imagination && navigationAllowed("http://127.0.0.1:8188/", imagination.hosts)).toBe(false);
    expect(imagination && navigationAllowed("http://127.0.0.1:7861/", imagination.hosts)).toBe(false);
    expect(navigationAllowed("http://127.0.0.1:7860/", cursor.hosts)).toBe(false);
  });

  it("hides a built-in tool and keeps one you added", () => {
    let doc = defaultToolsDocument();
    const added = saveToolDraft(doc, { name: "Notes", url: "https://notes.example.com", pinned: true });
    if ("error" in added) throw new Error(added.error);
    doc = added.doc;
    const edited = saveToolDraft(doc, { id: "cursor", name: "Cursor desk", url: "https://cursor.com/agents" });
    if ("error" in edited) throw new Error(edited.error);
    doc = hideOrRemoveTool(edited.doc, "cursor");
    expect(resolveTools(doc).find((tool) => tool.id === "cursor")).toMatchObject({ name: "Cursor desk", hidden: true });
    doc = restoreDefaultTools(doc);
    const tools = resolveTools(doc);
    expect(tools.find((tool) => tool.id === "cursor")).toMatchObject({ name: "Cursor", hidden: false });
    expect(tools.some((tool) => tool.name === "Notes")).toBe(true);
  });

  it("hides Your Imagination until restore", () => {
    const hidden = hideOrRemoveTool(defaultToolsDocument(), "your-imagination");
    expect(resolveTools(hidden).find((tool) => tool.id === "your-imagination")).toMatchObject({ hidden: true });
    expect(resolveTools(hidden).filter((tool) => !tool.hidden && onSideRail(tool)).map((tool) => tool.id)).not.toContain("your-imagination");
    const shown = restoreHiddenTool(hidden, "your-imagination");
    expect(resolveTools(shown).find((tool) => tool.id === "your-imagination")).toMatchObject({ hidden: false });
  });

  it("stores the tool list in tools.json", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-tools-"));
    const catalog = new ToolCatalog(dir, {
      tools: [],
      pinnedTools: ["cursor", "claude", "chatgpt", "grok"],
    });
    expect(catalog.list().map((tool) => tool.id)).toContain("supabase");
    const notes = catalog.save({ name: "Notes", url: "https://notes.example.com/app", pinned: true });
    catalog.remove("supabase");
    const again = new ToolCatalog(dir);
    expect(again.find("supabase")?.hidden).toBe(true);
    expect(again.find(notes.id)?.url).toBe("https://notes.example.com/app");
    again.restoreDefaults();
    expect(again.find("supabase")?.hidden).toBe(false);
    expect(again.find(notes.id)?.name).toBe("Notes");
  });

  it("keeps dashboards off the side rail until they are pinned", () => {
    const tools = resolveTools(defaultToolsDocument());
    expect(tools.filter((tool) => onSideRail(tool)).map((tool) => tool.id)).toEqual([...RAIL_TOOL_IDS]);
    expect(DASHBOARD_TOOL_IDS.every((id) => !onSideRail(id))).toBe(true);
    expect(onSideRail("ollama")).toBe(false);
    expect(tools.filter((tool) => !onSideRail(tool)).map((tool) => tool.id)).toEqual([...DASHBOARD_TOOL_IDS, "ollama"]);
    for (const id of DASHBOARD_TOOL_IDS) {
      expect(tools.find((tool) => tool.id === id)?.pinned).toBe(false);
      expect(toolSessionPartition(id)).toBe(`persist:mybot-${id}`);
    }
    expect(toolSessionPartition("cursor")).toBe("persist:mybot-cursor");
    const hidden = hideOrRemoveTool(defaultToolsDocument(), "supabase");
    expect(resolveTools(hidden).find((tool) => tool.id === "supabase")).toMatchObject({
      url: "https://supabase.com/dashboard",
      hidden: true,
    });
  });

  it("persists a pinned dashboard on the side rail", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-dashboard-pin-"));
    const catalog = new ToolCatalog(dir);
    expect(onSideRail(catalog.find("supabase")!)).toBe(false);
    const pinned = catalog.save({ id: "supabase", pinned: true });
    expect(pinned.pinned).toBe(true);
    expect(onSideRail(pinned)).toBe(true);
    const again = new ToolCatalog(dir);
    expect(again.find("supabase")).toMatchObject({ pinned: true, hidden: false });
    expect(onSideRail(again.find("supabase")!)).toBe(true);
    const off = again.save({ id: "supabase", pinned: false });
    expect(off.pinned).toBe(false);
    expect(onSideRail(off)).toBe(false);
    expect(new ToolCatalog(dir).find("supabase")?.pinned).toBe(false);
  });
});
