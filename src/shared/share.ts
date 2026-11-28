import type { DeskMessage } from "./types";

export function conversationText(messages: readonly DeskMessage[]): string {
  return messages
    .filter((message) => (message.role === "user" || message.role === "assistant") && message.text.trim() && message.text !== "(attachment)")
    .map((message) => `${message.role === "user" ? "You" : "Assistant"}: ${message.text.trim()}`)
    .join("\n\n")
    .trim();
}
