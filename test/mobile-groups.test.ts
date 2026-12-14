import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Companion, type CompanionDesk } from "../src/main/mobile-server";
import { DEFAULT_MODEL_CHOICE } from "../src/shared/models";
import type { DeskGroup, DeskMessage } from "../src/shared/types";

const GROUP: DeskGroup = { id: "ab12cd34", name: "Morning brief", members: ["scout", "mail"] };

function row(id: string, role: DeskMessage["role"], text: string, model?: string): DeskMessage {
  return { id, role, text, createdAt: `2026-12-01T00:00:0${id.length}.000Z`, parentId: null, attachments: [], reactions: [], ...(model ? { model } : {}) };
}

function desk(overrides: Partial<CompanionDesk> = {}): CompanionDesk {
  return {
    listBots: () => [
      { slug: "scout", displayName: "Scout", title: "", avatar: "S", pinned: false, hidden: false, preview: "", protected: false, unread: 0, color: "#A78BFA" },
      { slug: "mail", displayName: "Mail", title: "", avatar: "M", pinned: false, hidden: false, preview: "", protected: true, unread: 0 },
    ],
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
    ...overrides,
  };
}

async function pairedServer(options: Partial<CompanionDesk>) {
  const dir = mkdtempSync(path.join(tmpdir(), "mybot-mobile-groups-"));
  const companion = new Companion({ dataDir: dir, staticDir: path.resolve("mobile"), version: "0.14.1", accountName: () => "C", tools: () => [], desk: desk(options) });
  await companion.setEnabled(true);
  const port = companion.status().port;
  await companion.openPairing(`http://127.0.0.1:${port}/`);
  const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
  const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
  const token = String((await pair.json() as { token?: string }).token ?? "");
  const base = `http://127.0.0.1:${port}`;
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  return { companion, base, headers };
}

describe("phone group chats: companion endpoints (0.14.1)", () => {
  it("needs a paired phone for every group endpoint", async () => {
    const { companion, base } = await pairedServer({ groups: () => [GROUP] });
    expect((await fetch(`${base}/api/groups`)).status).toBe(401);
    expect((await fetch(`${base}/api/group/messages?id=ab12cd34`)).status).toBe(401);
    expect((await fetch(`${base}/api/group/chat`, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await fetch(`${base}/api/group/stop`, { method: "POST", body: "{}" })).status).toBe(401);
    await companion.shutdown();
  });

  it("lists groups with their member slugs, member colours and last preview", async () => {
    const { companion, base, headers } = await pairedServer({
      groups: () => [GROUP],
      messages: (slug) => (slug === "group-ab12cd34" ? [row("u1", "user", "Brief me"), row("a1", "assistant", "Two\nmeetings today.", "Scout")] : []),
    });
    const body = await (await fetch(`${base}/api/groups`, { headers })).json() as { groups: Record<string, unknown>[] };
    expect(body.groups).toHaveLength(1);
    const group = body.groups[0] as { id: string; name: string; members: string[]; memberBots: { slug: string; displayName: string; color: string }[]; preview: string };
    expect(group.id).toBe("ab12cd34");
    expect(group.name).toBe("Morning brief");
    expect(group.members).toEqual(["scout", "mail"]);
    expect(group.preview).toBe("Two meetings today.");
    expect(group.memberBots.map((member) => [member.slug, member.displayName, member.color])).toEqual([
      ["scout", "Scout", "#A78BFA"],
      ["mail", "Mail", expect.stringMatching(/^#[0-9A-F]{6}$/)],
    ]);
    await companion.shutdown();
  });

  it("returns the saved thread with each reply's speaker, and only newer rows with since", async () => {
    const read: string[] = [];
    const { companion, base, headers } = await pairedServer({
      groups: () => [GROUP],
      markRead: (slug) => { read.push(slug); },
      messages: () => [row("u1", "user", "Brief me"), row("a1", "assistant", "Meetings.", "Scout"), row("a2", "assistant", "Mail is quiet.", "Mail"), row("a3", "assistant", "Stray", "Someone else")],
    });
    const full = await (await fetch(`${base}/api/group/messages?id=ab12cd34`, { headers })).json() as { messages: { id: string; speaker: { slug: string; color: string } | null }[]; members: unknown[] };
    expect(full.messages.map((message) => [message.id, message.speaker?.slug ?? null])).toEqual([["u1", null], ["a1", "scout"], ["a2", "mail"], ["a3", null]]);
    expect(full.messages[1]?.speaker?.color).toBe("#A78BFA");
    expect(full.members).toHaveLength(2);
    expect(read).toContain("group-ab12cd34");
    const after = await (await fetch(`${base}/api/group/messages?id=ab12cd34&since=a1`, { headers })).json() as { messages: { id: string }[] };
    expect(after.messages.map((message) => message.id)).toEqual(["a2", "a3"]);
    // The Android app addresses a group by its chat slug on the existing history route.
    const bySlug = await (await fetch(`${base}/api/messages?slug=group-ab12cd34`, { headers })).json() as { messages: { id: string; speaker: { slug: string } | null }[] };
    expect(bySlug.messages[1]?.speaker?.slug).toBe("scout");
    await companion.shutdown();
  });

  it("sends through the same streamChat the desktop uses for a group", async () => {
    const calls: { slug: string; text: string }[] = [];
    const stopped: string[] = [];
    const { companion, base, headers } = await pairedServer({
      groups: () => [GROUP],
      streamChat: async function* (slug, text) {
        calls.push({ slug, text });
        yield { type: "done" as const, text: "from Scout" };
        yield { type: "done" as const, text: "from Mail" };
      },
      stop: (slug) => { stopped.push(slug); },
    });
    const sent = await fetch(`${base}/api/group/chat`, { method: "POST", headers, body: JSON.stringify({ id: "ab12cd34", text: "Brief me" }) });
    expect(sent.status).toBe(200);
    const stream = await sent.text();
    expect(stream.match(/event: done/g)).toHaveLength(2);
    expect(calls).toEqual([{ slug: "group-ab12cd34", text: "Brief me" }]);
    // Android sends through /api/chat with the group's chat slug.
    await (await fetch(`${base}/api/chat`, { method: "POST", headers, body: JSON.stringify({ slug: "group-ab12cd34", text: "Again" }) })).text();
    expect(calls[1]).toEqual({ slug: "group-ab12cd34", text: "Again" });
    expect((await fetch(`${base}/api/group/stop`, { method: "POST", headers, body: JSON.stringify({ id: "ab12cd34" }) })).status).toBe(200);
    expect(stopped).toEqual(["group-ab12cd34"]);
    const blank = await fetch(`${base}/api/group/chat`, { method: "POST", headers, body: JSON.stringify({ id: "ab12cd34", text: "  " }) });
    expect(blank.status).toBe(400);
    expect(calls).toHaveLength(2);
    await companion.shutdown();
  });

  it("answers 404 for a group that is not there, and an older desk shows no groups", async () => {
    const withGroups = await pairedServer({ groups: () => [GROUP] });
    expect((await fetch(`${withGroups.base}/api/group/messages?id=zzzzzzzz`, { headers: withGroups.headers })).status).toBe(404);
    expect((await fetch(`${withGroups.base}/api/group/chat`, { method: "POST", headers: withGroups.headers, body: JSON.stringify({ id: "zzzzzzzz", text: "hi" }) })).status).toBe(404);
    expect((await fetch(`${withGroups.base}/api/messages?slug=group-zzzzzzzz`, { headers: withGroups.headers })).status).toBe(400);
    await withGroups.companion.shutdown();

    const older = await pairedServer({});
    const list = await fetch(`${older.base}/api/groups`, { headers: older.headers });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ groups: [] });
    expect((await fetch(`${older.base}/api/group/messages?id=ab12cd34`, { headers: older.headers })).status).toBe(404);
    // The bot routes are untouched.
    const bots = await (await fetch(`${older.base}/api/bots`, { headers: older.headers })).json() as { bots: { slug: string }[] };
    expect(bots.bots.map((bot) => bot.slug)).toEqual(["scout", "mail"]);
    await older.companion.shutdown();
  });
});
