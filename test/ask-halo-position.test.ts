// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  ASK_HALO_POSITION_KEY,
  clampAskHaloPosition,
  clearAskHaloPosition,
  isAskHaloDragBlocked,
  parseAskHaloPosition,
  readAskHaloPosition,
  writeAskHaloPosition,
} from "../src/renderer/ask-halo-position";

describe("Ask Halo drawer position", () => {
  it("clamps a moved drawer inside the visible host", () => {
    expect(clampAskHaloPosition({ left: -40, top: -20 }, { width: 440, height: 520 }, { width: 1200, height: 800 })).toEqual({ left: 8, top: 8 });
    expect(clampAskHaloPosition({ left: 1100, top: 760 }, { width: 440, height: 520 }, { width: 1200, height: 800 })).toEqual({ left: 752, top: 272 });
    expect(clampAskHaloPosition({ left: 80, top: 40 }, { width: 440, height: 52 }, { width: 1200, height: 800 })).toEqual({ left: 80, top: 40 });
  });

  it("keeps a drawer that is taller than the host pinned to the top-left margin", () => {
    expect(clampAskHaloPosition({ left: 200, top: 200 }, { width: 440, height: 900 }, { width: 400, height: 300 })).toEqual({ left: 8, top: 8 });
  });

  it("reads and writes a finite saved position and ignores junk", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    };
    expect(parseAskHaloPosition("{")).toBeNull();
    expect(parseAskHaloPosition(JSON.stringify({ left: "12", top: 4 }))).toBeNull();
    writeAskHaloPosition({ left: 24, top: 36 }, storage);
    expect(store.get(ASK_HALO_POSITION_KEY)).toBe(JSON.stringify({ left: 24, top: 36 }));
    expect(readAskHaloPosition(storage)).toEqual({ left: 24, top: 36 });
    clearAskHaloPosition(storage);
    expect(readAskHaloPosition(storage)).toBeNull();
  });

  it("blocks header drags that start on buttons", () => {
    const header = document.createElement("header");
    const title = document.createElement("strong");
    title.textContent = "Ask Halo";
    const button = document.createElement("button");
    button.textContent = "Minimize";
    header.append(title, button);
    expect(isAskHaloDragBlocked(title)).toBe(false);
    expect(isAskHaloDragBlocked(button)).toBe(true);
  });
});
