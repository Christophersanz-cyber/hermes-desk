import { describe, expect, it } from "vitest";
import { cliThinkingStream, codexActivity } from "../src/hermes/activity";
import { ClaudeStreamParser, CodexStreamParser } from "../src/hermes/stream-parse";
import { HaloTrace } from "../src/elevation/halo-trace";
import { attachmentKindDecision, extractText } from "../src/hermes/attachments";
import { haloFileDecision, mergeHaloAttachments } from "../src/renderer/halo-attachments";
import { readFileSync } from "node:fs";

describe("Halo thinking stream", () => {
  it("keeps Claude thinking out of the reply and still records the real thinking text", () => {
    const parser = new ClaudeStreamParser();
    parser.feed(`${JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Check the T12. " } } })}\n`);
    expect(parser.cumulative()).toBe("");
    expect(parser.takeThinking()).toBe("Check the T12. ");
    parser.feed(`${JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Revenue grew." } } })}\n`);
    expect(parser.cumulative()).toBe("Revenue grew.");
  });

  it("reads Codex --json reasoning and tool events", () => {
    const parser = new CodexStreamParser();
    parser.feed(`${JSON.stringify({ type: "item.updated", item: { type: "reasoning", text: "Open the workbook first." } })}\n`);
    expect(parser.cumulativeThinking()).toBe("Open the workbook first.");
    expect(parser.cumulative()).toBe("");
    const seen: string[] = [];
    const feed = cliThinkingStream("chatgpt", (text) => seen.push(text));
    feed(`${JSON.stringify({ type: "item.completed", item: { type: "reasoning", text: "Open the workbook first." } })}\n`);
    expect(seen.at(-1)).toBe("Open the workbook first.");
    expect(codexActivity({ type: "item.started", item: { type: "command_execution", command: "ls" } })).toMatch(/Running/);
    expect(codexActivity({ type: "item.started", item: { type: "reasoning" } })).toMatch(/Reasoning/);
  });

  it("records real Halo steps without inventing labels", () => {
    const payloads: { steps?: { label: string }[]; thinking?: string }[] = [];
    const trace = new HaloTrace("req-1", (payload) => payloads.push(payload), "2026-12-23T21:00:00.000Z");
    trace.start();
    trace.step("Checking deal data");
    trace.step("Reading FAKE-note.txt");
    trace.think("The note is an example.");
    trace.delta("Harbor Dental");
    trace.finish("2026-12-23T21:00:08.000Z");
    const last = payloads.at(-1)!;
    expect(last.steps?.map((step) => step.label)).toEqual(["Checking deal data", "Reading FAKE-note.txt"]);
    expect(last.thinking).toBe("The note is an example.");
    expect(JSON.stringify(payloads)).not.toMatch(/fake thought|canned/i);
  });
});

describe("Halo attachment kinds", () => {
  it("accepts markdown and code, and rejects unknown or oversized files", async () => {
    expect(attachmentKindDecision("notes.md", 20)).toBe("ok");
    expect(attachmentKindDecision("deal.ts", 20)).toBe("ok");
    expect(attachmentKindDecision("payload.exe", 20)).toBe("type");
    expect(attachmentKindDecision("big.txt", 4_000_001)).toBe("large");
    expect(haloFileDecision("notes.md", 20)).toBe("ok");
    expect(haloFileDecision("payload.exe", 20)).toBe("type");
    expect(await extractText("notes.md", Buffer.from("# Example CIM\nRevenue is labeled.")) as string).toContain("Revenue is labeled.");
    const merged = mergeHaloAttachments([], Array.from({ length: 9 }, (_, i) => ({ name: `n${i}.txt`, path: `/tmp/n${i}.txt` })));
    expect(merged.files).toHaveLength(8);
    expect(merged.error).toMatch(/8 files/);
  });

  it("wires picker, drop, paste, and thinking disclosure in Ask Halo", () => {
    const drawer = readFileSync("src/renderer/components/ElevationAskHaloDrawer.tsx", "utf8");
    const panel = readFileSync("src/renderer/components/ElevationHaloPanel.tsx", "utf8");
    const preload = readFileSync("src/main/preload.ts", "utf8");
    const ipc = readFileSync("src/elevation/ipc.ts", "utf8");
    expect(drawer).toContain("Attach a file");
    expect(drawer).toContain("onDrop");
    expect(drawer).toContain("onPaste");
    expect(drawer).toContain("onPointerDown");
    expect(drawer).toContain("setPointerCapture");
    expect(drawer).toContain("HaloThinkingPanel");
    expect(panel).toContain("HaloThinkingPanel");
    expect(preload).toContain("files:accept");
    expect(preload).toContain("getPathForFile");
    expect(ipc).toContain("attachments");
    expect(ipc).toContain("HaloTrace");
  });
});
