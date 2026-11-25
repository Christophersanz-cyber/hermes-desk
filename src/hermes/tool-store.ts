import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DeskSettings } from "../shared/types";
import {
  hideOrRemoveTool,
  importLegacyTools,
  moveTool,
  normalizeToolsDocument,
  reorderTools,
  resolveTools,
  restoreDefaultTools,
  restoreHiddenTool,
  saveToolDraft,
  setPinnedIds,
  setToolIcon,
  type ToolDraft,
  type ToolSpec,
  type ToolsDocument,
} from "../shared/tools";
import { atomicWrite } from "./atomic";

export class ToolCatalog {
  private doc: ToolsDocument;

  constructor(private readonly dataDir: string, legacy?: Pick<DeskSettings, "tools" | "pinnedTools">) {
    const file = this.file();
    if (existsSync(file)) {
      try {
        this.doc = normalizeToolsDocument(JSON.parse(readFileSync(file, "utf8")) as unknown);
      } catch {
        this.doc = importLegacyTools(legacy?.tools ?? [], legacy?.pinnedTools ?? []);
        this.persist();
      }
      return;
    }
    this.doc = importLegacyTools(legacy?.tools ?? [], legacy?.pinnedTools ?? []);
    this.persist();
  }

  list(): ToolSpec[] {
    return resolveTools(this.doc);
  }

  find(id: string): ToolSpec | null {
    return this.list().find((tool) => tool.id === id) ?? null;
  }

  save(draft: ToolDraft): ToolSpec {
    const result = saveToolDraft(this.doc, draft);
    if ("error" in result) throw new Error(result.error);
    this.doc = result.doc;
    this.persist();
    if (draft.iconData !== undefined) this.writeIconFile(result.tool.id, result.tool.iconData);
    return result.tool;
  }

  remove(id: string): void {
    this.doc = hideOrRemoveTool(this.doc, id);
    this.persist();
  }

  restore(id: string): void {
    this.doc = restoreHiddenTool(this.doc, id);
    this.persist();
  }

  move(id: string, direction: -1 | 1): void {
    this.doc = moveTool(this.doc, id, direction);
    this.persist();
  }

  reorder(ids: readonly string[]): void {
    this.doc = reorderTools(this.doc, ids);
    this.persist();
  }

  setPins(ids: readonly string[]): void {
    this.doc = setPinnedIds(this.doc, ids);
    this.persist();
  }

  setIcon(id: string, iconData: string | null): void {
    const next = setToolIcon(this.doc, id, iconData);
    if (next === this.doc) return;
    this.doc = next;
    this.persist();
    this.writeIconFile(id, iconData);
  }

  iconFile(id: string): string {
    return path.join(this.dataDir, "tool-icons", `${id.replace(/[^a-z0-9-]/gi, "")}.img`);
  }

  private writeIconFile(id: string, iconData: string | null): void {
    const file = this.iconFile(id);
    if (!iconData) {
      if (existsSync(file)) unlinkSync(file);
      return;
    }
    const match = /^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/]+={0,2})$/i.exec(iconData.replace(/\s+/g, ""));
    if (!match) return;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(match[1], "base64"));
  }

  restoreDefaults(): void {
    this.doc = restoreDefaultTools(this.doc);
    this.persist();
  }

  private file(): string {
    return path.join(this.dataDir, "tools.json");
  }

  private persist(): void {
    atomicWrite(this.file(), `${JSON.stringify(this.doc, null, 2)}\n`);
  }
}
