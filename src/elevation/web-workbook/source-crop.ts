export type PageTextBox = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
};

export type PageCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Locate a cited figure inside a PDF text run, including comma-stripped amounts. */
export function figureSpan(text: string, highlight: string): { start: number; length: number } | null {
  const needle = highlight.trim();
  if (!needle) return null;
  const literal = text.indexOf(needle);
  const digits = needle.replace(/\D/g, "");
  if (literal >= 0 && (needle.length >= 3 || digits.length >= 3)) return { start: literal, length: needle.length };
  if (digits.length < 3) return null;
  const compact: string[] = [];
  const map: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (/\d/.test(char)) {
      compact.push(char);
      map.push(index);
    }
  }
  const at = compact.join("").indexOf(digits);
  if (at < 0) return null;
  const start = map[at] ?? 0;
  const end = map[at + digits.length - 1] ?? start;
  return { start, length: end - start + 1 };
}

export function highlightRect(box: PageTextBox, highlight: string): { x: number; width: number } | null {
  const span = figureSpan(box.text, highlight);
  if (!span) return null;
  const char = box.width / Math.max(box.text.length, 1);
  return { x: box.x + span.start * char, width: Math.max(box.fontSize * 0.5, span.length * char) };
}

/** The whole stored page, so a form is never cropped at the panel edge. */
export function sourceCrop(pageWidth: number, pageHeight: number): PageCrop {
  return {
    x: 0,
    y: 0,
    width: pageWidth > 0 ? pageWidth : 612,
    height: pageHeight > 0 ? pageHeight : 792,
  };
}

/** Form line names stay as written. A bare page citation falls back to the workbook line. */
export function citedLineName(line: { label: string; sourceLine: string }): string {
  const cite = line.sourceLine.trim();
  if (cite && !/^page\b/i.test(cite)) return cite;
  return line.label;
}
