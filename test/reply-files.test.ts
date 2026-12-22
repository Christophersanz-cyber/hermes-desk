import { existsSync, mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  attachmentContentType,
  collectReplyFiles,
  findReplyFiles,
  isImageTool,
  pathCandidates,
  servableAttachment,
  stripDeliveredMedia,
} from "../src/hermes/reply-files";
import { Companion, type CompanionDesk } from "../src/main/mobile-server";
import { DEFAULT_MODEL_CHOICE } from "../src/shared/models";
import type { DeskMessage } from "../src/shared/types";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function layout() {
  const root = mkdtempSync(path.join(tmpdir(), "mybot-reply-files-"));
  const home = path.join(root, ".hermes");
  const scratch = path.join(home, "cache", "scratch");
  const outside = path.join(root, "outside");
  const data = path.join(root, "data");
  mkdirSync(scratch, { recursive: true });
  mkdirSync(outside, { recursive: true });
  const image = path.join(scratch, "test.png");
  writeFileSync(image, PNG);
  return { root, home, scratch, outside, data, image };
}

describe("reply files", () => {
  it("reads paths from MEDIA tags, markdown, backticks and plain text", () => {
    const found = pathCandidates("Saved to /home/mybot/.hermes/cache/scratch/test.png.\nMEDIA:/tmp/a.png\n![x](/tmp/b.png) and `~/out/c.pdf`");
    expect(found).toContain("/home/mybot/.hermes/cache/scratch/test.png");
    expect(found).toContain("/tmp/a.png");
    expect(found).toContain("/tmp/b.png");
    expect(found).toContain("~/out/c.pdf");
  });

  it("takes a named image inside the Hermes folder", () => {
    const { home, image } = layout();
    const result = findReplyFiles({ text: `Here it is: ${image}.`, since: Date.now() - 1000, roots: [home] });
    expect(result.files.map((file) => file.name)).toEqual(["test.png"]);
  });

  it("takes new images from a folder the reply names, and skips older ones", () => {
    const { home, scratch } = layout();
    const old = path.join(scratch, "old.png");
    writeFileSync(old, PNG);
    utimesSync(old, new Date(0), new Date(0));
    const result = findReplyFiles({ text: `It is in ${scratch}`, since: Date.now() - 1000, roots: [home] });
    expect(result.files.map((file) => file.name)).toEqual(["test.png"]);
  });

  it("refuses files outside the roots, symlinks that leave them, and other kinds", () => {
    const { home, scratch, outside } = layout();
    const secret = path.join(outside, "secret.png");
    writeFileSync(secret, PNG);
    symlinkSync(secret, path.join(scratch, "link.png"));
    writeFileSync(path.join(home, "auth.json"), "{}");
    writeFileSync(path.join(home, ".env"), "KEY=1");
    const text = [secret, path.join(scratch, "link.png"), path.join(home, "auth.json"), path.join(home, ".env")].join("\n");
    expect(findReplyFiles({ text, since: 0, roots: [home] }).files).toEqual([]);
  });

  it("looks in the cache for a new image when an image tool ran and the reply named nothing", () => {
    const { home } = layout();
    const result = findReplyFiles({ text: "Done!", since: Date.now() - 1000, roots: [home], cacheDirs: [path.join(home, "cache")], imageToolRan: true });
    expect(result.files.map((file) => file.name)).toEqual(["test.png"]);
    expect(findReplyFiles({ text: "Done!", since: Date.now() - 1000, roots: [home], cacheDirs: [path.join(home, "cache")] }).files).toEqual([]);
  });

  it("copies files under the chat's attachments and drops delivered MEDIA tags", () => {
    const { home, data, image } = layout();
    const result = collectReplyFiles(data, "hermes", { text: `Here you go.\nMEDIA:${image}\n\n\nEnjoy.`, since: Date.now() - 1000, roots: [home] });
    expect(result.attachments).toHaveLength(1);
    expect(result.attachments[0].name).toBe("test.png");
    expect(result.attachments[0].bytes).toBe(PNG.length);
    expect(result.attachments[0].path.startsWith(path.join(data, "attachments", "hermes", "replies"))).toBe(true);
    expect(existsSync(result.attachments[0].path)).toBe(true);
    expect(result.text).toBe("Here you go.\n\nEnjoy.");
    expect(stripDeliveredMedia("a MEDIA:/x/y.png b", ["/x/z.png"])).toBe("a MEDIA:/x/y.png b");
  });

  it("knows image tools and content types, and serves only Elevate OS's own attachments", () => {
    expect(isImageTool("image_generate")).toBe(true);
    expect(isImageTool("terminal")).toBe(false);
    expect(attachmentContentType("a.PNG")).toBe("image/png");
    expect(attachmentContentType("a.bin")).toBe("application/octet-stream");
    const { data, image } = layout();
    expect(servableAttachment(data, image)).toBeNull();
    const copied = collectReplyFiles(data, "hermes", { text: image, since: 0, roots: [path.dirname(path.dirname(image))] }).attachments[0];
    expect(servableAttachment(data, copied.path)).not.toBeNull();
  });

  it("lets a paired phone download a reply image, and nothing else", async () => {
    const { home, data, image } = layout();
    const copied = collectReplyFiles(data, "front-desk", { text: image, since: 0, roots: [home] }).attachments[0];
    const message: DeskMessage = {
      id: "reply-1",
      role: "assistant",
      text: "Here is your test image.",
      createdAt: new Date().toISOString(),
      parentId: null,
      attachments: [copied, { name: "secret.png", path: image }],
      reactions: [],
    };
    const desk: CompanionDesk = {
      listBots: () => [{ slug: "front-desk", displayName: "Front desk", title: "", avatar: "F", pinned: false, hidden: false, preview: "", protected: false, unread: 0 }],
      messages: () => [message],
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
    };
    const companion = new Companion({ dataDir: data, staticDir: path.resolve("mobile"), version: "0.12.6", accountName: () => "Christopher", tools: () => [], desk });
    await companion.setEnabled(true);
    try {
      const port = companion.status().port;
      await companion.openPairing(`http://127.0.0.1:${port}/`);
      const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
      const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const token = String((await pair.json() as { token?: string }).token ?? "");
      const headers = { authorization: `Bearer ${token}` };
      const listed = await (await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk`, { headers })).json() as { messages: { attachments: { name: string; image: boolean; served: boolean }[] }[] };
      expect(listed.messages[0].attachments).toEqual([
        { name: "test.png", bytes: PNG.length, image: true, served: true },
        { name: "secret.png", bytes: 0, image: true, served: false },
      ]);
      const unauthorized = await fetch(`http://127.0.0.1:${port}/api/attachment?slug=front-desk&id=reply-1&index=0`);
      expect(unauthorized.status).toBe(401);
      const ok = await fetch(`http://127.0.0.1:${port}/api/attachment?slug=front-desk&id=reply-1&index=0`, { headers });
      expect(ok.status).toBe(200);
      expect(ok.headers.get("content-type")).toBe("image/png");
      expect(Buffer.from(await ok.arrayBuffer()).equals(PNG)).toBe(true);
      const outside = await fetch(`http://127.0.0.1:${port}/api/attachment?slug=front-desk&id=reply-1&index=1`, { headers });
      expect(outside.status).toBe(404);
      const missing = await fetch(`http://127.0.0.1:${port}/api/attachment?slug=front-desk&id=nope&index=0`, { headers });
      expect(missing.status).toBe(404);
    } finally {
      await companion.shutdown();
    }
  });
});
