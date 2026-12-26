const MIN_CHARS = 40;

export function meaningfulChars(text: string): number {
  return (text.match(/[A-Za-z0-9]/g) ?? []).length;
}

export function textQuality(text: string): number {
  if (!text) return 0;
  const sample = text.slice(0, 20_000);
  const good = (sample.match(/[A-Za-z0-9\s.,;:$%()/&#'"!?@*+=<>[\]_\-–—]/g) ?? []).length;
  return good / sample.length;
}

/** A page with a real text layer. Thin or junk pages are treated as scans. */
export function hasTextLayer(text: string): boolean {
  return meaningfulChars(text) >= MIN_CHARS && textQuality(text) >= 0.9;
}

/** A short digital page still has real labels. A scan page is empty or junk. */
export function pageNeedsScan(text: string): boolean {
  return meaningfulChars(text) < 12 || textQuality(text) < 0.9;
}
