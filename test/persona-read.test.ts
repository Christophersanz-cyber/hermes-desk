import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PERSONA_BYTE_LIMIT, PERSONA_READ_MS, PERSONA_TIMEOUT, withTimeout } from "../src/shared/deadline";
import { readPersona } from "../src/hermes/model-config";

describe("persona file reads", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads SOUL.md asynchronously and leaves a missing file empty", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "persona-"));
    const pending = readPersona(dir);
    expect(pending).toBeInstanceOf(Promise);
    expect(await pending).toBe("");
    writeFileSync(path.join(dir, "SOUL.md"), "Be brief.");
    expect(await readPersona(dir)).toBe("Be brief.");
  });

  it("refuses a persona that is too large to open", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "persona-big-"));
    writeFileSync(path.join(dir, "SOUL.md"), "x".repeat(PERSONA_BYTE_LIMIT + 1));
    await expect(readPersona(dir)).rejects.toThrow(/too large/);
  });

  it("stops waiting when a file read never finishes", async () => {
    vi.useFakeTimers();
    const pending = withTimeout(new Promise<string>(() => undefined), PERSONA_READ_MS, PERSONA_TIMEOUT);
    const assertion = expect(pending).rejects.toThrow(PERSONA_TIMEOUT);
    await vi.advanceTimersByTimeAsync(PERSONA_READ_MS);
    await assertion;
  });
});
