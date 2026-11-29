import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Companion, type CompanionDesk } from "../src/main/mobile-server";
import { DEFAULT_FALLBACK } from "../src/shared/fallback";
import { DEFAULT_MODEL_CHOICE } from "../src/shared/models";
import type { MeterSnapshot } from "../src/shared/usage-meter";

const NOW = Date.now();
const claude: MeterSnapshot = {
  brain: "claude",
  state: "ok",
  windows: [{ label: "5-hour", usedPercent: 62, resetsAt: NOW + 40 * 60_000 }],
  source: "Claude Code",
  fetchedAt: NOW,
};

describe("phone meter endpoint", () => {
  it("serves the meter and the read-only fallback order to a paired phone only", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-meter-"));
    const desk: CompanionDesk = {
      listBots: () => [{ slug: "front-desk", displayName: "Front desk", title: "", avatar: "F", pinned: true, hidden: false, preview: "", protected: false, unread: 0, directory: "/secret" }],
      messages: () => [],
      markRead: () => undefined,
      streamChat: async function* () { yield { type: "done" as const, text: "ok" }; },
      stop: () => undefined,
      answerApproval: () => false,
      skills: () => ({ skills: [], configError: null, protected: false }),
      readSkill: () => ({ text: "", binary: false }),
      saveSkill: () => ({ ok: true, errors: [], backups: [] }),
      saveHelper: () => ({ ok: true, errors: [], backups: [] }),
      chatModel: () => DEFAULT_MODEL_CHOICE,
      setChatModel: (_slug, choice) => choice,
      modelCatalog: () => [],
      usageMeter: async () => ({ brain: "claude", snapshot: claude, cooldownUntil: null }),
      fallbackStatus: () => ({ settings: DEFAULT_FALLBACK, cooldowns: {} }),
      getSettings: () => ({ timezone: "America/New_York" }),
    };
    const companion = new Companion({ dataDir: dir, staticDir: path.resolve("mobile"), version: "0.10.0", accountName: () => "C", tools: () => [], desk });
    await companion.setEnabled(true);
    const port = companion.status().port;
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    expect((await fetch(`http://127.0.0.1:${port}/api/usage/meter?slug=front-desk`)).status).toBe(401);
    const res = await fetch(`http://127.0.0.1:${port}/api/usage/meter?slug=front-desk`, { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    const body = await res.json() as { brain: string; percent: number; lines: string[] };
    expect(body.brain).toBe("claude");
    expect(body.percent).toBe(62);
    expect(body.lines[1]).toMatch(/^5-hour: 62% used · resets /);
    expect((await fetch(`http://127.0.0.1:${port}/api/usage/meter?slug=nope`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(400);
    const fb = await (await fetch(`http://127.0.0.1:${port}/api/fallback`, { headers: { authorization: `Bearer ${token}` } })).json() as { order: string[]; enabled: boolean };
    expect(fb).toEqual({ order: ["claude", "chatgpt", "grok", "nous", "ollama"], enabled: true, cooldowns: {} });
    await companion.shutdown();
  });
});
