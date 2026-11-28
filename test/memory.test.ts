import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";

function home() {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-memory-"));
  const hermes = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(hermes, "profiles"), { recursive: true });
  mkdirSync(data, { recursive: true });
  return { hermes, data };
}

function profile(hermes: string, slug: string) {
  const dir = path.join(hermes, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SOUL.md"), "persona\n");
  return dir;
}

const runner: Runner = { async run() { return { code: 0, stdout: "", stderr: "" }; } };

describe("memory", () => {
  it("starts empty and edits one entry without dropping the others", () => {
    const { hermes, data } = home();
    const dir = profile(hermes, "front-desk");
    mkdirSync(path.join(dir, "memories"), { recursive: true });
    writeFileSync(path.join(dir, "memories", "USER.md"), "Keep this paragraph.\n");
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner });
    expect(desk.memories("front-desk").entries).toEqual([]);
    expect(desk.memories("front-desk").untouched).toEqual(["memories/USER.md"]);
    expect(existsSync(path.join(dir, "memories", "MEMORY.md"))).toBe(false);
    desk.addMemory("front-desk", "memory", "First fact");
    desk.addMemory("front-desk", "memory", "Second fact");
    const file = path.join(dir, "memories", "MEMORY.md");
    const afterAdd = readFileSync(file, "utf8");
    expect(afterAdd).toContain("First fact");
    expect(afterAdd).toContain("Second fact");
    const listed = desk.memories("front-desk");
    expect(listed.entries.map((entry) => entry.text)).toEqual(["First fact", "Second fact"]);
    desk.editMemory("front-desk", listed.entries[0].id, "First fact, revised");
    const afterEdit = readFileSync(file, "utf8");
    expect(afterEdit).toContain("First fact, revised");
    expect(afterEdit).toContain("Second fact");
    desk.removeMemory("front-desk", listed.entries[1].id);
    const afterRemove = readFileSync(file, "utf8");
    expect(afterRemove).toContain("First fact, revised");
    expect(afterRemove).not.toContain("Second fact");
    expect(readdirSync(path.join(dir, "memories")).some((name) => name.startsWith("MEMORY.md.") && name.endsWith(".bak"))).toBe(true);
    const user = readFileSync(path.join(dir, "memories", "USER.md"), "utf8");
    expect(user).toBe("Keep this paragraph.\n");
    expect(() => desk.editMemory("front-desk", "memories/MEMORY.md#9", "nope")).toThrow(/no longer/);
    expect(readFileSync(file, "utf8")).toBe(afterRemove);
  });

  it("edits mail profile memory without unlocking jobs or persona", () => {
    const { hermes, data } = home();
    const dir = profile(hermes, "mail");
    mkdirSync(path.join(dir, "memories"), { recursive: true });
    writeFileSync(path.join(dir, "memories", "MEMORY.md"), "- Keep the first fact\n");
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner });
    expect(desk.memories("mail").protected).toBe(false);
    expect(desk.memories("mail").entries[0]?.text).toBe("Keep the first fact");
    desk.addMemory("mail", "memory", "File invoices to Finance");
    const listed = desk.memories("mail");
    expect(listed.entries.map((entry) => entry.text)).toEqual(["Keep the first fact", "File invoices to Finance"]);
    desk.editMemory("mail", listed.entries[1].id, "File invoices to Finance, not Pending");
    expect(readFileSync(path.join(dir, "memories", "MEMORY.md"), "utf8")).toContain("not Pending");
    expect(readFileSync(path.join(dir, "SOUL.md"), "utf8")).toBe("persona\n");
  });
});
