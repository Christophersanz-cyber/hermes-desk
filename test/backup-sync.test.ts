import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildSnapshot, mergeSnapshot, mergeThread, type SyncSnapshot } from "../src/hermes/backup-sync";
import { listGroups } from "../src/hermes/groups";
import { loadMessages, saveMessages } from "../src/hermes/messages";
import type { DeskMessage } from "../src/shared/types";

function box() {
  const root = mkdtempSync(path.join(tmpdir(), "mybot-sync-"));
  const dataDir = path.join(root, "data");
  const hermesHome = path.join(root, "hermes");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(path.join(hermesHome, "profiles"), { recursive: true });
  return { dataDir, hermesHome };
}

function msg(id: string, text: string, at: string, extra: Partial<DeskMessage> = {}): DeskMessage {
  return { id, role: "user", text, createdAt: at, parentId: null, attachments: [], reactions: [], ...extra };
}

function bot(home: string, slug: string, files: Record<string, string>) {
  const dir = path.join(home, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return dir;
}

function seedLaptop() {
  const laptop = box();
  bot(laptop.hermesHome, "scout", {
    "profile.yaml": "title: Researcher\ndescription: Finds things\n",
    "SOUL.md": "You are Scout.\n",
    "config.yaml": "model:\n  default: claude-sonnet\n  api_key: sk-live-secretsecret\n",
    ".env": "OPENAI_API_KEY=sk-verysecretvalue\n",
    "auth.json": "{\"token\":\"abc\"}",
    "state.db": "binary",
  });
  bot(laptop.hermesHome, "mail", { "SOUL.md": "Mail persona\n", "profile.yaml": "title: Mail\n" });
  writeFileSync(path.join(laptop.hermesHome, "config.yaml"), "model:\n  default: claude-opus\n  provider: anthropic\n");
  saveMessages(laptop.dataDir, "scout", [msg("a1", "hello", "2026-12-01T10:00:00.000Z"), msg("a2", "again", "2026-12-01T10:01:00.000Z", { role: "assistant" })]);
  saveMessages(laptop.dataDir, "group-ab12cd34", [msg("g1", "team", "2026-12-01T11:00:00.000Z")]);
  writeFileSync(path.join(laptop.dataDir, "groups.json"), JSON.stringify({ groups: [{ id: "ab12cd34", name: "Morning", members: ["scout"] }] }));
  writeFileSync(path.join(laptop.dataDir, "settings.json"), JSON.stringify({
    schema: 3,
    googleClientSecret: "never-send-this",
    bots: {
      scout: { displayName: "Scout", title: "Researcher", avatar: "avatars/scout.png", color: "#A78BFA", privateChats: true, connectorAccounts: ["gmail:me@example.com"] },
      mail: { displayName: "Mail" },
    },
  }));
  return laptop;
}

describe("backup sync snapshot", () => {
  it("carries chats, groups and bot persona, and nothing secret", () => {
    const laptop = seedLaptop();
    const snap = buildSnapshot({ ...laptop, version: "0.15.2" });
    expect(Object.keys(snap.messages).sort()).toEqual(["group-ab12cd34", "scout"]);
    expect(snap.groups).toHaveLength(1);
    expect(Object.keys(snap.bots)).toEqual(["scout"]);
    expect(snap.bots.scout.soul).toBe("You are Scout.\n");
    expect(snap.bots.scout.profileYaml).toContain("Researcher");
    // Uploaded avatar relative path and privateChats travel; connector accounts never travel.
    expect(snap.bots.scout.meta).toEqual({ displayName: "Scout", title: "Researcher", avatar: "avatars/scout.png", color: "#A78BFA", privateChats: true });
    const text = JSON.stringify(snap);
    for (const secret of ["sk-live", "sk-verysecret", "never-send-this", "gmail:me", "OPENAI_API_KEY", "state.db", "abc"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("keeps a small picture and drops an oversized data URL", () => {
    const laptop = seedLaptop();
    bot(laptop.hermesHome, "big", { "SOUL.md": "Big\n" });
    bot(laptop.hermesHome, "tiny", { "SOUL.md": "Tiny\n" });
    writeFileSync(path.join(laptop.dataDir, "settings.json"), JSON.stringify({ bots: {
      big: { avatar: `data:image/png;base64,${"A".repeat(200_000)}` },
      tiny: { avatar: "data:image/png;base64,AAAA" },
    } }));
    const snap = buildSnapshot(laptop);
    expect(snap.bots.big.meta).toBeUndefined();
    expect(snap.bots.tiny.meta?.avatar).toBe("data:image/png;base64,AAAA");
  });
});

describe("backup sync merge", () => {
  it("creates the bot, chats and group on an empty computer, then does nothing the second time", () => {
    const snap = buildSnapshot(seedLaptop());
    const backup = box();
    writeFileSync(path.join(backup.hermesHome, "config.yaml"), "model:\n  default: claude-opus\n  provider: anthropic\nplatforms:\n  telegram:\n    token: 12345:secretsecretsecret\n");
    const first = mergeSnapshot({ ...backup, snapshot: snap });
    expect(first).toMatchObject({ messagesAdded: 3, groupsAdded: 1, botsCreated: 1, botsMetaFilled: 1, rejected: 0 });
    expect(loadMessages(backup.dataDir, "scout").map((m) => m.id)).toEqual(["a1", "a2"]);
    expect(listGroups(backup.dataDir)).toEqual([{ id: "ab12cd34", name: "Morning", members: ["scout"] }]);
    const dir = path.join(backup.hermesHome, "profiles", "scout");
    expect(readFileSync(path.join(dir, "SOUL.md"), "utf8")).toBe("You are Scout.\n");
    expect(readFileSync(path.join(dir, "profile.yaml"), "utf8")).toContain("Researcher");
    // Only the model block of the local default profile is copied, and no key travels with it.
    expect(readFileSync(path.join(dir, "config.yaml"), "utf8")).toBe("model:\n  default: claude-opus\n  provider: anthropic\n");
    expect(existsSync(path.join(dir, ".env"))).toBe(false);
    const settings = JSON.parse(readFileSync(path.join(backup.dataDir, "settings.json"), "utf8")) as { bots: Record<string, Record<string, unknown>> };
    expect(settings.bots.scout).toEqual({ displayName: "Scout", title: "Researcher", avatar: "avatars/scout.png", color: "#A78BFA", privateChats: true });

    const second = mergeSnapshot({ ...backup, snapshot: snap });
    expect(second).toMatchObject({ messagesAdded: 0, messagesUpdated: 0, groupsAdded: 0, botsCreated: 0, botsMetaFilled: 0, threadsChanged: 0, backupDir: null });
  });

  it("is additive: local-only chats, groups and bots stay, shared ones union and sort", () => {
    const snap = buildSnapshot(seedLaptop());
    const backup = box();
    bot(backup.hermesHome, "local-bot", { "SOUL.md": "Mine\n" });
    saveMessages(backup.dataDir, "scout", [msg("b1", "from backup", "2026-12-01T10:00:30.000Z"), msg("a1", "hello", "2026-12-01T10:00:00.000Z")]);
    saveMessages(backup.dataDir, "only-here", [msg("o1", "keep me", "2026-12-02T00:00:00.000Z")]);
    writeFileSync(path.join(backup.dataDir, "groups.json"), JSON.stringify({ groups: [{ id: "11112222", name: "Mine", members: ["local-bot"] }] }));
    const summary = mergeSnapshot({ ...backup, snapshot: snap });
    expect(summary.messagesAdded).toBe(2);
    expect(loadMessages(backup.dataDir, "scout").map((m) => m.id)).toEqual(["a1", "b1", "a2"]);
    expect(loadMessages(backup.dataDir, "only-here")).toHaveLength(1);
    expect(listGroups(backup.dataDir).map((g) => g.id)).toEqual(["11112222", "ab12cd34"]);
    expect(existsSync(path.join(backup.hermesHome, "profiles", "local-bot", "SOUL.md"))).toBe(true);
  });

  it("leaves config.yaml for Hermes when the default model block is not safe to copy", () => {
    const snap = buildSnapshot(seedLaptop());
    const backup = box();
    writeFileSync(path.join(backup.hermesHome, "config.yaml"), "model:\n  default: x\n  api_key: abc123abc123\n");
    expect(mergeSnapshot({ ...backup, snapshot: snap }).botsCreated).toBe(1);
    expect(existsSync(path.join(backup.hermesHome, "profiles", "scout", "config.yaml"))).toBe(false);
  });

  it("keeps the local copy of a message unless the remote text is longer or a local approval is pending", () => {
    const local = [msg("m1", "local text", "2026-12-01T00:00:00.000Z"), msg("m2", "ask", "2026-12-01T00:00:01.000Z", { role: "approval", approvalState: "pending" }), msg("m3", "x", "2026-12-01T00:00:02.000Z")];
    const remote = [
      msg("m1", "short", "2026-12-01T00:00:00.000Z"),
      msg("m2", "ask", "2026-12-01T00:00:01.000Z", { role: "approval", approvalState: "once" }),
      msg("m3", "x plus more", "2026-12-01T00:00:02.000Z"),
    ];
    const merged = mergeThread(local, remote);
    expect(merged.messages.map((m) => m.text)).toEqual(["local text", "ask", "x plus more"]);
    expect(merged.messages[1].approvalState).toBe("once");
    expect(merged).toMatchObject({ added: 0, updated: 2 });
    const stays = mergeThread([msg("m2", "ask", "2026-12-01T00:00:01.000Z", { approvalState: "once" })], [msg("m2", "ask", "2026-12-01T00:00:01.000Z", { approvalState: "pending" })]);
    expect(stays.messages[0].approvalState).toBe("once");
  });

  it("copies a file into sync-backups before it changes, and not otherwise", () => {
    const snap = buildSnapshot(seedLaptop());
    const backup = box();
    saveMessages(backup.dataDir, "scout", [msg("b1", "from backup", "2026-12-01T09:00:00.000Z")]);
    writeFileSync(path.join(backup.dataDir, "groups.json"), JSON.stringify({ groups: [{ id: "11112222", name: "Mine", members: ["x"] }] }));
    const before = readFileSync(path.join(backup.dataDir, "messages", "scout.json"), "utf8");
    const summary = mergeSnapshot({ ...backup, snapshot: snap });
    expect(summary.backupDir).toContain(path.join(backup.dataDir, "sync-backups"));
    expect(readFileSync(path.join(summary.backupDir ?? "", "messages", "scout.json"), "utf8")).toBe(before);
    expect(readFileSync(path.join(summary.backupDir ?? "", "groups.json"), "utf8")).toContain("11112222");
    // A brand-new thread had nothing to copy.
    expect(existsSync(path.join(summary.backupDir ?? "", "messages", "group-ab12cd34.json"))).toBe(false);
    const empty = box();
    expect(mergeSnapshot({ ...empty, snapshot: snap }).backupDir).toBeNull();
    expect(existsSync(path.join(empty.dataDir, "sync-backups"))).toBe(false);
  });

  it("never overwrites an existing profile or a look that is already set", () => {
    const snap = buildSnapshot(seedLaptop());
    const backup = box();
    const dir = bot(backup.hermesHome, "scout", { "SOUL.md": "Different persona\n" });
    writeFileSync(path.join(backup.dataDir, "settings.json"), JSON.stringify({ schema: 3, theme: "light", bots: { scout: { displayName: "Mine", notifications: false, connectorAccounts: ["resend"] } } }));
    const summary = mergeSnapshot({ ...backup, snapshot: snap });
    expect(summary.botsCreated).toBe(0);
    expect(readFileSync(path.join(dir, "SOUL.md"), "utf8")).toBe("Different persona\n");
    expect(existsSync(path.join(dir, "profile.yaml"))).toBe(false);
    const settings = JSON.parse(readFileSync(path.join(backup.dataDir, "settings.json"), "utf8")) as { theme: string; bots: Record<string, Record<string, unknown>> };
    expect(settings.theme).toBe("light");
    expect(settings.bots.scout).toEqual({ displayName: "Mine", notifications: false, connectorAccounts: ["resend"], title: "Researcher", avatar: "avatars/scout.png", color: "#A78BFA", privateChats: true });
  });

  it("rejects bad slugs, bad messages and path traversal", () => {
    const backup = box();
    const good = msg("ok", "fine", "2026-12-01T00:00:00.000Z");
    const snapshot = {
      schema: 1,
      exportedAt: "",
      version: "",
      messages: {
        "../evil": [good],
        "a/b": [good],
        "": [good],
        fine: [good, { id: "x", role: "root", text: "t", createdAt: "2026-12-01T00:00:00.000Z" }, { id: "y", role: "user", text: "t", createdAt: "not a date" }, "junk"],
      },
      groups: [{ id: "../../etc", name: "x", members: ["a"] }, { id: "abcdefgh", name: "ok", members: ["../x", "fine"] }],
      bots: {
        "../escape": { soul: "pwned" },
        "a/b": { soul: "pwned" },
        "..": { soul: "pwned" },
        legit: { soul: "Fine persona", meta: { displayName: "Legit" } },
      },
    } as unknown as SyncSnapshot;
    const summary = mergeSnapshot({ ...backup, snapshot });
    expect(summary.rejected).toBe(10);
    expect(readdirSync(path.join(backup.dataDir, "messages"))).toEqual(["fine.json"]);
    expect(loadMessages(backup.dataDir, "fine").map((m) => m.id)).toEqual(["ok"]);
    expect(listGroups(backup.dataDir)).toEqual([{ id: "abcdefgh", name: "ok", members: ["fine"] }]);
    expect(readdirSync(path.join(backup.hermesHome, "profiles"))).toEqual(["legit"]);
    expect(existsSync(path.join(backup.hermesHome, "pwned"))).toBe(false);
    expect(() => mergeSnapshot({ ...backup, snapshot: { schema: 2 } })).toThrow();
    expect(() => mergeSnapshot({ ...backup, snapshot: null })).toThrow();
  });

  it("leaves protected profiles alone and refuses text that holds a secret", () => {
    const backup = box();
    const mail = bot(backup.hermesHome, "mail", { "SOUL.md": "Original mail persona\n" });
    const snapshot = {
      schema: 1, exportedAt: "", version: "", messages: {}, groups: [],
      bots: {
        mail: { soul: "Changed", profileYaml: "title: Changed\n", meta: { displayName: "Hacked" } },
        newmail: { soul: "password: hunter2hunter2" },
      },
    } as unknown as SyncSnapshot;
    const summary = mergeSnapshot({ ...backup, snapshot });
    expect(summary).toMatchObject({ botsCreated: 0, botsMetaFilled: 0 });
    expect(readFileSync(path.join(mail, "SOUL.md"), "utf8")).toBe("Original mail persona\n");
    expect(existsSync(path.join(mail, "profile.yaml"))).toBe(false);
    expect(existsSync(path.join(backup.hermesHome, "profiles", "newmail"))).toBe(false);
    expect(existsSync(path.join(backup.dataDir, "settings.json"))).toBe(false);
  });

  it("hands bot looks to the desk instead of editing settings.json when asked", () => {
    const snap = buildSnapshot(seedLaptop());
    const backup = box();
    const seen: Record<string, unknown>[] = [];
    mergeSnapshot({ ...backup, snapshot: snap, localBots: () => ({}), applyBotMeta: (fills) => seen.push(fills) });
    expect(seen).toEqual([{ scout: { displayName: "Scout", title: "Researcher", avatar: "avatars/scout.png", color: "#A78BFA", privateChats: true } }]);
    expect(existsSync(path.join(backup.dataDir, "settings.json"))).toBe(false);
  });
});
