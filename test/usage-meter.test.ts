import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  cleanMeterSnapshot,
  codexWindowLabel,
  freshMeter,
  limitedWindow,
  meterLines,
  meterPercent,
  parseClaudeRateLimit,
  parseCodexRateLimits,
  parseCodexRollout,
  parseHermesPlanGauge,
  parseHermesUsageWindows,
  stateFor,
  toEpochMs,
} from "../src/shared/usage-meter";
import { readCodexRollout, UsageMeterService } from "../src/hermes/usage-meter";

const NOW = Date.parse("2026-11-29T15:00:00.000Z");
const ZONE = "America/New_York";
const IN_40 = Math.floor((NOW + 40 * 60_000) / 1000);
const IN_3D = Math.floor((NOW + 3 * 86_400_000) / 1000);

describe("Claude rate-limit events", () => {
  it("reads both windows from unifiedWindows", () => {
    const stdout = [
      JSON.stringify({ type: "system", subtype: "init" }),
      JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: { five_hour: { utilization: 0.62, resetsAt: IN_40 }, seven_day: { utilization: 0.18, resetsAt: IN_3D } } } }),
      JSON.stringify({ type: "result", result: "hi" }),
    ].join("\n");
    const snap = parseClaudeRateLimit(stdout, NOW);
    expect(snap?.state).toBe("ok");
    expect(snap?.windows).toEqual([
      { label: "5-hour", usedPercent: 62, resetsAt: IN_40 * 1000 },
      { label: "Weekly", usedPercent: 18, resetsAt: IN_3D * 1000 },
    ]);
    expect(meterLines(snap!, NOW, ZONE).slice(0, 3)).toEqual(["Claude", "5-hour: 62% used · resets 10:40 AM", "Weekly: 18% used · resets Wed 10:00 AM"]);
  });

  it("marks a rejected window as limited and finds the window that ran out", () => {
    const stdout = JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: IN_40 } });
    const snap = parseClaudeRateLimit(stdout, NOW)!;
    expect(snap.state).toBe("limited");
    expect(meterPercent(snap)).toBe(100);
    expect(limitedWindow(snap)).toEqual({ label: "5-hour", resetsAt: IN_40 * 1000 });
  });

  it("warns at 80% or on allowed_warning, and is grey without numbers", () => {
    expect(stateFor([{ label: "5-hour", usedPercent: 85, resetsAt: null }])).toBe("warning");
    const warn = parseClaudeRateLimit(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", utilization: 0.4, rateLimitType: "seven_day" } }), NOW)!;
    expect(warn.state).toBe("warning");
    const bare = parseClaudeRateLimit(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed" } }), NOW)!;
    expect(bare.state).toBe("unknown");
    expect(parseClaudeRateLimit("not json\n{broken", NOW)).toBeNull();
    expect(parseClaudeRateLimit(JSON.stringify({ type: "rate_limit_event", rate_limit_info: "odd" }), NOW)).toBeNull();
  });
});

describe("Codex rate limits", () => {
  it("reads the app-server shape (camelCase)", () => {
    const snap = parseCodexRateLimits({ rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: IN_40 }, secondary: { usedPercent: 91, windowDurationMins: 10080, resetsAt: IN_3D }, rateLimitReachedType: null } }, NOW)!;
    expect(snap.brain).toBe("chatgpt");
    expect(snap.state).toBe("warning");
    expect(snap.windows.map((w) => [w.label, w.usedPercent])).toEqual([["5-hour", 25], ["Weekly", 91]]);
  });

  it("reads the session-log shape (snake_case) and the newest token_count row", () => {
    const rollout = [
      JSON.stringify({ timestamp: "2026-11-29T14:00:00.000Z", type: "event_msg", payload: { type: "token_count", rate_limits: { primary: { used_percent: 10, window_minutes: 300, resets_at: IN_40 } } } }),
      JSON.stringify({ timestamp: "2026-11-29T14:50:00.000Z", type: "event_msg", payload: { type: "token_count", rate_limits: { primary: { used_percent: 47, window_minutes: 300, resets_at: IN_40 }, secondary: { used_percent: 12, window_minutes: 10080, resets_at: IN_3D } } } }),
      JSON.stringify({ type: "event_msg", payload: { type: "agent_message", message: "hi" } }),
    ].join("\n");
    const snap = parseCodexRollout(rollout, NOW)!;
    expect(snap.windows[0]).toEqual({ label: "5-hour", usedPercent: 47, resetsAt: IN_40 * 1000 });
    expect(snap.fetchedAt).toBe(Date.parse("2026-11-29T14:50:00.000Z"));
    expect(snap.source).toBe("Codex session log");
  });

  it("names windows and treats a reached limit as limited", () => {
    expect(codexWindowLabel(300)).toBe("5-hour");
    expect(codexWindowLabel(10080)).toBe("Weekly");
    expect(codexWindowLabel(43800)).toBe("Monthly");
    expect(codexWindowLabel(null)).toBe("Plan");
    expect(parseCodexRateLimits({ rate_limits: { rate_limit_reached_type: "primary" } }, NOW)?.state).toBe("limited");
    expect(parseCodexRateLimits({ rateLimits: {} }, NOW)).toBeNull();
    expect(parseCodexRateLimits("junk", NOW)).toBeNull();
    expect(parseCodexRateLimits({ rateLimits: { primary: { usedPercent: "lots" } } }, NOW)).toBeNull();
  });

  it("reads only the newest session file, from CODEX_HOME", () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "codex-home-"));
    const day = path.join(home, "sessions", "2026", "11", "29");
    mkdirSync(day, { recursive: true });
    const row = (used: number) => JSON.stringify({ timestamp: "2026-11-29T14:50:00.000Z", payload: { type: "token_count", rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: IN_40 } } } });
    writeFileSync(path.join(day, "rollout-2026-11-29T09-00-00-a.jsonl"), row(5));
    writeFileSync(path.join(day, "rollout-2026-11-29T10-00-00-b.jsonl"), row(66));
    writeFileSync(path.join(home, "auth.json"), JSON.stringify({ tokens: { access_token: "never-read" } }));
    const snap = readCodexRollout({ CODEX_HOME: home }, NOW);
    expect(snap?.windows[0].usedPercent).toBe(66);
    expect(JSON.stringify(snap)).not.toContain("never-read");
    expect(readCodexRollout({ CODEX_HOME: path.join(home, "missing") }, NOW)).toBeNull();
  });
});

describe("Hermes usage", () => {
  it("reads the Nous plan gauge in basis points", () => {
    const snap = parseHermesPlanGauge({ usage: { plan_gauge: { id: "w", label: "Weekly", used_bp: 4250, resets_at_ms: NOW + 86_400_000 } } }, "nous", NOW)!;
    expect(snap.windows).toEqual([{ label: "Weekly", usedPercent: 42.5, resetsAt: NOW + 86_400_000 }]);
    expect(parseHermesPlanGauge({ usage: {} }, "nous", NOW)).toBeNull();
    expect(parseHermesPlanGauge({ plan_gauge: { used_bp: -1 } }, "nous", NOW)).toBeNull();
  });

  it("reads provider usage windows and skips per-model rows", () => {
    const snap = parseHermesUsageWindows({ usage: { windows: [{ label: "Current session", used_percent: 30, resets_at: IN_40 }, { label: "Opus", scope: "model", used_percent: 99 }, { label: "Current week", used_percent: 8 }] } }, "claude", NOW)!;
    expect(snap.windows.map((w) => w.label)).toEqual(["5-hour", "Weekly"]);
    expect(parseHermesUsageWindows({}, "claude", NOW)).toBeNull();
  });
});

describe("meter display", () => {
  it("drops windows whose reset passed and formats unknown, local and offline", () => {
    const snap = { brain: "claude" as const, state: "limited" as const, windows: [{ label: "5-hour", usedPercent: 100, resetsAt: NOW - 1 }, { label: "Weekly", usedPercent: 20, resetsAt: NOW + 86_400_000 }], source: "Claude Code", fetchedAt: NOW - 5 * 60_000 };
    const fresh = freshMeter(snap, NOW);
    expect(fresh.windows.map((w) => w.label)).toEqual(["Weekly"]);
    expect(fresh.state).toBe("ok");
    expect(meterLines(fresh, NOW, ZONE).at(-1)).toBe("Updated 5 min ago · Claude Code");
    expect(meterLines({ brain: "ollama", state: "local", windows: [], source: "Ollama", fetchedAt: NOW })[0]).toBe("Ollama: local, no limit");
    expect(meterLines({ brain: "grok", state: "unknown", windows: [], source: "Grok Build", fetchedAt: 0, note: "Grok Build does not share plan usage." })).toEqual(["Grok", "No usage data", "Grok Build does not share plan usage.", "Grok Build"]);
    expect(meterPercent({ brain: "grok", state: "unknown", windows: [], source: "", fetchedAt: 0 })).toBeNull();
  });

  it("parses timestamps defensively", () => {
    expect(toEpochMs(1_795_971_600)).toBe(1_795_971_600_000);
    expect(toEpochMs(1_795_971_600_000)).toBe(1_795_971_600_000);
    expect(toEpochMs("2026-11-29T18:40:00Z")).toBe(Date.parse("2026-11-29T18:40:00Z"));
    expect(toEpochMs("soon")).toBeNull();
    expect(toEpochMs(null)).toBeNull();
    expect(cleanMeterSnapshot({ brain: "claude", windows: [] })).not.toBeNull();
    expect(cleanMeterSnapshot("x")).toBeNull();
  });
});

describe("UsageMeterService", () => {
  it("gives Grok a grey note, Ollama local, and keeps real numbers over a bare unknown", () => {
    const meter = new UsageMeterService({ now: () => NOW, readRollout: () => null });
    expect(meter.get("grok").state).toBe("unknown");
    expect(meter.get("grok").note).toMatch(/does not share plan usage/);
    expect(meter.get("ollama").state).toBe("local");
    meter.observe(parseClaudeRateLimit(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.5, resetsAt: IN_40 } } } }), NOW));
    meter.observe({ brain: "claude", state: "unknown", windows: [], source: "Claude Code", fetchedAt: NOW });
    expect(meter.get("claude").windows[0].usedPercent).toBe(50);
  });

  it("shows a limit at 100% and Ollama offline after a failure", () => {
    const meter = new UsageMeterService({ now: () => NOW });
    const seen: string[] = [];
    meter.onChange((snap) => seen.push(`${snap.brain}:${snap.state}`));
    meter.noteFailure({ brain: "chatgpt", reason: "limit", window: "5-hour", resetsAt: NOW + 3_600_000 });
    meter.noteFailure({ brain: "ollama", reason: "offline" });
    expect(meter.get("chatgpt").windows[0]).toEqual({ label: "5-hour", usedPercent: 100, resetsAt: NOW + 3_600_000 });
    expect(meter.get("ollama").state).toBe("offline");
    expect(seen).toEqual(["chatgpt:limited", "ollama:offline"]);
  });

  it("probes Codex at most every 5 minutes unless forced", async () => {
    let now = NOW;
    let probes = 0;
    const meter = new UsageMeterService({
      now: () => now,
      readRollout: () => null,
      probeCodex: async () => { probes += 1; return { rateLimits: { primary: { usedPercent: 33, windowDurationMins: 300, resetsAt: IN_40 } } }; },
    });
    expect((await meter.refresh("chatgpt")).windows[0].usedPercent).toBe(33);
    await meter.refresh("chatgpt");
    expect(probes).toBe(1);
    await meter.refresh("chatgpt", true);
    expect(probes).toBe(2);
    now += 5 * 60_000;
    await meter.refresh("chatgpt");
    expect(probes).toBe(3);
  });

  it("survives a failing probe and checks Ollama", async () => {
    const meter = new UsageMeterService({ now: () => NOW, readRollout: () => null, probeCodex: async () => { throw new Error("no codex"); }, ollamaUp: async () => false });
    expect((await meter.refresh("chatgpt")).state).toBe("unknown");
    expect((await meter.refresh("ollama")).state).toBe("offline");
  });
});
