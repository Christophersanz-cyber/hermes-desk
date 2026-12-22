import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import {
  brainForHermesProvider,
  hermesFallbackEntries,
  hermesFallbackText,
  OLLAMA_BASE_URL,
  subscriptionLogins,
  syncHermesFallback,
} from "../src/hermes/fallback-config";
import { DEFAULT_FALLBACK, DEFAULT_FALLBACK_ORDER } from "../src/shared/fallback";

const PAID = new Set(["openai", "openai-api", "openrouter", "xai", "anthropic-api", "gemini", "deepseek"]);

function home() {
  const root = mkdtempSync(path.join(os.tmpdir(), "hermes-fb-"));
  mkdirSync(path.join(root, "profiles"), { recursive: true });
  return root;
}

function profile(root: string, slug: string, config: string, auth?: unknown) {
  const dir = path.join(root, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "config.yaml"), config);
  if (auth) writeFileSync(path.join(dir, "auth.json"), JSON.stringify(auth));
  return dir;
}

const SECRET = "sk-ant-oat01-SECRET-VALUE";
const AUTH = {
  providers: { "openai-codex": { tokens: { access_token: SECRET } }, nous: { access_token: SECRET } },
  credential_pool: {
    anthropic: [{ id: "a", auth_type: "oauth", access_token: SECRET }],
    openrouter: [{ id: "b", auth_type: "api_key", access_token: SECRET }],
    xai: [{ id: "c", auth_type: "api_key", access_token: SECRET }],
  },
};

describe("subscription logins", () => {
  it("counts OAuth logins only and never returns a token", () => {
    const root = home();
    const dir = profile(root, "space", "model:\n  provider: anthropic\n  default: claude-opus-4-6\n", AUTH);
    const logins = subscriptionLogins([path.join(dir, "auth.json")]);
    expect([...logins].sort()).toEqual(["anthropic", "nous", "openai-codex"]);
    expect(JSON.stringify([...logins])).not.toContain(SECRET);
  });

  it("ignores an Anthropic API key in the pool", () => {
    const root = home();
    const dir = profile(root, "space", "model: x\n", { credential_pool: { anthropic: [{ auth_type: "api_key", access_token: SECRET }] } });
    expect(subscriptionLogins([path.join(dir, "auth.json")]).has("anthropic")).toBe(false);
  });
});

describe("Hermes fallback entries", () => {
  it("follows the order, skips the primary provider and anything not signed in, and adds local Ollama", () => {
    const entries = hermesFallbackEntries({
      order: ["chatgpt", "claude", "grok", "nous", "ollama"],
      primaryProvider: "anthropic",
      logins: new Set(["anthropic", "openai-codex", "nous"]),
      models: { nous: "Hermes-4-405B" },
      claudeModel: "claude-sonnet-4-6",
      ollamaModel: "llama3.2:3b",
    });
    expect(entries).toEqual([
      { provider: "openai-codex", model: "gpt-5.5" },
      { provider: "nous", model: "Hermes-4-405B" },
      { provider: "custom", model: "llama3.2:3b", base_url: OLLAMA_BASE_URL },
    ]);
  });

  it("never lists a paid API provider", () => {
    const entries = hermesFallbackEntries({
      order: DEFAULT_FALLBACK_ORDER,
      primaryProvider: "openai-codex",
      logins: new Set(["openrouter", "xai", "openai", "anthropic", "xai-oauth", "nous", "openai-codex"]),
      models: {},
      claudeModel: "claude-sonnet-4-6",
      ollamaModel: null,
    });
    // Nous has no known model in this home, so it is left out rather than guessed.
    expect(entries.map((e) => e.provider)).toEqual(["anthropic", "xai-oauth"]);
    expect(entries.some((e) => PAID.has(e.provider))).toBe(false);
    expect(entries.some((e) => e.base_url && e.base_url !== OLLAMA_BASE_URL)).toBe(false);
  });
});

describe("syncHermesFallback", () => {
  it("writes fallback_providers with a note, removes the legacy fallback_model, keeps a backup, and skips mail", () => {
    const root = home();
    const space = profile(root, "space", "# keep me\nmodel:\n  provider: openai-codex\n  default: gpt-5.5\nfallback_model:\n  provider: openrouter\n  model: anthropic/claude-sonnet\nagent:\n  max_turns: 40\n", AUTH);
    const mail = profile(root, "mail", "model:\n  provider: openai-codex\n  default: gpt-5.5\n", AUTH);
    const mailBefore = readFileSync(path.join(mail, "config.yaml"), "utf8");
    const rows = syncHermesFallback({ hermesHome: root, fallback: DEFAULT_FALLBACK, claudeModel: "claude-sonnet-4-6", ollamaModel: null });
    const text = readFileSync(path.join(space, "config.yaml"), "utf8");
    const parsed = parse(text) as Record<string, unknown>;
    expect(parsed.fallback_providers).toEqual([{ provider: "anthropic", model: "claude-sonnet-4-6" }]);
    expect(parsed.fallback_model).toBeUndefined();
    expect(text).toContain("Written by Elevate OS: subscription and free brains only, never a paid API key.");
    expect(text).toContain("# keep me");
    expect((parsed.agent as { max_turns: number }).max_turns).toBe(40);
    expect(text).not.toContain(SECRET);
    expect(existsSync(path.join(space, ".hermes-desk-backups"))).toBe(true);
    expect(readFileSync(path.join(mail, "config.yaml"), "utf8")).toBe(mailBefore);
    expect(rows.find((row) => row.slug === "mail")?.skipped).toMatch(/read-only/);
    expect(rows.find((row) => row.slug === "space")?.written).toBe(true);
  });

  it("does not rewrite an unchanged file and writes an empty list when fallback is off", () => {
    const root = home();
    const space = profile(root, "space", "model:\n  provider: openai-codex\n  default: gpt-5.5\n", AUTH);
    syncHermesFallback({ hermesHome: root, fallback: DEFAULT_FALLBACK, claudeModel: "claude-sonnet-4-6", ollamaModel: null });
    const second = syncHermesFallback({ hermesHome: root, fallback: DEFAULT_FALLBACK, claudeModel: "claude-sonnet-4-6", ollamaModel: null });
    expect(second.find((row) => row.slug === "space")?.written).toBe(false);
    syncHermesFallback({ hermesHome: root, fallback: { ...DEFAULT_FALLBACK, enabled: false }, claudeModel: "claude-sonnet-4-6", ollamaModel: null });
    expect((parse(readFileSync(path.join(space, "config.yaml"), "utf8")) as { fallback_providers: unknown[] }).fallback_providers).toEqual([]);
  });

  it("leaves a profile alone when there is nothing to add, and skips broken YAML", () => {
    const root = home();
    const plain = profile(root, "plain", "model:\n  provider: openai-codex\n  default: gpt-5.5\n");
    const broken = profile(root, "broken", "model: [unclosed\n", AUTH);
    const rows = syncHermesFallback({ hermesHome: root, fallback: DEFAULT_FALLBACK, claudeModel: "claude-sonnet-4-6", ollamaModel: null });
    expect(readFileSync(path.join(plain, "config.yaml"), "utf8")).not.toContain("fallback_providers");
    expect(rows.find((row) => row.slug === "broken")?.skipped).toMatch(/could not be read/);
    expect(readFileSync(path.join(broken, "config.yaml"), "utf8")).toBe("model: [unclosed\n");
    expect(readdirSync(plain)).not.toContain(".hermes-desk-backups");
  });
});

describe("Hermes fallback notices", () => {
  it("turns Hermes's notice into brain names", () => {
    expect(hermesFallbackText("⚠️ Model fallback: claude-opus-4-6 via anthropic could not respond (rate limit 429); using gpt-5.5 via openai-codex.")).toBe("Claude hit its limit. Switched to ChatGPT (gpt-5.5).");
    expect(hermesFallbackText("⚠️ Model fallback: gpt-5.5 via openai-codex could not respond (401 unauthorized); using llama3.2 via custom.")).toBe("ChatGPT is signed out. Switched to custom (llama3.2).");
    expect(hermesFallbackText("⚠️ Model fallback: claude-opus-4-6 via anthropic could not respond (403 forbidden); using gpt-5.5 via openai-codex.")).toBe("Claude could not answer. Switched to ChatGPT (gpt-5.5).");
    expect(hermesFallbackText("⚠️ Model fallback: claude-opus-4-6 via anthropic could not respond (permission denied while designing a fix); using gpt-5.5 via openai-codex.")).toBe("Claude could not answer. Switched to ChatGPT (gpt-5.5).");
    expect(hermesFallbackText("Model fallback: something new")).toBe("Hermes switched models: something new");
    expect(brainForHermesProvider("custom", OLLAMA_BASE_URL)).toBe("ollama");
    expect(brainForHermesProvider("openrouter")).toBeNull();
  });
});
