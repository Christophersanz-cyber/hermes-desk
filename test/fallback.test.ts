import { describe, expect, it } from "vitest";
import {
  cleanFallback,
  Cooldowns,
  DEFAULT_FALLBACK,
  DEFAULT_FALLBACK_ORDER,
  fallbackChain,
  fallbackNote,
  PAID_KEY_FALLBACK,
  parseResetHint,
  runWithFallback,
  shouldAdvance,
  signInPrompt,
  signInProvider,
  skippedNote,
  type Attempt,
  type BrainFailure,
} from "../src/shared/fallback";
import type { BrainId } from "../src/shared/brain";
import { failureKind, PAID_KEY_ENV, subscriptionNotice, subscriptionOnlyEnv } from "../src/hermes/subscription-cli";
import { authFromProbe } from "../src/shared/subscription-auth";

const NOW = Date.parse("2026-11-29T15:00:00.000Z");
const ZONE = "America/New_York";

describe("error classification", () => {
  it("sorts CLI failures into limit, signed out, missing, offline", () => {
    expect(failureKind({ code: 1, stdout: "", stderr: "You've hit your usage limit. Try again in 2 hours." })).toBe("limit");
    expect(failureKind({ code: 1, stdout: "", stderr: "Claude AI usage limit reached|1764432000" })).toBe("limit");
    expect(failureKind({ code: 1, stdout: "", stderr: "Not logged in. Please run /login" })).toBeNull();
    expect(failureKind({ code: 1, stdout: "", stderr: "Permission prompt timed out. This session blocked PowerShell. unauthorized 403 sign" })).toBeNull();
    expect(failureKind({ code: 9009, stdout: "", stderr: "'codex' is not recognized as an internal or external command" })).toBe("missing");
    expect(failureKind({ code: 1, stdout: "", stderr: "getaddrinfo ENOTFOUND api.anthropic.com" })).toBe("offline");
    expect(authFromProbe('{"loggedIn":false}', 1, false)).toBe("signed-out");
    expect(authFromProbe('{"loggedIn":true,"authMethod":"claude.ai"}', 0, false)).toBe("signed-in");
    expect(authFromProbe("Not logged in. Please run /login", 1, false)).toBe("signed-out");
    expect(authFromProbe("Permission prompt timed out. unauthorized 403 sign", 1, false)).toBe("unknown");
    expect(signInPrompt("claude")).toBe("Claude signed out — Sign in");
    expect(signInProvider("Claude signed out — Sign in")).toBe("claude");
    expect(signInProvider("Permission denied")).toBeNull();
  });

  it("only advances on reasons another brain can fix, never on a stop", () => {
    expect(shouldAdvance("limit")).toBe(true);
    expect(shouldAdvance("signed_out")).toBe(true);
    expect(shouldAdvance("missing")).toBe(true);
    expect(shouldAdvance("offline")).toBe(true);
    expect(shouldAdvance("stopped")).toBe(false);
    expect(shouldAdvance("failed")).toBe(false);
  });

  it("subscription notices never offer a paid key", () => {
    for (const provider of ["claude", "chatgpt", "grok"] as const) {
      for (const reason of ["limit", "signed-out", "missing", "offline"] as const) {
        expect(subscriptionNotice(provider, reason, true)).not.toMatch(/api key|using the key|anthropic key|openai key/i);
      }
    }
  });
});

describe("no paid keys", () => {
  it("is switched off with no setting to turn it on", () => {
    expect(PAID_KEY_FALLBACK).toBe(false);
    expect(Object.keys(DEFAULT_FALLBACK)).toEqual(["enabled", "order"]);
    expect(JSON.stringify(cleanFallback({ enabled: true, order: ["claude"], paidKeys: true, useApiKeys: true }))).not.toMatch(/paid|api/i);
  });

  it("strips every paid key from a fallback CLI's environment", () => {
    const env = { PATH: "/bin", HOME: "/home/c", ANTHROPIC_API_KEY: "a", ANTHROPIC_AUTH_TOKEN: "b", OPENAI_API_KEY: "c", CODEX_API_KEY: "d", XAI_API_KEY: "e", GROK_API_KEY: "f" };
    const clean = subscriptionOnlyEnv(env);
    for (const name of PAID_KEY_ENV) expect(clean).not.toHaveProperty(name);
    expect(clean.PATH).toBe("/bin");
    expect(clean.HOME).toBe("/home/c");
    expect(env.OPENAI_API_KEY).toBe("c");
  });
});

describe("fallback order", () => {
  it("cleans the saved order and fills missing brains", () => {
    expect(cleanFallback(undefined)).toEqual({ enabled: true, order: DEFAULT_FALLBACK_ORDER });
    expect(cleanFallback({ enabled: false, order: ["ollama", "ollama", "openai-api", "grok"] }).order).toEqual(["ollama", "grok", "claude", "chatgpt", "nous"]);
    expect(cleanFallback({ enabled: false }).enabled).toBe(false);
  });

  it("puts the chosen brain first, then the user's order, skipping ineligible brains", () => {
    const cooldowns = new Cooldowns(() => NOW);
    const eligible = (brain: BrainId) => brain !== "nous";
    const { chain } = fallbackChain("grok", { enabled: true, order: ["ollama", "claude", "chatgpt", "grok", "nous"] }, eligible, cooldowns);
    expect(chain).toEqual(["grok", "ollama", "claude", "chatgpt"]);
  });

  it("tries only the chosen brain when fallback is off", () => {
    const { chain } = fallbackChain("claude", { enabled: false, order: DEFAULT_FALLBACK_ORDER }, () => true, new Cooldowns(() => NOW));
    expect(chain).toEqual(["claude"]);
  });

  it("skips a cooling brain and says why, but still tries the chosen one when all are cooling", () => {
    const cooldowns = new Cooldowns(() => NOW);
    cooldowns.note({ brain: "claude", reason: "limit", resetsAt: NOW + 40 * 60_000, window: "5-hour" });
    const first = fallbackChain("claude", DEFAULT_FALLBACK, (brain) => brain === "chatgpt", cooldowns);
    expect(first.chain).toEqual(["chatgpt"]);
    expect(first.skipped.map((row) => row.brain)).toEqual(["claude"]);
    expect(skippedNote(first.skipped[0], "chatgpt", NOW, ZONE)).toBe("Claude is still at its limit until 10:40 AM. Using ChatGPT.");
    cooldowns.note({ brain: "chatgpt", reason: "limit" });
    expect(fallbackChain("claude", DEFAULT_FALLBACK, (brain) => brain === "chatgpt", cooldowns).chain).toEqual(["claude"]);
  });
});

describe("cooldowns", () => {
  it("holds a brain until its reset time, then lets it back", () => {
    let now = NOW;
    const cooldowns = new Cooldowns(() => now);
    const at = cooldowns.note({ brain: "claude", reason: "limit", resetsAt: NOW + 3 * 3_600_000 });
    expect(at).toBe(NOW + 3 * 3_600_000);
    expect(cooldowns.active("claude")?.reason).toBe("limit");
    expect(cooldowns.snapshot()).toEqual({ claude: NOW + 3 * 3_600_000 });
    now = NOW + 3 * 3_600_000 + 1;
    expect(cooldowns.active("claude")).toBeNull();
    expect(cooldowns.snapshot()).toEqual({});
  });

  it("backs off from a minute, doubling to 30 minutes, without a reset time", () => {
    const now = NOW;
    const cooldowns = new Cooldowns(() => now);
    expect(cooldowns.note({ brain: "grok", reason: "offline" }) - now).toBe(60_000);
    expect(cooldowns.note({ brain: "grok", reason: "offline" }) - now).toBe(120_000);
    for (let i = 0; i < 10; i += 1) cooldowns.note({ brain: "grok", reason: "offline" });
    expect(cooldowns.note({ brain: "grok", reason: "offline" }) - now).toBe(30 * 60_000);
  });

  it("caps a far reset at 8 days and ignores a reset in the past", () => {
    const cooldowns = new Cooldowns(() => NOW);
    expect(cooldowns.note({ brain: "claude", reason: "limit", resetsAt: NOW + 30 * 86_400_000 }) - NOW).toBe(8 * 86_400_000);
    expect(cooldowns.note({ brain: "chatgpt", reason: "limit", resetsAt: NOW - 1000 }) - NOW).toBe(60_000);
  });
});

describe("runWithFallback", () => {
  const ok = (value: string): Attempt<string> => ({ ok: true, value });
  const bad = (brain: BrainId, reason: BrainFailure["reason"], extra: Partial<BrainFailure> = {}): Attempt<string> => ({ ok: false, failure: { brain, reason, ...extra } });

  it("moves down the chain on a limit and notes the cooldown", async () => {
    const cooldowns = new Cooldowns(() => NOW);
    const switches: string[] = [];
    const result = await runWithFallback({
      chain: ["claude", "chatgpt", "grok"],
      cooldowns,
      attempt: async (brain) => (brain === "claude" ? bad("claude", "limit", { resetsAt: NOW + 40 * 60_000, window: "5-hour" }) : ok(`from ${brain}`)),
      onSwitch: (failure, next) => switches.push(fallbackNote(failure, next, NOW, ZONE)),
    });
    expect(result.ok && result.value).toBe("from chatgpt");
    expect(result.ok && result.brain).toBe("chatgpt");
    expect(switches).toEqual(["Claude hit its 5-hour limit, resets 10:40 AM. Switched to ChatGPT."]);
    expect(cooldowns.active("claude")).not.toBeNull();
  });

  it("never falls back after a user stop", async () => {
    const controller = new AbortController();
    const tried: string[] = [];
    const result = await runWithFallback({
      chain: ["claude", "chatgpt"],
      cooldowns: new Cooldowns(() => NOW),
      signal: controller.signal,
      attempt: async (brain) => {
        tried.push(brain);
        controller.abort();
        return bad(brain, "limit");
      },
    });
    expect(result.ok).toBe(false);
    expect(tried).toEqual(["claude"]);
    const stopped = await runWithFallback({
      chain: ["claude", "chatgpt"],
      cooldowns: new Cooldowns(() => NOW),
      attempt: async (brain) => { tried.push(brain); return bad(brain, "stopped"); },
    });
    expect(stopped.ok).toBe(false);
    expect(tried).toEqual(["claude", "claude"]);
  });

  it("does not switch brains when the auth probe says signed out", async () => {
    const switches: string[] = [];
    const tried: string[] = [];
    const result = await runWithFallback({
      chain: ["claude", "chatgpt"],
      cooldowns: new Cooldowns(() => NOW),
      attempt: async (brain) => {
        tried.push(brain);
        return bad(brain, "signed_out", { signIn: true });
      },
      onSwitch: (failure, next) => switches.push(fallbackNote(failure, next, NOW, ZONE)),
    });
    expect(result.ok).toBe(false);
    expect(tried).toEqual(["claude"]);
    expect(switches).toEqual([]);
    expect(signInPrompt("claude")).toBe("Claude signed out — Sign in");
  });

  it("stops on an ordinary failure and clears a cooldown after success", async () => {
    const cooldowns = new Cooldowns(() => NOW);
    cooldowns.note({ brain: "chatgpt", reason: "offline" });
    const failed = await runWithFallback({ chain: ["claude", "chatgpt"], cooldowns, attempt: async (brain) => bad(brain, "failed") });
    expect(failed.ok).toBe(false);
    expect(failed.failures).toHaveLength(1);
    const success = await runWithFallback({ chain: ["chatgpt"], cooldowns, attempt: async () => ok("hi") });
    expect(success.ok).toBe(true);
    expect(cooldowns.active("chatgpt")).toBeNull();
  });

  it("says when nobody could take over", () => {
    expect(fallbackNote({ brain: "claude", reason: "signed_out" }, null)).toBe("Claude is signed out. No other subscription or free brain could take over.");
    expect(fallbackNote({ brain: "ollama", reason: "offline" }, "claude")).toBe("Ollama is offline. Switched to Claude.");
    expect(fallbackNote({ brain: "grok", reason: "missing" }, "nous")).toBe("Grok is not installed. Switched to Nous.");
  });
});

describe("reset hints", () => {
  it("reads ISO stamps, epoch seconds, relative times and retry-after", () => {
    expect(parseResetHint("limit resets at 2026-11-29T18:40:00Z", NOW)).toBe(Date.parse("2026-11-29T18:40:00Z"));
    expect(parseResetHint('{"resetsAt": 1795971600}', NOW)).toBe(1795971600 * 1000);
    expect(parseResetHint("Try again in 2 hours 5 minutes.", NOW)).toBe(NOW + 2 * 3_600_000 + 5 * 60_000);
    expect(parseResetHint("try again in 30s", NOW)).toBe(NOW + 30_000);
    expect(parseResetHint("retry-after: 120", NOW)).toBe(NOW + 120_000);
    expect(parseResetHint("limit reached", NOW)).toBeNull();
    expect(parseResetHint("reset 2020-01-01T00:00:00Z", NOW)).toBeNull();
  });
});
