/** Shared facts, orchestrator notes, and other-chat digests share this cap unless Send all memory is on. */
export const MEMORY_CAP = 2000;

const WORD = /[a-z0-9]{3,}/gi;

export function wordOverlap(query: string, text: string): number {
  const wanted = new Set(query.toLowerCase().match(WORD) ?? []);
  if (!wanted.size) return 0;
  const seen = new Set(text.toLowerCase().match(WORD) ?? []);
  let score = 0;
  for (const word of wanted) if (seen.has(word)) score += 1;
  return score;
}

function render(lines: string[], omitted: number): string {
  const body = lines.filter(Boolean).join("\n");
  if (!omitted) return body;
  const suffix = `(${omitted} more facts not shown)`;
  return body ? `${body}\n${suffix}` : suffix;
}

/**
 * Keep the newest lines (the last `newest` entries), then fill with older lines ranked by
 * word overlap with `query`. The result stays within `cap` characters.
 * When every line already fits, the text is the lines joined, byte for byte.
 */
export function trimMemoryLines(lines: string[], query: string, cap = MEMORY_CAP, newest = 10): string {
  const clean = lines.map((line) => line.replace(/\r\n/g, "\n").replace(/\s+$/g, "")).filter((line) => line.trim());
  const full = clean.join("\n");
  if (full.length <= cap) return full;

  const recentStart = Math.max(0, clean.length - newest);
  let kept = clean.map((_, index) => index).slice(recentStart);
  const older = clean.map((_, index) => index).slice(0, recentStart)
    .sort((a, b) => wordOverlap(query, clean[b] ?? "") - wordOverlap(query, clean[a] ?? "") || b - a);

  const textOf = (indexes: number[]) => indexes.map((index) => clean[index] ?? "");
  while (kept.length > 1 && render(textOf(kept), clean.length - kept.length).length > cap) kept.shift();
  if (render(textOf(kept), clean.length - kept.length).length > cap) {
    const only = clean[kept[0] ?? -1] ?? "";
    const room = Math.max(0, cap - `\n(${clean.length} more facts not shown)`.length);
    const clipped = only.slice(0, room).trimEnd();
    return render(clipped ? [clipped] : [], clean.length - (clipped ? 1 : 0)).slice(0, cap);
  }

  const have = new Set(kept);
  for (const index of older) {
    if (have.has(index)) continue;
    const next = [...kept, index];
    if (render(textOf(next), clean.length - next.length).length <= cap) {
      kept = next;
      have.add(index);
    }
  }
  kept.sort((a, b) => a - b);
  return render(textOf(kept), clean.length - kept.length);
}
