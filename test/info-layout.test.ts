import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("bot info pane layout", () => {
  it("spaces the tabs and lets the pane scroll", () => {
    const css = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
    const tabs = css.match(/\.tabs \{[^}]+\}/)?.[0] ?? "";
    const scroll = css.match(/\.info-scroll \{[^}]+\}/)?.[0] ?? "";
    const top = css.match(/\.info-top \{[^}]+\}/)?.[0] ?? "";
    expect(tabs).toContain("gap: 6px");
    expect(tabs).not.toContain("width: 124px");
    expect(scroll).toContain("min-height: 0");
    expect(scroll).toContain("overflow-y: auto");
    expect(top).toContain("no-drag");
    expect(css).toContain(".info-section");
    expect(css).toContain(".error-card");
  });
});