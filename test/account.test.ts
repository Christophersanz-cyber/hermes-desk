import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AccountStore } from "../src/hermes/account-store";
import { authFromStatus, authPresence } from "../src/hermes/auth-presence";
import { createDesk } from "../src/hermes/service";
import { assertHermesArgs } from "../src/hermes/guard";
import type { Runner } from "../src/hermes/runner";
import { ollamaModelName } from "../src/shared/profile";

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-desk-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(home, "profiles", "front-desk"), { recursive: true });
  mkdirSync(path.join(home, "profiles", "mail"), { recursive: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(home, "profiles", "front-desk", "SOUL.md"), "desk\n");
  writeFileSync(path.join(home, "profiles", "mail", "SOUL.md"), "mail-soul\n");
  writeFileSync(path.join(home, "profiles", "mail", "config.yaml"), "model:\n  provider: nous\n");
  return { home, data };
}

describe("account and connections", () => {
  it("saves a display name without storing a raw token", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-profile-"));
    const store = new AccountStore(dir);
    const saved = store.save({ displayName: "Christopher", avatar: "#116dd2" }, "windows");
    expect(saved.displayName).toBe("Christopher");
    expect(readFileSync(path.join(dir, "profile.json"), "utf8")).toContain("Christopher");
    expect(() => store.save({ displayName: "Christopher", avatar: "data:image/svg+xml;base64,aaaa" }, "windows")).toThrow(/cannot be saved/);
  });

  it("reports which providers have a credential and does not return the secret", () => {
    const { home } = tempHome();
    const secret = "nous-secret-value-should-stay-on-disk";
    writeFileSync(path.join(home, "auth.json"), JSON.stringify({ nous: { api_key: secret }, "openai-codex": { access_token: "" } }));
    const presence = authPresence(home);
    expect(presence).toEqual({ nous: "signed-in", chatgpt: "not-found" });
    expect(JSON.stringify(presence).includes(secret)).toBe(false);
    expect(authFromStatus("Nous credential: logged in\nChatGPT not authenticated\n").nous).toBe(true);
    expect(authFromStatus("ChatGPT not authenticated").chatgpt).toBe(false);
  });

  it("opts one bot into Ollama and keeps the mail profile untouched", async () => {
    const { home, data } = tempHome();
    const calls: string[][] = [];
    const runner: Runner = {
      async run(args) {
        assertHermesArgs(args);
        calls.push([...args]);
        return { code: 0, stdout: "ok", stderr: "" };
      },
    };
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner });
    await desk.setModel("front-desk", "ollama", "llama3.2");
    expect(calls.some((args) => args.join(" ").includes("model.provider ollama"))).toBe(true);
    expect(calls.some((args) => args.includes("http://127.0.0.1:11434/v1"))).toBe(true);
    await expect(desk.setModel("mail", "ollama", "llama3.2")).rejects.toThrow(/read-only/);
    desk.setAppearance("mail", { displayName: "Inbox", title: "Mail", avatar: "#116dd2" });
    expect(readFileSync(path.join(home, "profiles", "mail", "SOUL.md"), "utf8")).toBe("mail-soul\n");
    expect(readFileSync(path.join(home, "profiles", "mail", "config.yaml"), "utf8")).toContain("nous");
    expect(desk.listBots().find((bot) => bot.slug === "mail")?.displayName).toBe("Inbox");
    expect(ollamaModelName("llama3.2")).toBe(true);
    expect(ollamaModelName("../etc/passwd")).toBe(false);
  });
});
