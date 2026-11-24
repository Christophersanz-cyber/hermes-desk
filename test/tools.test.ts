import { describe, expect, it } from "vitest";
import { BUILTIN_TOOLS, navigationAllowed, normalizeCustomTool } from "../src/shared/tools";

describe("tool navigation", () => {
  const cursor = BUILTIN_TOOLS.find((tool) => tool.id === "cursor");
  if (!cursor) throw new Error("missing cursor");

  it("keeps the built-in tools on their real addresses", () => {
    expect(BUILTIN_TOOLS.map((tool) => [tool.id, tool.url])).toEqual([
      ["cursor", "https://cursor.com/agents"],
      ["claude", "https://claude.ai"],
      ["chatgpt", "https://chatgpt.com"],
      ["grok", "https://grok.com"],
    ]);
  });

  it("allows the tool and sign-in hosts, and nothing else", () => {
    expect(navigationAllowed("https://cursor.com/agents", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://authenticator.cursor.sh/login", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://accounts.google.com/o/oauth2/v2/auth", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://login.microsoftonline.com/common", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://github.com/login", cursor.hosts)).toBe(true);
    expect(navigationAllowed("https://evil.com", cursor.hosts)).toBe(false);
    expect(navigationAllowed("https://cursor.com.evil.com", cursor.hosts)).toBe(false);
    expect(navigationAllowed("http://cursor.com/agents", cursor.hosts)).toBe(false);
    expect(navigationAllowed("file:///etc/passwd", cursor.hosts)).toBe(false);
    expect(navigationAllowed("https://user:pass@cursor.com", cursor.hosts)).toBe(false);
  });

  it("rejects a custom tool that is not https", () => {
    expect(normalizeCustomTool({ name: "Local", url: "http://127.0.0.1:3000", icon: "L" })).toBeNull();
    expect(normalizeCustomTool({ name: "Script", url: "javascript:alert(1)", icon: "S" })).toBeNull();
    const tool = normalizeCustomTool({ name: "Notes", url: "https://notes.example.com/app", icon: "N" });
    expect(tool?.hosts).toEqual(["notes.example.com"]);
    expect(tool && navigationAllowed("https://accounts.google.com/", tool.hosts)).toBe(true);
    expect(tool && navigationAllowed("https://elsewhere.test", tool.hosts)).toBe(false);
  });
});
