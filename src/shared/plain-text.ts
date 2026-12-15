/**
 * Markdown to plain text for one-line previews (the bot list, notifications, activity rows), where
 * raw "**bold**", "# heading" and backticks read as noise.
 */
export function plainText(markdown: string, max = 140): string {
  let text = String(markdown ?? "");
  text = text.replace(/```[\s\S]*?```/g, " code ");
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/<[^>\s][^>]*>/g, " ");
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  text = text.replace(/^\s{0,3}>\s?/gm, "");
  text = text.replace(/^\s*[-*+]\s+/gm, "");
  text = text.replace(/^\s*(\d+)[.)]\s+/gm, "$1. ");
  text = text.replace(/^\s*([-*_])(?:\s*\1){2,}\s*$/gm, " ");
  // Emphasis pairs, longest first, so "**Text sent!**" and "__x__" lose their marks but "2*3" stays.
  text = text.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2");
  text = text.replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, "$1$2");
  text = text.replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?![\w])/g, "$1$2");
  text = text.replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1");
  text = text.replace(/`([^`\n]*)`/g, "$1");
  // Anything still left over from unbalanced marks.
  text = text.replace(/\*\*+/g, "").replace(/`+/g, "");
  text = text.replace(/\s+/g, " ").trim();
  return max > 0 && text.length > max ? text.slice(0, max).trimEnd() : text;
}
