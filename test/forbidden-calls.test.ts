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
});
