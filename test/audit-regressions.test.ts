import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveRoutine } from "../src/hermes/routines";
import { connectionFor, emptyProbe, BUILTIN_CAPABILITIES } from "../src/shared/registry";

const css = readFileSync(path.resolve("src/renderer/styles.css"), "utf8");
const desk = readFileSync(path.resolve("src/renderer/components/DeskScreen.tsx"), "utf8");

describe("audit 2026-11-28 regressions", () => {
  it("styles only the unread dot, never the bot row that carries the `unread` class", () => {
    // .bot-row.unread used to match a bare `.unread` rule (10px, absolute) and the row collapsed.
    expect(css).not.toMatch(/(^|\n|\})\s*\.unread\s*\{/);
    expect(css).toMatch(/\.avatar > \.unread\s*\{/);
    expect(desk).toContain("bot-row${bot.unread ? \" unread\" : \"\"}");
  });

  it("gives group rows an avatar so the name is not squeezed into the 32px avatar column", () => {
    const group = desk.slice(desk.indexOf("{groups.map((group) => ("), desk.indexOf('<section className="rail-section" aria-label="Tools">'));
    expect(group).toContain("<AvatarFace value=\"\" name={group.name} />");
  });

  it("names what a routine is missing instead of throwing a TypeError", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "routine-"));
    expect(() => saveRoutine(dir, "front-desk", { name: "r1", prompt: "x" } as never)).toThrow("This routine still needs the words to watch for.");
    expect(() => saveRoutine(dir, "front-desk", {} as never)).toThrow("This routine still needs a name, the words to watch for and an instruction.");
    expect(saveRoutine(dir, "front-desk", { name: "r1", match: "invoice", prompt: "x" }).match).toBe("invoice");
  });

  it("marks Nous and profile tools connected only when Hermes says so", () => {
    const nous = BUILTIN_CAPABILITIES.find((tool) => tool.id === "nous")!;
    const mail = BUILTIN_CAPABILITIES.find((tool) => tool.id === "mail")!;
    const hermes = BUILTIN_CAPABILITIES.find((tool) => tool.id === "hermes")!;
    const probe = { ...emptyProbe(), hermes: true };
    expect(connectionFor(nous, { ...probe, nousAuth: false })).toBe("not-connected");
    expect(connectionFor(nous, { ...probe, nousAuth: true })).toBe("connected");
    expect(connectionFor(mail, { ...probe, profiles: ["default", "front-desk"] })).toBe("not-connected");
    expect(connectionFor(mail, { ...probe, profiles: ["default", "mail"] })).toBe("connected");
    expect(connectionFor(hermes, { ...probe, profiles: [] })).toBe("connected");
    // Not checked keeps the old answer.
    expect(connectionFor(nous, probe)).toBe("connected");
  });
});
