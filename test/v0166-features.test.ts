import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "..");

describe("v0.16.6 faster update detection", () => {
  it("checks on window focus with shared throttling", () => {
    const main = readFileSync(path.join(root, "src/main/index.ts"), "utf8");
    expect(main).toContain('mainWindow.on("focus"');
    expect(main).toContain("shouldCheckUpdatesOnFocus");
    expect(main).toContain("lastFocusUpdateCheckMs");
  });
});