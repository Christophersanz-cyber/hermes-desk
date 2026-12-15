import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BackupSyncClient, cleanBackupUrl } from "../src/hermes/backup-sync-client";
import { saveMessages } from "../src/hermes/messages";
import type { DeskMessage } from "../src/shared/types";
import { addBot, pairingCode, startNode, type TestNode } from "./helpers-backup-sync";

const nodes: TestNode[] = [];
const clients: BackupSyncClient[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) client.stop();
  await Promise.all(nodes.splice(0).map((node) => node.companion.shutdown()));
});

function msg(id: string, text: string, at: string, role: DeskMessage["role"] = "user"): DeskMessage {
  return { id, role, text, createdAt: at, parentId: null, attachments: [], reactions: [], };
}

function clientFor(laptop: TestNode): BackupSyncClient {
  const client = new BackupSyncClient({
    dataDir: laptop.dataDir,
    hermesHome: () => laptop.desk.getSettings().hermesHome,
    version: "0.15.2",
    applyBotMeta: (fills) => laptop.desk.applySyncedBotMeta(fills),
    localBots: () => laptop.desk.getSettings().bots,
  });
  clients.push(client);
  return client;
}

async function listed(node: TestNode, token: string, route: string): Promise<unknown> {
  return (await fetch(`${node.base}${route}`, { headers: { authorization: `Bearer ${token}` } })).json();
}

describe("backup sync client", () => {
  it("tidies the address", () => {
    expect(cleanBackupUrl("100.64.0.2:18791")).toBe("http://100.64.0.2:18791");
    expect(cleanBackupUrl(" https://box.tail1234.ts.net/mybot/ ")).toBe("https://box.tail1234.ts.net");
    expect(cleanBackupUrl("ftp://x")).toBeNull();
    expect(cleanBackupUrl("")).toBeNull();
  });

  it("keeps the backup and the laptop carrying the same chats, groups and bots", async () => {
    const laptop = await startNode("laptop");
    const backup = await startNode("backup");
    nodes.push(laptop, backup);
    addBot(laptop.hermesHome, "scout", { "SOUL.md": "You are Scout.\n", "profile.yaml": "title: Researcher\n" });
    saveMessages(laptop.dataDir, "scout", [msg("a1", "hello", "2026-12-01T10:00:00.000Z"), msg("a2", "hi there", "2026-12-01T10:00:05.000Z", "assistant")]);
    saveMessages(laptop.dataDir, "my-bot", [msg("m1", "plan my day", "2026-12-01T09:00:00.000Z")]);
    const group = laptop.desk.addGroup("Morning", ["scout"]);
    saveMessages(laptop.dataDir, `group-${group.id}`, [msg("g1", "team update", "2026-12-01T11:00:00.000Z")]);
    // A chat that only the backup has (the phone talked to it while the laptop was off).
    addBot(backup.hermesHome, "night", { "SOUL.md": "Night owl\n" });
    saveMessages(backup.dataDir, "night", [msg("n1", "while you were away", "2026-12-01T03:00:00.000Z", "assistant")]);

    const client = clientFor(laptop);
    expect(client.status()).toMatchObject({ configured: false, enabled: false });
    expect((await client.syncNow()).lastSyncAt).toBeNull();

    await expect(client.pair(backup.base, "WRONG-CODE")).rejects.toThrow(/not valid/i);
    const paired = await client.pair(backup.base, await pairingCode(backup));
    expect(paired).toMatchObject({ configured: true, enabled: true });
    const status = await client.syncNow();
    expect(status.lastError).toBeNull();
    expect(status.lastSyncAt).not.toBeNull();

    // The backup lists the same bots and messages through the phone routes.
    const backupDevice = backup.companion.store.list().find((device) => device.name === "Laptop sync");
    expect(backupDevice).toBeTruthy();
    const token = JSON.parse(readFileSync(path.join(laptop.dataDir, "backup-sync.json"), "utf8")).token as string;
    const bots = await listed(backup, token, "/api/bots") as { bots: { slug: string; preview: string }[] };
    expect(bots.bots.map((bot) => bot.slug)).toEqual(expect.arrayContaining(["scout", "night"]));
    expect(bots.bots.find((bot) => bot.slug === "scout")?.preview).toBe("hi there");
    const scout = await listed(backup, token, "/api/messages?slug=scout") as { messages: { id: string }[] };
    expect(scout.messages.map((m) => m.id)).toEqual(["a1", "a2"]);
    const groups = await listed(backup, token, "/api/groups") as { groups: { id: string }[] };
    expect(groups.groups.map((g) => g.id)).toEqual([group.id]);
    const thread = await listed(backup, token, `/api/group/messages?id=${group.id}`) as { messages: { id: string }[] };
    expect(thread.messages.map((m) => m.id)).toEqual(["g1"]);

    // And the laptop got the backup-only bot and chat.
    expect(laptop.desk.listBots().map((bot) => bot.slug)).toContain("night");
    expect(laptop.desk.messages("night").map((m) => m.id)).toEqual(["n1"]);
    // Nothing on the laptop was lost.
    expect(laptop.desk.messages("scout").map((m) => m.id)).toEqual(["a1", "a2"]);

    // The token file is private and a second pass changes nothing.
    if (process.platform !== "win32") expect(statSync(path.join(laptop.dataDir, "backup-sync.json")).mode & 0o077).toBe(0);
    const second = await client.syncNow();
    expect(second.lastSummary).toMatchObject({ messagesAdded: 0, botsCreated: 0, groupsAdded: 0 });
  });

  it("records the error and never throws when the backup is unreachable or the token is revoked", async () => {
    const laptop = await startNode("laptop");
    const backup = await startNode("backup");
    nodes.push(laptop, backup);
    const client = clientFor(laptop);
    await client.pair(backup.base, await pairingCode(backup));
    for (const device of backup.companion.store.list()) backup.companion.revoke(device.id);
    const revoked = await client.syncNow();
    expect(revoked.lastError).toMatch(/set it up again/i);
    expect(revoked.lastSyncAt).toBeNull();
    await backup.companion.shutdown();
    const down = await client.syncNow();
    expect(down.lastError).toBeTruthy();
    expect(JSON.parse(readFileSync(path.join(laptop.dataDir, "backup-sync.json"), "utf8")).lastError).toBeTruthy();
  });

  it("does nothing while switched off, and the toggle needs a set-up first", async () => {
    const laptop = await startNode("laptop");
    nodes.push(laptop);
    const client = clientFor(laptop);
    expect(client.setEnabled(true).enabled).toBe(false);
    writeFileSync(path.join(laptop.dataDir, "backup-sync.json"), JSON.stringify({ url: "http://127.0.0.1:9", token: "x", enabled: false }));
    const again = clientFor(laptop);
    expect(again.status()).toMatchObject({ configured: true, enabled: false });
    expect(existsSync(path.join(laptop.dataDir, "sync-backups"))).toBe(false);
  });
});
