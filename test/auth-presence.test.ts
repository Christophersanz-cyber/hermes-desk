import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { authPresence } from "../src/hermes/auth-presence";
import { filingLogDirs } from "../src/hermes/mail-recap";

function homeWith(auth: unknown): string {
  const home = mkdtempSync(path.join(tmpdir(), "auth-presence-"));
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, "auth.json"), JSON.stringify(auth));
  return home;
}

// Shaped like a real Hermes 0.23.x auth.json, with every secret replaced.
const entry = { id: "x1", label: "fixture", auth_type: "oauth", priority: 0, source: "device_code", access_token: "FAKE-ACCESS", refresh_token: "FAKE-REFRESH", last_status: "ok", request_count: 3 };

describe("authPresence", () => {
  it("finds a ChatGPT/Codex login that only exists as a credential_pool list", () => {
    const home = homeWith({
      version: 1,
      providers: { nous: { access_token: "FAKE-NOUS" } },
      credential_pool: { "openai-codex": [entry], xai: [{ id: "x2", label: "fixture", secret_fingerprint: "abc" }] },
      active_provider: "nous",
    });
    expect(authPresence(home)).toEqual({ nous: "signed-in", chatgpt: "signed-in" });
  });

  it("does not count an empty pool or entries without any token string", () => {
    const home = homeWith({ credential_pool: { "openai-codex": [], nous: [{ id: "n", priority: 0, request_count: 2 }] } });
    expect(authPresence(home)).toEqual({ nous: "not-found", chatgpt: "not-found" });
  });

  it("still reads the plain object shape", () => {
    const home = homeWith({ providers: { "openai-codex": { access_token: "FAKE" } } });
    expect(authPresence(home)).toEqual({ nous: "not-found", chatgpt: "signed-in" });
  });
});

describe("filingLogDirs", () => {
  it("uses the given home and never a hard-coded user path", () => {
    const dirs = filingLogDirs({ USERPROFILE: "D:\\Someone" });
    expect(dirs).toHaveLength(1);
    expect(dirs[0].toLowerCase()).not.toContain("chris");
    expect(dirs[0]).toContain("hermes-mail");
    expect(dirs[0]).toContain("Someone");
  });

  it("adds LOCALAPPDATA hermes logs beside the Scripts path", () => {
    const dirs = filingLogDirs({ USERPROFILE: "D:\\Pat", LOCALAPPDATA: "E:\\Local" });
    expect(dirs.some((dir) => dir.includes("hermes-mail"))).toBe(true);
    expect(dirs.some((dir) => /hermes[/\\]logs/i.test(dir))).toBe(true);
    expect(dirs.join("\n").toLowerCase()).not.toContain("chris");
  });

  it("falls back to the OS home directory when the environment has none", () => {
    const dirs = filingLogDirs({});
    expect(dirs.length).toBeGreaterThanOrEqual(1);
    expect(dirs[0]).toContain("hermes-mail");
  });
});
