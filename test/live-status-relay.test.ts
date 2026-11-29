import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("phone live status relay", () => {
  it("serves the laptop's live line to a paired phone only", async () => {
    const { Companion } = await import("../src/main/mobile-server");
    const { DEFAULT_MODEL_CHOICE } = await import("../src/shared/models");
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-live-"));
    let live = { busy: true, text: "Running: npm test…" };
    const companion = new Companion({
      dataDir: dir,
      staticDir: path.resolve("mobile"),
      version: "0.10.2",
      accountName: () => "C",
      tools: () => [],
      desk: {
        listBots: () => [{ slug: "front-desk", displayName: "Front desk", title: "", avatar: "F", pinned: true, hidden: false, preview: "", protected: false, unread: 0 }],
        messages: () => [],
        markRead: () => undefined,
        streamChat: async function* () { yield { type: "done" as const, text: "ok" }; },
        stop: () => undefined,
        liveActivity: () => live,
        answerApproval: () => false,
        skills: () => ({ skills: [], configError: null, protected: false }),
        readSkill: () => ({ text: "", binary: false }),
        saveSkill: () => ({ ok: true, errors: [], backups: [] }),
        saveHelper: () => ({ ok: true, errors: [], backups: [] }),
        chatModel: () => DEFAULT_MODEL_CHOICE,
        setChatModel: (_slug: string, choice: typeof DEFAULT_MODEL_CHOICE) => choice,
        modelCatalog: () => [],
      },
    });
    await companion.setEnabled(true);
    const port = companion.status().port;
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const url = `http://127.0.0.1:${port}/api/activity?slug=front-desk`;
    expect((await fetch(url)).status).toBe(401);
    const auth = { headers: { authorization: `Bearer ${token}` } };
    expect(await (await fetch(url, auth)).json()).toEqual({ busy: true, text: "Running: npm test…", startedAt: null });
    live = { busy: false, text: "stale" };
    expect(await (await fetch(url, auth)).json()).toEqual({ busy: false, text: "", startedAt: null });
    expect((await fetch(`http://127.0.0.1:${port}/api/activity?slug=nope`, auth)).status).toBe(400);
    await companion.shutdown();
  });
});
