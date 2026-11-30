import type { PageDocument, PageSection } from "./types";

const TITLE = 80;
const TEXT = 8000;
const CELLS = 40;
const ROWS = 40;
const SERIES = 8;

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\0/g, "").slice(0, max) : "";
}

function stringList(value: unknown, max: number, itemMax: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const text = clip(item, itemMax).trim();
    return text ? [text] : [];
  }).slice(0, max);
}

function numberList(value: unknown, max: number): number[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const n = typeof item === "number" ? item : Number(item);
    return Number.isFinite(n) ? [n] : [];
  }).slice(0, max);
}

function parseSection(raw: unknown): PageSection | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const type = String(row.type || "");
  if (type === "markdown") {
    const body = clip(row.body ?? row.text, TEXT).trim();
    return body ? { type: "markdown", body } : null;
  }
  if (type === "table") {
    const columns = stringList(row.columns, 12, 80);
    const rows = Array.isArray(row.rows)
      ? row.rows.flatMap((line) => {
        const cells = stringList(line, columns.length || CELLS, 200);
        return cells.length ? [cells] : [];
      }).slice(0, ROWS)
      : [];
    if (!columns.length || !rows.length) return null;
    return { type: "table", caption: clip(row.caption, 120).trim(), columns, rows };
  }
  if (type === "chart") {
    const kind = row.kind === "line" || row.kind === "pie" ? row.kind : "bar";
    const labels = stringList(row.labels, CELLS, 40);
    const series = Array.isArray(row.series)
      ? row.series.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const part = item as { name?: unknown; values?: unknown };
        const values = numberList(part.values, labels.length || CELLS);
        if (!values.length) return [];
        return [{ name: clip(part.name, 40).trim() || "Series", values }];
      }).slice(0, SERIES)
      : [];
    if (!labels.length || !series.length) return null;
    return { type: "chart", kind, title: clip(row.title, 80).trim(), labels, series };
  }
  if (type === "checklist") {
    const items = Array.isArray(row.items)
      ? row.items.flatMap((item) => {
        if (typeof item === "string") {
          const text = clip(item, 200).trim();
          return text ? [{ text, done: false }] : [];
        }
        if (!item || typeof item !== "object") return [];
        const part = item as { text?: unknown; done?: unknown };
        const text = clip(part.text, 200).trim();
        return text ? [{ text, done: part.done === true }] : [];
      }).slice(0, 40)
      : [];
    return items.length ? { type: "checklist", items } : null;
  }
  if (type === "callout") {
    const body = clip(row.body ?? row.text, 1000).trim();
    if (!body) return null;
    const tone = row.tone === "warn" || row.tone === "ok" ? row.tone : "info";
    return { type: "callout", tone, body };
  }
  if (type === "stat" || type === "tile" || type === "number") {
    const label = clip(row.label, 80).trim();
    const value = clip(row.value, 80).trim();
    if (!label || !value) return null;
    return { type: "stat", label, value, hint: clip(row.hint, 120).trim() };
  }
  return null;
}

export function parsePageDocument(raw: unknown): PageDocument | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const title = clip(row.title, TITLE).trim();
  if (!title) return null;
  const sections = Array.isArray(row.sections)
    ? row.sections.flatMap((item) => {
      const section = parseSection(item);
      return section ? [section] : [];
    }).slice(0, 24)
    : [];
  if (!sections.length && clip(row.body, TEXT).trim()) {
    sections.push({ type: "markdown", body: clip(row.body, TEXT).trim() });
  }
  if (!sections.length) return null;
  return { title, sections };
}

export function documentFromLegacy(title: string, body: string): PageDocument {
  return { title: clip(title, TITLE).trim() || "Page", sections: [{ type: "markdown", body: clip(body, TEXT).trim() || " " }] };
}

export function pageToMarkdown(document: PageDocument): string {
  const parts: string[] = [];
  for (const section of document.sections) {
    if (section.type === "markdown") parts.push(section.body);
    else if (section.type === "table") {
      const head = `| ${section.columns.join(" | ")} |`;
      const rule = `| ${section.columns.map(() => "---").join(" | ")} |`;
      const rows = section.rows.map((row) => `| ${section.columns.map((_, i) => row[i] ?? "").join(" | ")} |`);
      parts.push([section.caption, head, rule, ...rows].filter(Boolean).join("\n"));
    } else if (section.type === "chart") {
      const lines = section.series.map((item) => `${item.name}: ${item.values.join(", ")}`);
      parts.push([section.title || "Chart", `Labels: ${section.labels.join(", ")}`, ...lines].filter(Boolean).join("\n"));
    } else if (section.type === "checklist") {
      parts.push(section.items.map((item) => `- [${item.done ? "x" : " "}] ${item.text}`).join("\n"));
    } else if (section.type === "callout") {
      parts.push(`> ${section.body}`);
    } else {
      parts.push(`**${section.label}:** ${section.value}${section.hint ? ` (${section.hint})` : ""}`);
    }
  }
  return parts.join("\n\n").trim();
}

const FENCE = /```(?:page|json)\s*([\s\S]*?)```/i;

export function extractPageFence(text: string): { document: PageDocument; rest: string } | null {
  const match = text.match(FENCE);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    const document = parsePageDocument(parsed);
    if (!document) return null;
    const rest = `${text.slice(0, match.index)}${text.slice((match.index ?? 0) + match[0].length)}`.trim();
    return { document, rest };
  } catch {
    return null;
  }
}

export function pageIntent(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (/\b(make|create|write|build|draft)\b.{0,40}\bpage\b/i.test(value)) return true;
  return /\bpage\b/i.test(value) && /\b(table|chart|compare|dashboard|checklist)\b/i.test(value);
}

export function pageFollowUp(text: string): boolean {
  return /\b(update|edit|change|revise|add to|tweak)\b.{0,40}\b(page|table|chart|it)\b/i.test(text)
    || /\b(that|the|this)\s+page\b/i.test(text);
}

export function pagePromptHint(existing?: { id: string; title: string } | null): string {
  const edit = existing
    ? `You are updating the existing My Bot Page "${existing.title}" (id ${existing.id}). Emit a full replacement document.`
    : "If the user wants a Page, dashboard, comparison with a table or chart, emit a My Bot Page.";
  return `${edit} End your reply with a fenced block tagged page containing JSON: {"title":"...","sections":[{"type":"markdown","body":"..."},{"type":"table","columns":["A","B"],"rows":[["1","2"]]},{"type":"chart","kind":"bar","labels":["A","B"],"series":[{"name":"n","values":[1,2]}]},{"type":"checklist","items":[{"text":"...","done":false}]},{"type":"callout","tone":"info","body":"..."},{"type":"stat","label":"...","value":"..."}]}`;
}
