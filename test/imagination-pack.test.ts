import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { imaginationPackFix } from "../src/shared/imagination-pack";

describe("Imagination pack cards", () => {
  it("contains overflowing Installed and Open actions inside each card", () => {
    const { css, script } = imaginationPackFix();
    expect(css).toContain("grid-template-columns: repeat(auto-fit, minmax(240px, 1fr))");
    expect(css).toContain("[data-mybot-pack-card]");
    expect(css).toContain("overflow: hidden");
    expect(css).toContain("[data-mybot-pack-actions]");
    expect(script).toContain("Pack settings");
    expect(script).toContain("data-mybot-pack-card");
    expect(script).toContain("installed");
    expect(script).toContain("open");
    const views = readFileSync("src/main/tool-views.ts", "utf8");
    expect(views).toContain("imaginationPackFix");
    expect(views).toContain("insertCSS");
    expect(views).toContain("setVisible(false)");
  });
});
