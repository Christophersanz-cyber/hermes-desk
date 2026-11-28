import { describe, expect, it } from "vitest";
import { conversationText } from "../src/shared/share";
import type { DeskMessage } from "../src/shared/types";

function message(role: DeskMessage["role"], text: string): DeskMessage {
  return {
    id: `${role}-${text.slice(0, 8)}`,
    role,
    text,
    createdAt: "2026-01-01T00:00:00.000Z",
    parentId: null,
    attachments: [],
    reactions: [],
  };
}

describe("conversation share", () => {
  it("formats the current conversation and skips empty or attachment-only rows", () => {
    expect(conversationText([])).toBe("");
    expect(conversationText([message("assistant", "   ")])).toBe("");
    expect(conversationText([
      message("user", "What shipped?"),
      message("status", "Working"),
      message("assistant", "(attachment)"),
      message("assistant", "The pin rail."),
    ])).toBe("You: What shipped?\n\nAssistant: The pin rail.");
  });
});
