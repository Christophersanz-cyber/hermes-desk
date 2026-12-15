import { afterEach, describe, expect, it } from "vitest";
import { listGroups } from "../src/hermes/groups";
import { loadMessages, saveMessages } from "../src/hermes/messages";
import type { SyncSnapshot } from "../src/hermes/backup-sync";
import type { DeskMessage } from "../src/shared/types";
import { addBot, pairToken, startNode, type TestNode } from "./helpers-backup-sync";
import { writeFileSync } from "node:fs";
import path from "node:path";

const nodes: TestNode[] = [];
afterEach(async () => {
  await Promise.all(nodes.splice(0).map((node) => node.companion.shutdown()));
});

function msg(id: string, text: string, at: string): DeskMessage {
  return { id, role: "user", text, createdAt: at, parentId: null, attachments: [], reactions: [] };
}

describe("backup sync routes", () => {
  it("export on one computer, import on another, over HTTP with a paired token", async () => {
    const laptop = await startNode("laptop");
    const backup = await startNode("backup");
    nodes.push(laptop, backup);
    addBot(laptop.hermesHome, "scout", { "SOUL.md": "You are Scout.\n", "profile.yaml": "title: Researcher\n", ".env": "KEY=sk-secretsecret\n" });
    saveMessages(laptop.dataDir, "scout", [msg("a1", "hello", "2026-12-01T10:00:00.000Z")]);
    writeFileSync(path.join(laptop.dataDir, "groups.json"), JSON.stringify({ groups: [{ id: "ab12cd34", name: "Morning", members: ["scout"] }] }));

    const laptopToken = await pairToken(laptop);
    const backupToken = await pairToken(backup);
    const exported = await fetch(`${laptop.base}/api/sync/export`, { headers: { authorization: `Bearer ${laptopToken}` } });
    expect(exported.status).toBe(200);
    const snapshot = await exported.json() as SyncSnapshot;
    expect(snapshot.schema).toBe(1);
    expect(JSON.stringify(snapshot)).not.toContain("sk-secretsecret");

    const imported = await fetch(`${backup.base}/api/sync/import`, {
      method: "POST",
      headers: { authorization: `Bearer ${backupToken}`, "content-type": "application/json" },
      body: JSON.stringify(snapshot),
    });
    expect(imported.status).toBe(200);
    const body = await imported.json() as { ok: boolean; summary: { messagesAdded: number; botsCreated: number; groupsAdded: number } };
    expect(body).toMatchObject({ ok: true, summary: { messagesAdded: 1, botsCreated: 1, groupsAdded: 1 } });
    expect(loadMessages(backup.dataDir, "scout").map((m) => m.id)).toEqual(["a1"]);
    expect(listGroups(backup.dataDir)).toHaveLength(1);
    // The backup's bot list and chat lists pick the import up straight away.
    const bots = await (await fetch(`${backup.base}/api/bots`, { headers: { authorization: `Bearer ${backupToken}` } })).json() as { bots: { slug: string; preview: string }[] };
    expect(bots.bots.find((bot) => bot.slug === "scout")?.preview).toBe("hello");

    const again = await (await fetch(`${backup.base}/api/sync/import`, {
      method: "POST", headers: { authorization: `Bearer ${backupToken}`, "content-type": "application/json" }, body: JSON.stringify(snapshot),
    })).json() as { summary: { messagesAdded: number; botsCreated: number } };
    expect(again.summary).toMatchObject({ messagesAdded: 0, botsCreated: 0 });
  });

  it("needs a paired device and refuses a snapshot it cannot read", async () => {
    const node = await startNode("auth");
    nodes.push(node);
    expect((await fetch(`${node.base}/api/sync/export`)).status).toBe(401);
    expect((await fetch(`${node.base}/api/sync/export`, { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
    expect((await fetch(`${node.base}/api/sync/import`, { method: "POST", body: "{}" })).status).toBe(401);
    const token = await pairToken(node);
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    expect((await fetch(`${node.base}/api/sync/import`, { method: "POST", headers, body: "{}" })).status).toBe(400);
    expect((await fetch(`${node.base}/api/sync/import`, { method: "POST", headers, body: "not json" })).status).toBe(400);
    expect((await fetch(`${node.base}/api/sync/export`, { headers })).status).toBe(200);
  });
});
