export type SubscriptionLoginProvider = "claude" | "chatgpt" | "grok";

export type SubscriptionLoginResult = {
  ok: boolean;
  signedIn: boolean;
  openedUrl: string | null;
  message: string;
};

export const CLAUDE_SIGN_IN_OPENING = "Opening Claude sign-in…";

const LOGIN_URL = /https:\/\/[^\s"'<>]+/gi;

export function extractLoginUrl(text: string): string | null {
  const matches = text.match(LOGIN_URL) ?? [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[),.;]+$/, "");
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== "https:") continue;
      const host = parsed.hostname.toLowerCase();
      if (
        host === "claude.ai"
        || host.endsWith(".claude.ai")
        || host === "anthropic.com"
        || host.endsWith(".anthropic.com")
        || host === "console.anthropic.com"
        || host.includes("claude.com")
      ) {
        return parsed.toString();
      }
    } catch {
      /* skip a malformed URL */
    }
  }
  return null;
}

export function loginCliArgs(provider: SubscriptionLoginProvider): { file: string; args: string[] } {
  if (provider === "chatgpt") return { file: "codex", args: ["login"] };
  if (provider === "grok") return { file: "grok", args: ["login"] };
  return { file: "claude", args: ["auth", "login"] };
}
