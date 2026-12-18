import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildSnapshot, mergeSnapshot, recordClearedChat } from "../src/hermes/backup-sync";
import { claudeDesktopLaunch } from "../src/hermes/claude-desktop";
import { callConnector } from "../src/hermes/connector-api";
import { createGroup, listGroups, removeGroup } from "../src/hermes/groups";
import { loadMessages, saveMessages } from "../src/hermes/messages";
import { fileKeyCipher } from "../src/hermes/secret-box";
import { createDesk } from "../src/hermes/service";
import { cliInvocation } from "../src/hermes/tool-run";
import { extractEdgeAudio } from "../src/main/voice-engine";
import { routeRequest } from "../src/shared/planner";
import type { DeskMessage } from "../src/shared/types";

function makeTemp() {
  const root = mkdtempSync(path.join(tmpdir(), "mybot-audit-"));
  const dataDir = path.join(root, "data");
  const hermesHome = path.join(root, "hermes");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(path.join(hermesHome, "profiles"), { recursive: true });
  return { root, dataDir, hermesHome };
}

function makeMsg(id: string, text: string, createdAt: string): DeskMessage {
  return { id, role: "user", text, createdAt, parentId: null, attachments: [], reactions: [] };
}

describe("v0.15.8 audit fixes", () => {
  it("MB-02: fileKeyCipher encrypts and decrypts with a persisted 0600 key", () => {
    const { dataDir } = makeTemp();
    const cipher1 = fileKeyCipher(dataDir);
    const sealed = cipher1.encrypt("my-oauth-token-123");
    expect(sealed.startsWith("gcm1:")).toBe(true);
    expect(sealed).not.toContain("my-oauth-token-123");
    const cipher2 = fileKeyCipher(dataDir);
    expect(cipher2.decrypt(sealed)).toBe("my-oauth-token-123");
  });

  it("MB-03: backup sync preserves privateChats, uploaded avatars, newer SOUL.md, memories/skills/pages/routines, and deletion tombstones", () => {
    const src = makeTemp();
    const dst = makeTemp();
    const botDir = path.join(src.hermesHome, "profiles", "scout");
    mkdirSync(path.join(botDir, "memories"), { recursive: true });
    mkdirSync(path.join(botDir, "skills", "brief"), { recursive: true });
    writeFileSync(path.join(botDir, "profile.yaml"), "title: Scout\n");
    writeFileSync(path.join(botDir, "SOUL.md"), "Updated Scout persona\n");
    const future = new Date(Date.now() + 60_000);
    utimesSync(path.join(botDir, "SOUL.md"), future, future);
    writeFileSync(path.join(botDir, "memories", "MEMORY.md"), "- Remembers deals\n");
    writeFileSync(path.join(botDir, "skills", "brief", "SKILL.md"), "# Brief skill\n");
    mkdirSync(path.join(src.dataDir, "avatars"), { recursive: true });
    writeFileSync(path.join(src.dataDir, "avatars", "scout.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    writeFileSync(path.join(src.dataDir, "shared-memory.json"), JSON.stringify({ facts: [{ id: "f1", text: "Always high contrast", updatedAt: "2026-12-18T10:00:00.000Z" }] }));
    writeFileSync(path.join(src.dataDir, "routines.json"), JSON.stringify({ routines: [{ id: "abcd1234", slug: "scout", name: "Morning", match: "morning", prompt: "Summarize", enabled: true }] }));
    mkdirSync(path.join(src.dataDir, "pages"), { recursive: true });
    writeFileSync(path.join(src.dataDir, "pages", "plan-1.json"), JSON.stringify({ id: "plan-1", title: "Plan" }));
    writeFileSync(path.join(src.dataDir, "settings.json"), JSON.stringify({
      bots: { scout: { displayName: "Scout", avatar: "avatars/scout.png", privateChats: true } },
    }));

    // Seed destination with an older SOUL.md, a cleared chat, and a group that will be deleted on src.
    const dstBot = path.join(dst.hermesHome, "profiles", "scout");
    mkdirSync(dstBot, { recursive: true });
    writeFileSync(path.join(dstBot, "SOUL.md"), "Old Scout persona\n");
    saveMessages(dst.dataDir, "scout", [makeMsg("old-1", "should be cleared", "2026-12-18T08:00:00.000Z")]);
    recordClearedChat(src.dataDir, "scout", "2026-12-18T09:00:00.000Z");

    const grp = createGroup(src.dataDir, "Temp Group", ["scout"]);
    writeFileSync(path.join(dst.dataDir, "groups.json"), JSON.stringify({ groups: [grp] }));
    removeGroup(src.dataDir, grp.id);

    const snap = buildSnapshot(src);
    mergeSnapshot({ ...dst, snapshot: snap });

    expect(readFileSync(path.join(dstBot, "SOUL.md"), "utf8")).toBe("Updated Scout persona\n");
    expect(readFileSync(path.join(dstBot, "memories", "MEMORY.md"), "utf8")).toContain("Remembers deals");
    expect(readFileSync(path.join(dstBot, "skills", "brief", "SKILL.md"), "utf8")).toContain("Brief skill");
    expect(existsSync(path.join(dst.dataDir, "avatars", "scout.png"))).toBe(true);
    expect(existsSync(path.join(dst.dataDir, "pages", "plan-1.json"))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dst.dataDir, "shared-memory.json"), "utf8")).facts).toHaveLength(1);
    expect(JSON.parse(readFileSync(path.join(dst.dataDir, "routines.json"), "utf8")).routines).toHaveLength(1);
    const dstSettings = JSON.parse(readFileSync(path.join(dst.dataDir, "settings.json"), "utf8"));
    expect(dstSettings.bots.scout.privateChats).toBe(true);
    expect(dstSettings.bots.scout.avatar).toBe("avatars/scout.png");
    // Tombstones keep cleared chat empty and deleted group gone.
    expect(loadMessages(dst.dataDir, "scout")).toEqual([]);
    expect(listGroups(dst.dataDir)).toEqual([]);
  });

  it("MB-09: updateMessage and setReaction accept group-* slugs", () => {
    const { dataDir, hermesHome } = makeTemp();
    const desk = createDesk({ dataDir, env: { ...process.env, HERMES_HOME: hermesHome } });
    const group = createGroup(dataDir, "Team", ["my-bot"]);
    const slug = `group-${group.id}`;
    saveMessages(dataDir, slug, [makeMsg("m1", "hello team", "2026-12-18T10:00:00.000Z")]);
    expect(desk.updateMessage(slug, "m1", { text: "updated team" })?.text).toBe("updated team");
    const reacted = desk.setReaction(slug, "m1", "👍");
    expect(reacted[0]?.reactions).toContain("👍");
  });

  it("MB-10: cliInvocation honors brainAccess level", () => {
    const ro = cliInvocation("claude", "claude-sonnet-4-6", "inspect", "", "readonly");
    const full = cliInvocation("claude", "claude-sonnet-4-6", "inspect", "", "full");
    expect(ro.args).not.toEqual(full.args);
    const codexRo = cliInvocation("codex", "", "inspect", "", "readonly");
    expect(codexRo.args).toContain("read-only");
  });

  it("MB-11: Gmail read decodes body, Outlook free returns real slots, Outlook send splits recipients, Drive handles binary, planner drops dead routes", async () => {
    const encoded = Buffer.from("Hello Christopher, full body here.", "utf8").toString("base64url");
    const gmailRead = await callConnector({
      connectorId: "gmail",
      action: "read",
      input: "id: t-1",
      token: "tok",
      fetchImpl: (async () => new Response(JSON.stringify({
        messages: [{
          payload: {
            headers: [{ name: "Subject", value: "Deal Update" }, { name: "From", value: "alice@example.com" }],
            mimeType: "text/plain",
            body: { data: encoded },
          },
        }],
      }), { status: 200 })) as typeof fetch,
    });
    expect(gmailRead).toContain("Deal Update");
    expect(gmailRead).toContain("Hello Christopher, full body here.");

    const outlookFree = await callConnector({
      connectorId: "outlook-calendar",
      action: "free",
      input: "start: 2026-12-18T14:00:00.000Z\nend: 2026-12-18T17:00:00.000Z",
      token: "tok",
      fetchImpl: (async () => new Response(JSON.stringify({
        value: [{
          scheduleItems: [{
            status: "busy",
            subject: "Client Call",
            start: { dateTime: "2026-12-18T15:00:00.000Z" },
            end: { dateTime: "2026-12-18T16:00:00.000Z" },
          }],
        }],
      }), { status: 200 })) as typeof fetch,
    });
    expect(outlookFree).toContain("1 busy block(s)");
    expect(outlookFree).toContain("Client Call");
    expect(outlookFree).toContain("Free:");

    let sentPayload: unknown = null;
    const outlookSend = await callConnector({
      connectorId: "outlook",
      action: "send",
      input: "to: a@example.com, b@example.com; c@example.com\nsubject: Hi\nbody: Test",
      token: "tok",
      fetchImpl: (async (_url, init) => {
        sentPayload = JSON.parse(String(init?.body ?? "{}"));
        return new Response("", { status: 202 });
      }) as typeof fetch,
    });
    expect(outlookSend).toBe("Sent the message.");
    const recipients = (sentPayload as { message: { toRecipients: { emailAddress: { address: string } }[] } }).message.toRecipients;
    expect(recipients.map((r) => r.emailAddress.address)).toEqual(["a@example.com", "b@example.com", "c@example.com"]);

    const pdfBytes = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(600, 0)]);
    const driveBin = await callConnector({
      connectorId: "gdrive",
      action: "download",
      input: "id: file-99",
      token: "tok",
      fetchImpl: (async () => new Response(pdfBytes, {
        status: 200,
        headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="report.pdf"' },
      })) as typeof fetch,
    });
    expect(driveBin).toContain("Downloaded binary file");
    expect(driveBin).toContain("report.pdf");
    expect(driveBin).toContain("application/pdf");

    const dead = routeRequest("check agentmail and wix and twitter", []);
    expect(dead.steps).toEqual([]);
  });

  it("MB-12: claudeDesktopLaunch includes ELECTRON_RUN_AS_NODE and mcp-stdio.js", () => {
    const entry = claudeDesktopLaunch("C:\\My Bot\\MyBot.exe", "C:\\My Bot\\app", true, "C:\\data");
    expect(entry.env).toEqual({ ELECTRON_RUN_AS_NODE: "1" });
    expect(entry.args[0]).toContain("mcp-stdio.js");
    expect(entry.args).toContain("--mcp-stdio");
  });

  it("MB-14: extractEdgeAudio parses binary frames using 2-byte big-endian header length", () => {
    const header = Buffer.from("X-RequestId:abc\r\nContent-Type:audio/mpeg\r\nPath:audio\r\n", "utf8");
    const audio = Buffer.from([0xff, 0xfb, 0x90, 0x64, 0x01, 0x02]);
    const lenBuf = Buffer.alloc(2);
    lenBuf.writeUInt16BE(header.length, 0);
    const frame = Buffer.concat([lenBuf, header, audio]);
    const parsed = extractEdgeAudio(frame);
    expect(parsed.done).toBe(false);
    expect(parsed.audio?.equals(audio)).toBe(true);
    expect(extractEdgeAudio(Buffer.from("Path:turn.end\r\n", "utf8")).done).toBe(true);
  });
});
