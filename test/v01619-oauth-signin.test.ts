import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BUILTIN_TOOLS, navigationAllowed, oauthRedirectPolicy, toolPopupAllowed } from "../src/shared/tools";

const grok = BUILTIN_TOOLS.find((tool) => tool.id === "grok");
if (!grok) throw new Error("missing grok");

describe("v0.16.19 standard sign-in inside app tiles", () => {
  it("lets Grok finish Google, X, Apple, Microsoft, and Cloudflare sign-in with the cross-domain switch off", () => {
    const hops = [
      "https://accounts.x.ai/check-login?redirect=grok-com",
      "https://auth.x.ai/oauth2/authorize",
      "https://accounts.google.com/o/oauth2/v2/auth",
      "https://x.com/i/flow/login",
      "https://twitter.com/i/oauth2/authorize",
      "https://appleid.apple.com/auth/authorize",
      "https://idmsa.apple.com/appleauth/auth/signin",
      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
      "https://challenges.cloudflare.com/",
    ];
    for (const url of hops) {
      expect(navigationAllowed(url, grok.hosts, false), url).toBe(true);
      expect(oauthRedirectPolicy(url, grok.hosts, false), url).toBe("allow");
    }
    expect(navigationAllowed("https://grok.com/", grok.hosts, false)).toBe(true);
  });

  it("still holds ordinary third-party sites until Open links from other domains is on", () => {
    expect(navigationAllowed("https://example.com/", grok.hosts, false)).toBe(false);
    expect(oauthRedirectPolicy("https://example.com/", grok.hosts, false)).toBe("hold");
    expect(navigationAllowed("https://reuters.com/world", grok.hosts, false)).toBe(false);
    expect(navigationAllowed("https://example.com/", grok.hosts, true)).toBe(true);
    expect(navigationAllowed("https://reuters.com/world", grok.hosts, true)).toBe(true);
    expect(navigationAllowed("http://example.com/", grok.hosts, true)).toBe(false);
  });

  it("keeps OAuth popups in the tile session, including about:blank starters", () => {
    expect(toolPopupAllowed("about:blank", grok.hosts, false)).toBe(true);
    expect(toolPopupAllowed("https://accounts.x.ai/sign-in", grok.hosts, false)).toBe(true);
    expect(toolPopupAllowed("https://example.com/offer", grok.hosts, false)).toBe(false);
    const views = readFileSync(path.join(process.cwd(), "src/main/tool-views.ts"), "utf8");
    expect(views).toContain("toolPopupAllowed");
    expect(views).toContain("event.isMainFrame !== false");
    expect(views).toContain("oauthRedirectPolicy");
  });
});
