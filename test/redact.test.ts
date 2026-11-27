import { describe, expect, it } from "vitest";
import { orchestrate } from "../src/hermes/orchestrator";
import { LOG_TEXT_LIMIT, redact, redactLog } from "../src/hermes/redact";
import { assembleRegistry } from "../src/shared/registry";

const tools = assembleRegistry({});

describe("secret redaction", () => {
  it("redacts Slack, Resend, Supabase, and Anthropic assignments", () => {
    const samples = [
      "xoxb-123456789012-1234567890123-AbCdEfGhIjKlMnOp",
      "xoxp-123456789012-abcdefABCDEF123456",
      "re_AbcdEfGh12345678",
      "sbp_AbcdEfGh12345678",
    ];
    for (const token of samples) {
      const hidden = redact(`before ${token} after`);
      expect(hidden).not.toContain(token);
      expect(hidden).toContain("[redacted]");
      expect(hidden.startsWith("before ")).toBe(true);
      expect(hidden.endsWith(" after")).toBe(true);
    }
    expect(redact("ANTHROPIC_API_KEY=sk-ant-api03-supersecretvalue")).toBe("ANTHROPIC_API_KEY=[redacted]");
    expect(redact("export ANTHROPIC_API_KEY=sk-ant-api03-supersecretvalue")).toBe("export ANTHROPIC_API_KEY=[redacted]");
    expect(redact("OPENAI_API_KEY=sk-live-secretvalue")).toBe("OPENAI_API_KEY=[redacted]");
    expect(redact("Bearer super-secret-token")).toBe("Bearer [redacted]");
    expect(redact("Please rewrite the note.")).toBe("Please rewrite the note.");
  });

  it("does not cut a normal answer at 4000 characters", () => {
    const novel = "The report stays whole. ".repeat(300);
    expect(novel.length).toBeGreaterThan(LOG_TEXT_LIMIT);
    expect(redact(novel)).toBe(novel);
    expect(redactLog(novel).length).toBe(LOG_TEXT_LIMIT);
    expect(redactLog(`ANTHROPIC_API_KEY=sk-ant-api03-supersecretvalue ${novel}`)).not.toContain("supersecretvalue");
  });

  it("returns a long orchestrator reply without trimming it to the log cap", async () => {
    const body = "n".repeat(LOG_TEXT_LIMIT + 500);
    const result = await orchestrate({
      text: "explain the notes",
      memory: "",
      tools,
      order: ["claude"],
      ask: async (_brain, prompt) => {
        if (prompt.startsWith("Write the final answer")) {
          return {
            ok: true,
            text: `${body} ANTHROPIC_API_KEY=sk-ant-api03-supersecretvalue xoxb-123456789012-abcdefABCDEF123456`,
            model: "claude-opus-4-6",
          };
        }
        return {
          ok: true,
          text: JSON.stringify({ steps: [{ tool: "search", action: "search", input: "release notes" }], direct: "" }),
          model: "claude-opus-4-6",
        };
      },
      invoke: async () => "notes",
      approve: async () => false,
      onStep: () => undefined,
      onBackground: () => undefined,
    });
    expect(result.text.startsWith(body)).toBe(true);
    expect(result.text.length).toBeGreaterThan(LOG_TEXT_LIMIT);
    expect(result.text).not.toContain("supersecretvalue");
    expect(result.text).not.toContain("abcdefABCDEF123456");
    expect(result.text).toContain("ANTHROPIC_API_KEY=[redacted]");
  });
});
