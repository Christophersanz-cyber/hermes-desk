import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { botContextBlock, chatContext, contextBeforeLatest, contextSinceOwnReply, HISTORY_CHAR_BUDGET } from "../src/hermes/conversation";
import { codexExecArgs, earlierTranscript, subscriptionInput } from "../src/hermes/subscription-cli";

function longChat(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    text: index === 0 ? "My favorite color is teal. Remember it." : `Turn ${index}. ${"words ".repeat(120)}`,
  }));
}

describe("conversation context", () => {
  it("keeps recent turns in full and older ones as a short digest, inside the budget", () => {
    const chat = [...longChat(60), { role: "user", text: "what is my favorite color?" }];
    const text = contextBeforeLatest(chat);
    expect(text.length).toBeLessThanOrEqual(HISTORY_CHAR_BUDGET + 200);
    expect(text).toContain("Most recent messages:");
    expect(text).toContain("Turn 59.");
    expect(text).toContain("older message");
    expect(text).not.toContain("what is my favorite color?");
  });

  it("keeps the first fact in the digest when the chat is moderately long", () => {
    const chat = [...longChat(20), { role: "user", text: "what is my favorite color?" }];
    expect(contextBeforeLatest(chat)).toContain("My favorite color is teal.");
  });

  it("returns short chats word for word, like before", () => {
    expect(earlierTranscript([
      { role: "user", text: "first" },
      { role: "assistant", text: "reply" },
      { role: "user", text: "second" },
    ])).toBe("User: first\nElevate OS: reply");
    expect(chatContext([])).toBe("");
  });

  it("gives a resumed session only the turns after its own last reply", () => {
    const chat = [
      { role: "user", text: "hi" },
      { role: "assistant", text: "hello", model: "stepfun/step-3.7-flash:free" },
      { role: "user", text: "text Aleyda 143" },
      { role: "assistant", text: "Draft ready. Send it?", model: "Claude, your subscription" },
      { role: "user", text: "yes" },
    ];
    const missed = contextSinceOwnReply(chat, (label) => label === "stepfun/step-3.7-flash:free");
    expect(missed).toBe("User: text Aleyda 143\nElevate OS: Draft ready. Send it?");
  });
});

describe("Codex session resume", () => {
  it("puts exec flags before resume, because codex exec resume rejects them after it", () => {
    const args = codexExecArgs("chatgpt", "019a-thread-1234", "full", ["/home/me"]);
    const at = args.indexOf("resume");
    expect(at).toBe(args.length - 2);
    expect(args.at(-1)).toBe("019a-thread-1234");
    expect(args.slice(at)).toEqual(["resume", "019a-thread-1234"]);
    expect(args.slice(0, at)).toContain("--add-dir");
    const standard = codexExecArgs("gpt-5", "019a-thread-1234", "standard", []);
    expect(standard.indexOf("--sandbox")).toBeLessThan(standard.indexOf("resume"));
    expect(standard.indexOf("--color")).toBeLessThan(standard.indexOf("resume"));
    expect(codexExecArgs("chatgpt", null)).not.toContain("resume");
  });
});

describe("bot persona and memory", () => {
  it("reads the bot's SOUL.md and saved memory, and sends them only to a new session", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bot-context-"));
    writeFileSync(path.join(dir, "SOUL.md"), "You are Texts, Christopher's texting bot.\n");
    mkdirSync(path.join(dir, "memories"), { recursive: true });
    writeFileSync(path.join(dir, "memories", "MEMORY.md"), "- Aleyda's number is saved in contacts\n");
    writeFileSync(path.join(dir, "memories", "USER.md"), "- Christopher likes short replies\n");
    const block = botContextBlock(dir, "text Aleyda");
    expect(block).toContain("You are Texts");
    expect(block).toContain("Aleyda's number is saved");
    expect(block).toContain("likes short replies");
    expect(botContextBlock(null, "x")).toBe("");
    const fresh = subscriptionInput("what next?", "User: hi", false, "", block);
    expect(fresh.indexOf("You are Texts")).toBeLessThan(fresh.indexOf("Earlier messages:"));
    expect(fresh.endsWith("what next?")).toBe(true);
    expect(subscriptionInput("what next?", "User: hi", true, "", block)).toBe("what next?");
  });

  it("skips the stock Hermes soul", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bot-context-"));
    writeFileSync(path.join(dir, "SOUL.md"), "You are Hermes Agent, built by Nous Research.\n");
    expect(botContextBlock(dir, "", "You are Hermes Agent, built by Nous Research.")).toBe("");
  });
});
