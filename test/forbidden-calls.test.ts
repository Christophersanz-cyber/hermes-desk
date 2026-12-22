import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...files(full));
    else if (full.endsWith(".ts")) found.push(full);
  }
  return found;
}

describe("source does not start a second gateway", () => {
  it("keeps start, update, and recover out of the app source", () => {
    const root = path.resolve("src");
    const offenders: string[] = [];
    for (const file of files(root)) {
      if (file.endsWith(`${path.sep}guard.ts`)) continue;
      const text = readFileSync(file, "utf8");
      if (text.includes("--start") || text.includes("--recover") || text.includes('"update"') || text.includes("'update'")) {
        offenders.push(path.relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("only asks Hermes to start its installed service, from one place, and never runs or ensures a gateway", () => {
    const root = path.resolve("src");
    const starts: string[] = [];
    const offenders: string[] = [];
    for (const file of files(root)) {
      const text = readFileSync(file, "utf8");
      const rel = path.relative(root, file).split(path.sep).join("/");
      if (/\[\s*"gateway",\s*"start"\s*\]/.test(text)) starts.push(rel);
      if (/"gateway",\s*"(ensure|run|restart|install)"/.test(text)) offenders.push(rel);
    }
    expect(starts).toEqual(["hermes/gateway.ts"]);
    expect(offenders).toEqual([]);
  });

  it("keeps the README honest about gateway start and the Mobile port", () => {
    const readme = readFileSync(path.resolve("README.md"), "utf8");
    expect(readme).not.toMatch(/never passes[^.]*`gateway start`/);
    expect(readme).toContain("`hermes gateway start` once");
    expect(readme).not.toContain("Elevate OS does not bind a port.");
    expect(readme).toContain("127.0.0.1:18791");
  });
});
