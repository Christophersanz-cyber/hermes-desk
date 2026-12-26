export type DeskCreditRule = { id: string; name: string; enabled: boolean; group: string };
export type DeskDealType = { id: string; kind: string; label: string; enabled: boolean };
export type DeskMasterItem = { id: string; title: string; group: string; everyDeal: boolean; typeIds: string[]; enabled: boolean };
export type DeskLayout = { id: string; name: string; version: number; lines: string[]; base: string };
export type DeskModule = { key: string; label: string; enabled: boolean };
export type DeskRouting = { task: string; label: string; model: string };
export type DeskUsage = { id: string; task: string; model: string; promptTokens: number; completionTokens: number; estimatedCostUsd: number; createdAt: string };
export type DeskMemory = { id: string; scope: string; body: string; createdAt: string };
export type DeskWorkflow = { id: string; name: string; status: string; description: string };
export type DeskDevice = { id: string; name: string; createdAt: string };

export type DeskWorkspaceSettings = {
  canEdit: boolean;
  credit: DeskCreditRule[];
  catalog: { types: DeskDealType[]; items: DeskMasterItem[] };
  layouts: DeskLayout[];
  modules: DeskModule[];
  routing: DeskRouting[];
  models: { id: string; label: string }[];
  usage: DeskUsage[];
  memories: DeskMemory[];
  workflows: DeskWorkflow[];
  devices: DeskDevice[];
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.flatMap((row) => {
    const item = record(row);
    return item ? [item] : [];
  }) : [];
}

export function parseWorkspaceSettings(value: unknown): DeskWorkspaceSettings | null {
  const root = record(value);
  const catalog = record(root?.catalog);
  if (!root || root.ok !== true || !catalog || !Array.isArray(root.credit) || !Array.isArray(catalog.types) || !Array.isArray(catalog.items)) return null;
  return {
    canEdit: root.canEdit === true,
    credit: rows(root.credit).flatMap((row) => typeof row.id === "string" && typeof row.name === "string" ? [{ id: row.id, name: row.name, enabled: row.enabled !== false, group: typeof row.group === "string" ? row.group : "" }] : []),
    catalog: {
      types: rows(catalog.types).flatMap((row) => typeof row.id === "string" && typeof row.label === "string" ? [{ id: row.id, kind: typeof row.kind === "string" ? row.kind : "transaction", label: row.label, enabled: row.enabled !== false }] : []),
      items: rows(catalog.items).flatMap((row) => typeof row.id === "string" && typeof row.title === "string" ? [{
        id: row.id,
        title: row.title,
        group: typeof row.group === "string" ? row.group : "",
        everyDeal: row.everyDeal === true,
        typeIds: Array.isArray(row.typeIds) ? row.typeIds.filter((id): id is string => typeof id === "string") : [],
        enabled: row.enabled !== false,
      }] : []),
    },
    layouts: rows(root.layouts).flatMap((row) => typeof row.id === "string" && typeof row.name === "string" ? [{ id: row.id, name: row.name, version: typeof row.version === "number" ? row.version : 1, lines: Array.isArray(row.lines) ? row.lines.filter((line): line is string => typeof line === "string") : [], base: typeof row.base === "string" ? row.base : "" }] : []),
    modules: rows(root.modules).flatMap((row) => typeof row.key === "string" ? [{ key: row.key, label: typeof row.label === "string" ? row.label : row.key, enabled: row.enabled === true }] : []),
    routing: rows(root.routing).flatMap((row) => typeof row.task === "string" ? [{ task: row.task, label: typeof row.label === "string" ? row.label : row.task, model: typeof row.model === "string" ? row.model : "" }] : []),
    models: rows(root.models).flatMap((row) => typeof row.id === "string" ? [{ id: row.id, label: typeof row.label === "string" ? row.label : row.id }] : []),
    usage: rows(root.usage).flatMap((row) => typeof row.id === "string" ? [{
      id: row.id,
      task: typeof row.task === "string" ? row.task : "",
      model: typeof row.model === "string" ? row.model : "",
      promptTokens: typeof row.promptTokens === "number" ? row.promptTokens : 0,
      completionTokens: typeof row.completionTokens === "number" ? row.completionTokens : 0,
      estimatedCostUsd: typeof row.estimatedCostUsd === "number" ? row.estimatedCostUsd : 0,
      createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    }] : []),
    memories: rows(root.memories).flatMap((row) => typeof row.id === "string" && typeof row.body === "string" ? [{ id: row.id, scope: typeof row.scope === "string" ? row.scope : "", body: row.body, createdAt: typeof row.createdAt === "string" ? row.createdAt : "" }] : []),
    workflows: rows(root.workflows).flatMap((row) => typeof row.id === "string" && typeof row.name === "string" ? [{ id: row.id, name: row.name, status: typeof row.status === "string" ? row.status : "", description: typeof row.description === "string" ? row.description : "" }] : []),
    devices: rows(root.devices).flatMap((row) => typeof row.id === "string" ? [{ id: row.id, name: typeof row.name === "string" ? row.name : "", createdAt: typeof row.createdAt === "string" ? row.createdAt : "" }] : []),
  };
}
