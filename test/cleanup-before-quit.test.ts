import { describe, expect, it, vi } from "vitest";
import { cleanupBeforeQuit } from "../src/main/cleanup-before-quit";

describe("cleanupBeforeQuit", () => {
  it("does nothing when desk, companion, imagination, and mcpHost are undefined", () => {
    expect(() => cleanupBeforeQuit({})).not.toThrow();
    expect(() => cleanupBeforeQuit({ companion: null })).not.toThrow();
  });

  it("calls each provided dep without throwing", () => {
    const desk = {
      releaseWarm: vi.fn(),
      stopMailRecaps: vi.fn(),
    };
    const imagination = { closeOutputs: vi.fn() };
    const mcpHost = { close: vi.fn(async () => undefined) };
    const companion = { shutdown: vi.fn(async () => undefined) };

    cleanupBeforeQuit({ desk, imagination, mcpHost, companion });

    expect(desk.releaseWarm).toHaveBeenCalledOnce();
    expect(desk.stopMailRecaps).toHaveBeenCalledOnce();
    expect(imagination.closeOutputs).toHaveBeenCalledOnce();
    expect(mcpHost.close).toHaveBeenCalledOnce();
    expect(companion.shutdown).toHaveBeenCalledOnce();
  });

  it("skips missing optional deps while calling the rest", () => {
    const releaseWarm = vi.fn();
    cleanupBeforeQuit({ desk: { releaseWarm, stopMailRecaps: vi.fn() } });
    expect(releaseWarm).toHaveBeenCalledOnce();
  });
});