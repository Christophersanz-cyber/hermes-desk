import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyReplaced, isNearBottom, planFollow, unseenCount } from "../src/shared/chat-scroll";
import { contrast } from "../src/shared/accent";

describe("chat stays put while you read older messages", () => {
  it("treats the latest line as the bottom, and an empty layout as already there", () => {
    expect(isNearBottom(0, 0, 0)).toBe(true);
    expect(isNearBottom(3920, 4000, 500)).toBe(true);
    expect(isNearBottom(0, 4000, 500)).toBe(false);
    expect(isNearBottom(3400, 4000, 500)).toBe(false);
  });

  it("follows new messages only while pinned, and counts the ones that arrive above", () => {
    expect(planFollow({ switched: false, replaced: false, stick: true, arrived: 1, fresh: 0 })).toEqual({
      stick: true,
      away: false,
      fresh: 0,
      scroll: true,
    });
    expect(planFollow({ switched: false, replaced: false, stick: false, arrived: 2, fresh: 1 })).toEqual({
      stick: false,
      away: true,
      fresh: 3,
      scroll: false,
    });
    expect(planFollow({ switched: true, replaced: false, stick: false, arrived: 4, fresh: 2 })).toEqual({
      stick: true,
      away: false,
      fresh: 0,
      scroll: true,
    });
    expect(planFollow({ switched: false, replaced: true, stick: false, arrived: 0, fresh: 2 })).toEqual({
      stick: true,
      away: false,
      fresh: 0,
      scroll: true,
    });
  });

  it("counts only ids the reader has not already seen", () => {
    const seen = new Set(["a", "b"]);
    expect(unseenCount(seen, ["a", "b", "c"])).toBe(1);
    expect(historyReplaced(seen, ["a", "c"])).toBe(false);
    expect(historyReplaced(seen, [])).toBe(true);
    expect(historyReplaced(seen, ["x", "y"])).toBe(true);
    expect(historyReplaced(new Set(), ["a"])).toBe(false);
  });

  it("paints the jump control in text color on the chat background", () => {
    const desk = readFileSync("src/renderer/styles.css", "utf8");
    const phone = readFileSync("mobile/app.css", "utf8");
    const button = desk.match(/\.jump-latest \{[^}]+\}/)?.[0] ?? "";
    const phoneButton = phone.match(/\.jump \{[^}]+\}/)?.[0] ?? "";
    expect(button).toContain("background: var(--text)");
    expect(button).toContain("color: var(--bg)");
    expect(button).toContain("border: 2px solid var(--text)");
    expect(button).toContain("width: 48px");
    expect(phoneButton).toContain("background: var(--text)");
    expect(phoneButton).toContain("color: var(--bg)");
    expect(phoneButton).toContain("border: 2px solid var(--text)");
    expect(desk).toContain(".jump-badge");
    expect(phone).toContain(".jump-badge");
    // White on the Elevate OS black, and black on that white. Either way the arrow is easy to see.
    expect(contrast("#f4f4f5", "#0b0b0c")).toBeGreaterThan(7);
    expect(contrast("#0b0b0c", "#f4f4f5")).toBeGreaterThan(7);
  });
});
