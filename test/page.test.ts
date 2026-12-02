import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { carryChecklistDone, extractPageFence, pageFollowUp, pageIntent, pagePromptHint, pageToMarkdown, parsePageDocument } from "../src/shared/page";
import { clearChecklist, readPage, setChecklistItem, writePage } from "../src/hermes/library";
import { createDesk } from "../src/hermes/service";

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "mybot-page-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(home, { recursive: true });
  mkdirSync(data, { recursive: true });
  return { home, data };
}

function writeProfile(home: string, slug: string, files: Record<string, string>) {
  const dir = path.join(home, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), content);
  }
}

describe("pages", () => {
  it("parses a structured page and round-trips markdown", () => {
    const document = parsePageDocument({
      title: "Compare X and Y",
      sections: [
        { type: "markdown", body: "A short look." },
        { type: "table", columns: ["Thing", "X", "Y"], rows: [["Cost", "2", "5"]] },
        { type: "chart", kind: "bar", labels: ["X", "Y"], series: [{ name: "Cost", values: [2, 5] }] },
        { type: "checklist", items: [{ text: "Ship it", done: false }] },
        { type: "callout", tone: "info", body: "Local only." },
        { type: "stat", label: "Winner", value: "X" },
      ],
    });
    expect(document?.title).toBe("Compare X and Y");
    expect(document?.sections.map((section) => section.type)).toEqual(["markdown", "table", "chart", "checklist", "callout", "stat"]);
    expect(pageToMarkdown(document!)).toContain("| Thing | X | Y |");
    expect(pageIntent("make me a page comparing X and Y with a table and a chart")).toBe(true);
    expect(pageFollowUp("update that page with another row")).toBe(true);
    const fenced = extractPageFence("Here you go.\n```page\n" + JSON.stringify(document) + "\n```");
    expect(fenced?.document.title).toBe("Compare X and Y");
    expect(fenced?.rest).toBe("Here you go.");
  });

  it("stores a page card from a fenced brain reply and from the magic phrase", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: () => { throw new Error("gateway should not run"); },
      runCli: async () => ({
        code: 0,
        stdout: JSON.stringify({
          type: "result",
          result: "Done.\n```page\n{\"title\":\"Weekly\",\"sections\":[{\"type\":\"markdown\",\"body\":\"Green.\"},{\"type\":\"table\",\"columns\":[\"A\"],\"rows\":[[\"1\"]]}]}\n```",
          session_id: "session-page",
        }),
        stderr: "",
      }),
    });
    desk.updateSettings({ chatModels: { "front-desk": { mode: "manual", provider: "claude", model: "claude-opus-4-6" } }, useClaudeSubscription: true });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "make me a page comparing A and B with a table", [])) events.push(event);
    const done = events.find((event) => event.type === "done");
    expect(done && done.type === "done" ? done.page?.title : "").toBe("Weekly");
    const card = desk.messages("front-desk").find((message) => message.page);
    expect(card?.page?.title).toBe("Weekly");
    const page = desk.page(card!.page!.id);
    expect(page.document?.sections.some((section) => section.type === "table")).toBe(true);
    const follow = [];
    for await (const event of desk.streamChat("front-desk", "update that page with another row", [])) follow.push(event);
    expect(follow.some((event) => event.type === "done")).toBe(true);
    expect(desk.page(card!.page!.id).document?.title).toBe("Weekly");
    const wrote = [];
    for await (const event of desk.streamChat("front-desk", "write a page called Note: Hello there.", [])) wrote.push(event);
    const library = desk.library("front-desk").filter((item) => item.kind === "page");
    expect(library.length).toBeGreaterThanOrEqual(2);
    expect(readFileSync(path.join(data, "pages.json"), "utf8")).toContain("Hello there.");
  });

  it("treats a checklist request as a page and leaves a plain question alone", () => {
    expect(pageIntent("Can you give me a new checklist that I can check off")).toBe(true);
    expect(pageFollowUp("Can you give me a new checklist that I can check off")).toBe(true);
    expect(pageIntent("grocery list from this PDF")).toBe(true);
    expect(pageFollowUp("add milk to the list")).toBe(true);
    expect(pageFollowUp("update the list")).toBe(true);
    expect(pageIntent("what is a checklist")).toBe(false);
    expect(pageFollowUp("what is a checklist")).toBe(false);
    expect(pageIntent("make me a page comparing X and Y with a table and a chart")).toBe(true);
    const hint = pagePromptHint({ id: "page-1", title: "Publix grocery checklist" });
    expect(hint).toContain("checklist");
    expect(hint).toContain("Do not write an HTML file");
    expect(hint).toContain("Keep checklist item text identical");
  });

  it("assigns ids, saves a tick, and keeps that tick when the page is replaced", () => {
    const { data } = tempHome();
    const items = Array.from({ length: 90 }, (_, index) => ({ text: `item ${index}`, done: false }));
    const parsed = parsePageDocument({
      title: "Publix grocery checklist",
      sections: [
        { type: "markdown", body: "## Produce" },
        { type: "checklist", title: "Produce", items },
      ],
    });
    expect(parsed?.sections[1]).toMatchObject({ type: "checklist", title: "Produce" });
    const checklist = parsed?.sections[1];
    if (!checklist || checklist.type !== "checklist") throw new Error("missing checklist");
    expect(checklist.items).toHaveLength(90);
    expect(checklist.items[0].id).toMatch(/^[A-Za-z0-9_-]+$/);
    const old = parsePageDocument({ title: "Old", sections: [{ type: "checklist", items: [{ text: "kale", done: true }] }] });
    expect(old?.sections[0]).toMatchObject({ type: "checklist" });
    const saved = writePage(data, "front-desk", "Publix grocery checklist", "list", parsed!);
    const ticked = setChecklistItem(data, saved.id, checklist.items[2].id, true);
    expect(ticked.body).toContain("- [x] item 2");
    expect(ticked.updatedAt).toBeTruthy();
    const again = readPage(data, saved.id);
    expect(again?.document?.sections[1]).toMatchObject({ type: "checklist" });
    const stored = again?.document?.sections[1];
    if (!stored || stored.type !== "checklist") throw new Error("missing stored checklist");
    expect(stored.items[2].done).toBe(true);
    const replacement = parsePageDocument({
      title: "Publix grocery checklist",
      sections: [{ type: "checklist", title: "Produce", items: items.map((item) => ({ ...item, done: false })) }],
    })!;
    const carried = carryChecklistDone(again?.document, replacement);
    const carriedSection = carried.sections[0];
    if (carriedSection.type !== "checklist") throw new Error("missing carried checklist");
    expect(carriedSection.items[2].done).toBe(true);
    expect(carriedSection.items[2].id).toBe(checklist.items[2].id);
    const cleared = clearChecklist(data, saved.id);
    expect(cleared.body).not.toContain("- [x]");
    expect(cleared.body).toContain("- [ ] item 2");
  });
});
