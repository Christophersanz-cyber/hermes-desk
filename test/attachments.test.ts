import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  ATTACHMENT_LIMIT_TEXT,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPE,
  PDF_MAX_BYTES,
  attachmentNote,
  attachmentTooLarge,
  extractText,
  formatBytes,
  joinPdfPages,
  localFileDecision,
  savePhoneAttachments,
} from "../src/hermes/attachments";
import { createDesk } from "../src/hermes/service";
import { Companion } from "../src/main/mobile-server";
import type { Runner } from "../src/hermes/runner";
import { assertHermesArgs } from "../src/hermes/guard";
import type { ModelAvailability } from "../src/shared/models";

const INVOICE = "FAKE invoice for Northwind Clinic. Total due is 42 dollars. Not a real bill.";
const REFERRAL = "FAKE referral from Dr. Patel. Follow up in two weeks. Not a real chart.";
const SHEET = "FAKE clinic\tNorthwind\n42";
const NOTE = "FAKE note for Harbor Dental. The checkup code is 42.";
const KEY = "not-a-real-key";

const servers: { shutdown: () => Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((item) => item.shutdown()));
});

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "mybot-attach-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(home, "profiles"), { recursive: true });
  mkdirSync(data, { recursive: true });
  return { home, data };
}

function writeProfile(home: string, slug: string) {
  const dir = path.join(home, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SOUL.md"), `${slug} soul\n`);
}

function tinyPdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(body));
    body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body);
}

function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const localBuf = Buffer.concat([local, nameBuf, data]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(localBuf);
    centrals.push(Buffer.concat([central, nameBuf]));
    offset += localBuf.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function docx(text: string): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`;
  return zip({ "word/document.xml": xml });
}

function xlsx(): Buffer {
  const shared = `<?xml version="1.0"?><sst><si><t>FAKE clinic</t></si><si><t>Northwind</t></si></sst>`;
  const sheet = `<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>42</v></c></row></sheetData></worksheet>`;
  return zip({ "xl/sharedStrings.xml": shared, "xl/worksheets/sheet1.xml": sheet });
}

const availability: ModelAvailability = {
  claude: false,
  claudeModels: [],
  chatgpt: true,
  chatgptModels: ["chatgpt"],
  grok: false,
  grokModels: [],
  nous: false,
  ollama: false,
  ollamaModels: [],
};

describe("attachment text", () => {
  it("reads a PDF, a Word document, a spreadsheet, and plain text", async () => {
    const pdf = await extractText("FAKE-invoice.pdf", tinyPdf(INVOICE));
    expect(pdf).toContain("Total due is 42 dollars");
    expect(pdf).toContain("-- 1 of 1 --");
    expect(await extractText("FAKE-referral.docx", docx(REFERRAL))).toContain("Follow up in two weeks");
    expect(await extractText("FAKE-sheet.xlsx", xlsx())).toBe(SHEET);
    expect(await extractText("FAKE-note.txt", Buffer.from(NOTE))).toContain("Harbor Dental");
    expect(await extractText("FAKE.csv", Buffer.from("name,total\nNorthwind,42\n"))).toContain("Northwind,42");
    expect(await extractText("photo.jpg", Buffer.from([0xff, 0xd8, 0xff]))).toBe("");
  });

  it("reads Chromium, LibreOffice, and literal PDFs, and rejects glyph junk", async () => {
    const chromium = await extractText("chromium-recipe.pdf", readFileSync(path.join("test/fixtures", "chromium-recipe.pdf")));
    expect(chromium).toContain("Kale, cucumber");
    expect(chromium).toContain("Golden milk");
    expect(chromium).toContain("-- 1 of 1 --");
    const two = await extractText("chromium-two.pdf", readFileSync(path.join("test/fixtures", "chromium-two.pdf")));
    expect(two).toContain("-- 1 of 2 --");
    expect(two).toContain("-- 2 of 2 --");
    expect(two).toContain("Soak almonds overnight");
    const office = await extractText("libreoffice-recipe.pdf", readFileSync(path.join("test/fixtures", "libreoffice-recipe.pdf")));
    expect(office).toContain("Carrot ginger soup");
    expect(office).toContain("Spinach salad");
    const literal = await extractText("literal-recipe.pdf", readFileSync(path.join("test/fixtures", "literal-recipe.pdf")));
    expect(literal).toContain("Kale cucumber lemon ginger");
    const junk = await extractText("junk-glyphs.pdf", readFileSync(path.join("test/fixtures", "junk-glyphs.pdf")));
    expect(junk).toBe("");
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-junk-"));
    const junkPath = path.join(dir, "junk-glyphs.pdf");
    writeFileSync(junkPath, readFileSync(path.join("test/fixtures", "junk-glyphs.pdf")));
    const note = await attachmentNote([{ name: "junk-glyphs.pdf", path: junkPath }]);
    expect(note).toContain("No readable text could be extracted from this PDF");
    expect(note).toContain(junkPath);
    expect(note).not.toContain("Extracted text:");
    const clipped = joinPdfPages(["alpha ".repeat(2000), "beta ".repeat(2000)], 500);
    expect(clipped).toContain("-- 1 of 2 --");
    expect(clipped).toContain("Stopped on page 1 of 2.");
  });

  it("puts the extracted text in the same prompt block the desktop chat sends", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-note-"));
    const pdf = path.join(dir, "FAKE-invoice.pdf");
    const word = path.join(dir, "FAKE-referral.docx");
    writeFileSync(pdf, tinyPdf(INVOICE));
    writeFileSync(word, docx(REFERRAL));
    const note = await attachmentNote([
      { name: "FAKE-invoice.pdf", path: pdf },
      { name: "FAKE-referral.docx", path: word },
    ]);
    expect(note).toContain("Attached on this computer:");
    expect(note).toContain(INVOICE);
    expect(note).toContain(REFERRAL);
    expect(note).toContain(pdf);
    expect(note).not.toContain(KEY);
  });

  it("uses one size limit for the desktop picker and a phone upload", () => {
    expect(localFileDecision("FAKE-invoice.pdf", 1200)).toBe("ok");
    expect(localFileDecision(".env", 20)).toBe("skip");
    expect(localFileDecision("secrets.env", 20)).toBe("skip");
    expect(localFileDecision("big.pdf", ATTACHMENT_MAX_BYTES + 1)).toBe("ok");
    expect(localFileDecision("big.pdf", PDF_MAX_BYTES + 1)).toBe("large");
    expect(localFileDecision("big.txt", ATTACHMENT_MAX_BYTES + 1)).toBe("large");
    expect(localFileDecision("empty.txt", 0)).toBe("empty");
    expect(attachmentTooLarge("FAKE-invoice.pdf")).toBe(`FAKE-invoice.pdf is too large. ${ATTACHMENT_LIMIT_TEXT}`);
    expect(attachmentTooLarge("../secret")).toBe(`That file is too large. ${ATTACHMENT_LIMIT_TEXT}`);
    expect(formatBytes(18432)).toBe("18 KB");
    const { data } = tempHome();
    expect(() => savePhoneAttachments(data, "front-desk", [{ name: "notes.exe", base64: Buffer.from("nope").toString("base64") }])).toThrow(ATTACHMENT_TYPE);
    expect(() => savePhoneAttachments(data, "front-desk", [{ name: "big.txt", base64: Buffer.alloc(ATTACHMENT_MAX_BYTES + 1).toString("base64") }])).toThrow(ATTACHMENT_LIMIT_TEXT);
    expect(() => savePhoneAttachments(data, "front-desk", [{ name: "big.pdf", base64: Buffer.alloc(PDF_MAX_BYTES + 1).toString("base64") }])).toThrow(ATTACHMENT_LIMIT_TEXT);
    expect(existsSync(path.join(data, "attachments"))).toBe(false);
    const files = Array.from({ length: 9 }, (_, i) => ({ name: `n${i}.txt`, base64: Buffer.from("x").toString("base64") }));
    expect(() => savePhoneAttachments(data, "front-desk", files)).toThrow(/8 files/);
  });

  it("puts the earlier PDF text back into a follow-up prompt", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    const prompts: string[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") },
      runner: { async run(args) { assertHermesArgs(args); return { code: 0, stdout: "", stderr: "" }; } },
      readOpenAIKey: async () => KEY,
      modelAvailability: async () => availability,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { messages?: { content?: string }[] };
        prompts.push((body.messages ?? []).map((message) => message.content ?? "").join("\n"));
        return new Response(JSON.stringify({ choices: [{ message: { content: "Soak the almonds tonight." } }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    desk.updateSettings({
      useChatgptSubscription: false,
      fallback: { enabled: false, order: ["chatgpt"] },
      chatModels: { "front-desk": { mode: "manual", provider: "chatgpt", model: "chatgpt" } },
    });
    const pdf = path.join(data, "literal-recipe.pdf");
    writeFileSync(pdf, readFileSync(path.join("test/fixtures", "literal-recipe.pdf")));
    const first = [];
    for await (const event of desk.streamChat("front-desk", "Read this recipe PDF", [{ name: "literal-recipe.pdf", path: pdf }])) first.push(event);
    expect(first.some((event) => event.type === "done")).toBe(true);
    const second = [];
    for await (const event of desk.streamChat("front-desk", "what should I prep for tomorrow from that PDF?", [])) second.push(event);
    expect(second.some((event) => event.type === "done")).toBe(true);
    expect(prompts[0]).toContain("Kale cucumber lemon ginger");
    expect(prompts[1]).toContain("Earlier files in this chat");
    expect(prompts[1]).toContain("Kale cucumber lemon ginger");
    expect(prompts.join("\n")).not.toContain(KEY);
  });
});

describe("phone relay upload", () => {
  it("stores the file for any bot and the model prompt contains the extracted text", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    writeProfile(home, "clinic");
    writeProfile(home, "mail");
    const prompts: string[] = [];
    const runner: Runner = {
      async run(args) {
        assertHermesArgs(args);
        return { code: 0, stdout: "", stderr: "" };
      },
    };
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") },
      runner,
      readOpenAIKey: async () => KEY,
      modelAvailability: async () => availability,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { messages?: { content?: string }[] };
        prompts.push((body.messages ?? []).map((message) => message.content ?? "").join("\n"));
        return new Response(JSON.stringify({ choices: [{ message: { content: "The FAKE invoice total is 42 dollars." } }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    desk.updateSettings({
      useChatgptSubscription: false,
      fallback: { enabled: false, order: ["chatgpt"] },
      chatModels: {
        "front-desk": { mode: "manual", provider: "chatgpt", model: "chatgpt" },
        clinic: { mode: "manual", provider: "chatgpt", model: "chatgpt" },
      },
    });
    const companion = new Companion({
      dataDir: data,
      staticDir: path.resolve("mobile"),
      version: "0.12.0",
      accountName: () => "Christopher",
      tools: () => [],
      desk,
    });
    servers.push(companion);
    await companion.setEnabled(true);
    const port = companion.status().port;
    expect(port).toBeTruthy();
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const pdf = tinyPdf(INVOICE);
    const word = docx(REFERRAL);
    const sent = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        slug: "front-desk",
        text: "What do these FAKE documents say?",
        attachments: [
          { name: "FAKE-invoice.pdf", base64: pdf.toString("base64") },
          { name: "FAKE-referral.docx", base64: word.toString("base64") },
        ],
      }),
    });
    expect(sent.status).toBe(200);
    const streamed = await sent.text();
    expect(streamed).toContain("42 dollars");
    expect(prompts.some((prompt) => prompt.includes(INVOICE) && prompt.includes(REFERRAL))).toBe(true);
    expect(prompts.join("\n")).not.toContain(KEY);
    const listed = await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk`, { headers });
    const payload = await listed.json() as { messages: { role: string; text: string; attachments: { name: string; bytes: number; path?: string }[] }[] };
    const raw = JSON.stringify(payload);
    expect(raw.includes(data)).toBe(false);
    expect(raw.includes(KEY)).toBe(false);
    const user = payload.messages.find((message) => message.role === "user");
    expect(user?.attachments.map((file) => file.name).sort()).toEqual(["FAKE-invoice.pdf", "FAKE-referral.docx"]);
    expect(user?.attachments.every((file) => file.bytes > 0 && file.path === undefined)).toBe(true);
    const stored = desk.messages("front-desk").find((message) => message.role === "user")?.attachments ?? [];
    expect(stored).toHaveLength(2);
    expect(readFileSync(stored[0].path).equals(pdf)).toBe(true);
    expect(readFileSync(stored[1].path).equals(word)).toBe(true);

    const other = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        slug: "clinic",
        text: "",
        attachments: [{ name: "FAKE-note.txt", base64: Buffer.from(NOTE).toString("base64") }],
      }),
    });
    expect(other.status).toBe(200);
    await other.text();
    expect(prompts.some((prompt) => prompt.includes("Harbor Dental"))).toBe(true);
    expect(desk.messages("clinic").some((message) => message.role === "user" && message.text === "(attachment)")).toBe(true);

    const mail = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        slug: "mail",
        text: "file this",
        attachments: [{ name: "FAKE-note.txt", base64: Buffer.from(NOTE).toString("base64") }],
      }),
    });
    expect(mail.status).toBe(403);
    expect(existsSync(path.join(data, "attachments", "mail"))).toBe(false);

    const huge = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        slug: "clinic",
        text: "too big",
        attachments: [{ name: "FAKE-big.txt", base64: Buffer.alloc(ATTACHMENT_MAX_BYTES + 1, 1).toString("base64") }],
      }),
    });
    expect(huge.status).toBe(400);
    const hugeBody = await huge.json() as { error?: string };
    expect(hugeBody.error).toContain(ATTACHMENT_LIMIT_TEXT);
    expect(JSON.stringify(hugeBody).includes(data)).toBe(false);
  }, 30_000);
});
