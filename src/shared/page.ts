import type { PageDocument, PageSection } from "./types";

const TITLE = 80;
const TEXT = 8000;
const CELLS = 40;
const ROWS = 40;
const SERIES = 8;
const SECTIONS = 40;
const CHECKS = 200;

function checklistItemId(text: string, index: number, given: unknown): string {
  if (typeof given === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(given)) return given;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `c${index.toString(36)}${(hash >>> 0).toString(36)}`;
}

export { checklistItemId };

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
      ? row.items.flatMap((item, index) => {
        if (typeof item === "string") {
          const text = clip(item, 200).trim();
          return text ? [{ id: checklistItemId(text, index, ""), text, done: false }] : [];
        }
        if (!item || typeof item !== "object") return [];
        const part = item as { id?: unknown; text?: unknown; done?: unknown };
        const text = clip(part.text, 200).trim();
        return text ? [{ id: checklistItemId(text, index, part.id), text, done: part.done === true }] : [];
      }).slice(0, CHECKS)
      : [];
    const title = clip(row.title, 80).trim();
    return items.length ? { type: "checklist", ...(title ? { title } : {}), items } : null;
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
    }).slice(0, SECTIONS)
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
      const lines = section.items.map((item) => `- [${item.done ? "x" : " "}] ${item.text}`);
      parts.push([section.title, ...lines].filter(Boolean).join("\n"));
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

function checklistQuestion(text: string): boolean {
  return /^\s*(what|who|why|how|when|where)\b/i.test(text)
    && /\bchecklist\b/i.test(text)
    && !/\b(make|create|give|write|build|draft|new)\b/i.test(text);
}

function checklistRequest(text: string): boolean {
  if (/\b(checklist|to-?do list|packing list|shopping list|grocery list)\b/i.test(text)
    && /\b(make|create|write|build|draft|give|new|need|want|from)\b/i.test(text)) return true;
  if (/\b(check off|tick off|tap through)\b/i.test(text) && /\b(list|checklist|something|items)\b/i.test(text)) return true;
  return false;
}

export function pageIntent(text: string): boolean {
  const value = text.trim();
  if (!value || checklistQuestion(value)) return false;
  if (/\b(make|create|write|build|draft|give)\b.{0,48}\bpage\b/i.test(value)) return true;
  if (/\bpage\b/i.test(value) && /\b(table|chart|compare|dashboard|checklist)\b/i.test(value)) return true;
  return checklistRequest(value);
}

export function pageFollowUp(text: string): boolean {
  return /\b(update|edit|change|revise|add to|tweak)\b.{0,40}\b(page|table|chart|it|list)\b/i.test(text)
    || /\b(that|the|this)\s+page\b/i.test(text)
    || /\bnew checklist\b/i.test(text)
    || /\bupdate the list\b/i.test(text)
    || /\badd\b.{0,48}\bto (?:my |the |our )?(?:list|checklist)\b/i.test(text);
}

export function pagePromptHint(existing?: { id: string; title: string } | null): string {
  const edit = existing
    ? `You are updating the existing Elevate OS Page "${existing.title}" (id ${existing.id}). Emit one full replacement document. Keep checklist item text identical when that item should keep its tick.`
    : "If the user wants a Page, a checklist, a to-do, a packing list, a shopping or grocery list, something they can check off, a dashboard, or a comparison with a table or chart, emit an Elevate OS Page.";
  return `${edit} For a checklist, group items by aisle or category. Put a markdown section with a heading before each group, or set the optional title on each checklist section. Use checklist items, not a table of rows. Do not write an HTML file, a visualize call, or a canvas file on this computer. Do not print tool-call text. The person reads a short sentence, and the only structured output is one fenced block tagged page. End your reply with a fenced block tagged page containing JSON: {"title":"...","sections":[{"type":"markdown","body":"## Produce"},{"type":"checklist","title":"Produce","items":[{"text":"kale","done":false}]},{"type":"table","columns":["A","B"],"rows":[["1","2"]]},{"type":"chart","kind":"bar","labels":["A","B"],"series":[{"name":"n","values":[1,2]}]},{"type":"callout","tone":"info","body":"..."},{"type":"stat","label":"...","value":"..."}]}`;
}

/** Keep ticks when a replacement page repeats an item's text. */
export function carryChecklistDone(previous: PageDocument | undefined, next: PageDocument): PageDocument {
  if (!previous) return next;
  const prior = new Map<string, { id: string; done: boolean }>();
  for (const section of previous.sections) {
    if (section.type !== "checklist") continue;
    for (const item of section.items) {
      const known = prior.get(item.text);
      prior.set(item.text, { id: item.id, done: item.done || known?.done === true });
    }
  }
  return {
    ...next,
    sections: next.sections.map((section) => {
      if (section.type !== "checklist") return section;
      return {
        ...section,
        items: section.items.map((item) => {
          const old = prior.get(item.text);
          if (!old) return item;
          return { ...item, id: old.id || item.id, done: old.done || item.done };
        }),
      };
    }),
  };
}
