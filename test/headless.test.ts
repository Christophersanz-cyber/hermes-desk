import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAID_KEY_ENV } from "../src/hermes/subscription-cli";

const source = readFileSync("src/main/headless.ts", "utf8");
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts?: Record<string, string> };

describe("headless node entry", () => {
  it("runs the companion without Electron and never loads a paid key", () => {
    expect(source).not.toMatch(/from ["']electron["']/);
    expect(source).toContain('import { createDesk } from "../hermes/service"');
    expect(source).toContain('import { PAID_KEY_ENV } from "../hermes/subscription-cli"');
    expect(source).toContain('import { Companion } from "./mobile-server"');
    expect(source).toContain("for (const name of PAID_KEY_ENV) delete env[name]");
    expect(source).toContain("readKey: async () => null");
    expect(source).toContain("readOpenAIKey: async () => null");
    expect(source).toContain("readCursorKey: async () => null");
    expect(source).toContain("vaultPlatform: \"linux-headless\"");
    expect(source).toContain("await companion.setEnabled(true)");
    expect(source).toContain('process.on("SIGUSR1"');
    expect(source).toContain('process.on("SIGTERM"');
    expect(PAID_KEY_ENV.length).toBeGreaterThan(0);
  });

  it("has a start:headless script that builds and runs dist/main/headless.js", () => {
    expect(pkg.scripts?.["start:headless"]).toBe("tsc -p tsconfig.main.json && node dist/main/headless.js");
  });
});
