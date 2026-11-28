import { describe, expect, it } from "vitest";
import { callConnector } from "../src/hermes/connector-api";
import { authorizeUrl, googleOAuthServer } from "../src/hermes/oauth-flow";
import { signInConnector } from "../src/main/oauth-session";
import { connectorCredentialTarget, pickConnectorAccount } from "../src/shared/connectors";
import { findDesktopApp, tileOpensDesktop } from "../src/shared/desktop-app";
import { readWslMemory, wslConfigWithMemory } from "../src/shared/wsl-memory";
import { defaultToolsDocument, saveToolDraft } from "../src/shared/tools";
import { ToolCatalog } from "../src/hermes/tool-store";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("real connectors", () => {
  it("fails OAuth immediately when the client ID or browser is missing", async () => {
    await expect(signInConnector({
      clientId: "",
      scopes: ["email"],
      server: googleOAuthServer(),
      openBrowser: () => undefined,
    })).rejects.toThrow(/client ID/);
    await expect(signInConnector({
      clientId: "123456789-abc.apps.googleusercontent.com",
      scopes: ["email"],
      server: googleOAuthServer(),
      openBrowser: async () => {
        throw new Error("The browser did not open.");
      },
    })).rejects.toThrow(/browser did not open/);
  });

  it("asks Google for the least Gmail scopes and a PKCE challenge", () => {
    const url = new URL(authorizeUrl(
      googleOAuthServer(),
      "desktop-client",
      "http://127.0.0.1:9/callback",
      "challenge",
      "state",
      "openid email https://www.googleapis.com/auth/gmail.readonly",
      { access_type: "offline", prompt: "consent" },
    ));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toContain("gmail.readonly");
    expect(url.searchParams.get("client_secret")).toBeNull();
  });

  it("names the Credential Manager target per account", () => {
    expect(connectorCredentialTarget("gmail")).toBe("My Bot connector gmail");
    expect(connectorCredentialTarget("gmail-2")).toBe("My Bot connector gmail-2");
  });

  it("asks which account when several are connected and none is the default", () => {
    const picked = pickConnectorAccount([
      { id: "gmail", label: "Home", identity: "home@example.com", preferred: false },
      { id: "gmail-2", label: "Work Gmail", identity: "work@example.com", preferred: false },
    ], "");
    expect("ask" in picked).toBe(true);
    const named = pickConnectorAccount([
      { id: "gmail", label: "Home", identity: "home@example.com", preferred: false },
      { id: "gmail-2", label: "Work Gmail", identity: "work@example.com", preferred: true },
    ], "");
    expect(named).toEqual({ id: "gmail-2" });
  });

  it("reads one Gmail message from the real Gmail URL", async () => {
    const calls: string[] = [];
    const text = await callConnector({
      connectorId: "gmail",
      action: "test",
      input: "",
      token: "token-value",
      fetchImpl: async (url, init) => {
        calls.push(String(url));
        expect((init?.headers as Headers).get("authorization")).toBe("Bearer token-value");
        if (String(url).includes("/messages?")) return json({ messages: [{ id: "m1" }] });
        return json({ payload: { headers: [{ name: "Subject", value: "Hello" }, { name: "From", value: "sam@example.com" }] } });
      },
    });
    expect(calls[0]).toContain("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    expect(text).toContain("Hello");
    expect(text).not.toContain("token-value");
  });

  it("adds a Gmail label by name", async () => {
    const calls: string[] = [];
    const text = await callConnector({
      connectorId: "gmail",
      action: "labels",
      input: "id: m1\nfolder: Work",
      token: "token-value",
      fetchImpl: async (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (String(url).endsWith("/labels")) return json({ labels: [{ id: "Label_1", name: "Work" }] });
        return json({ id: "m1" });
      },
    });
    expect(calls.some((item) => item.startsWith("POST") && item.includes("/messages/m1/modify"))).toBe(true);
    expect(text).toContain("Work");
    expect(text).not.toContain("token-value");
  });

  it("lists GitHub repositories", async () => {
    const text = await callConnector({
      connectorId: "github",
      action: "repos",
      input: "",
      token: "ghp_secret",
      fetchImpl: async () => json([{ full_name: "chris/hermes-desk" }]),
    });
    expect(text).toContain("chris/hermes-desk");
    expect(text).not.toContain("ghp_secret");
  });
});

describe("tool icon and pin", () => {
  it("saves an uploaded icon and an unpin for Your Imagination", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tool-icon-"));
    const catalog = new ToolCatalog(dir);
    const saved = catalog.save({
      id: "your-imagination",
      name: "Your Imagination",
      url: "http://127.0.0.1:7860",
      iconData: PNG,
      pinned: false,
    });
    expect(saved.pinned).toBe(false);
    expect(saved.iconData).toContain("data:image/png");
    expect(saved.url).toBe("http://127.0.0.1:7860/");
    const bytes = readFileSync(catalog.iconFile("your-imagination"));
    expect(bytes[0]).toBe(0x89);
    const again = new ToolCatalog(dir);
    expect(again.find("your-imagination")).toMatchObject({ pinned: false });
    expect(again.find("your-imagination")?.iconData).toContain("data:image/png");
    const unpinned = saveToolDraft(defaultToolsDocument(), { id: "cursor", pinned: false });
    expect("tool" in unpinned && unpinned.tool.pinned).toBe(false);
  });
});

describe("desktop apps", () => {
  it("finds Cursor.exe under the local programs folder", () => {
    expect(tileOpensDesktop("cursor")).toBe(false);
    expect(tileOpensDesktop("claude")).toBe(false);
    const file = findDesktopApp("cursor", (candidate) => candidate.endsWith("\\Programs\\cursor\\Cursor.exe"), {
      LOCALAPPDATA: "C:\\Users\\chris\\AppData\\Local",
    });
    expect(file).toBe("C:\\Users\\chris\\AppData\\Local\\Programs\\cursor\\Cursor.exe");
  });
});

describe("wsl memory", () => {
  it("warns under 24 GB and writes memory and swap without dropping other lines", () => {
    const report = readWslMemory("[wsl2]\nmemory=8GB\nswap=2GB\n");
    expect(report.low).toBe(true);
    expect(report.totalGb).toBe(10);
    const next = wslConfigWithMemory("[wsl2]\nlocalhostForwarding=true\n", "16GB", "16GB");
    expect(next).toContain("localhostForwarding=true");
    expect(next).toContain("memory=16GB");
    expect(next).toContain("swap=16GB");
    expect(readWslMemory(next).low).toBe(false);
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}
