export type ElevationHaloNavigateTab =
  | "command-center"
  | "clients"
  | "engagements"
  | "pipeline"
  | "inbox"
  | "dataroom"
  | "templates"
  | "knowledge"
  | "deal-room"
  | "documents"
  | "checklists"
  | "workbook"
  | "cim"
  | "approvals"
  | "halo"
  | "audit"
  | "portal"
  | "contacts"
  | "package";

export type ElevationHaloWorkspaceAction =
  | { type: "navigate"; engagementId?: string; tab: ElevationHaloNavigateTab }
  | { type: "create_checklist_item"; engagementId: string; title: string; group?: string }
  | { type: "update_checklist_status"; engagementId: string; itemId: string; status: string; notes?: string }
  | { type: "draft_checklist_email"; engagementId: string; itemId?: string }
  | { type: "update_cim_section"; engagementId: string; sectionId: string; markdown: string; mode?: "append" | "replace" }
  | { type: "update_workbook_note"; engagementId: string; note: string }
  | { type: "add_workbook_adjustment"; engagementId: string; label: string; amount: number; periodId?: string }
  | { type: "update_engagement_stage"; engagementId: string; stage: string }
  | { type: "add_deal_note"; engagementId: string; note: string }
  | {
    type: "set_workbook_cells";
    engagementId: string;
    cells: Array<{
      statement: "income" | "balance" | "cashflow" | "debt" | "addbacks";
      lineKey: string;
      periodId: string;
      value: number | null;
      label?: string;
    }>;
  };

export type ParsedHaloReply = {
  text: string;
  actions: ElevationHaloWorkspaceAction[];
};

const ACTION_BLOCK = /```(?:halo-actions|json)\s*([\s\S]*?)```/gi;

function parseActionJson(raw: string): ElevationHaloWorkspaceAction[] {
  try {
    const data = JSON.parse(raw) as unknown;
    if (Array.isArray(data)) return data.filter(isAction) as ElevationHaloWorkspaceAction[];
    if (data && typeof data === "object" && Array.isArray((data as { actions?: unknown }).actions)) {
      return ((data as { actions: unknown[] }).actions).filter(isAction) as ElevationHaloWorkspaceAction[];
    }
  } catch {
    /* ignore */
  }
  return [];
}

function isAction(value: unknown): value is ElevationHaloWorkspaceAction {
  if (!value || typeof value !== "object") return false;
  const type = (value as { type?: string }).type;
  return typeof type === "string" && type.length > 0;
}

export function parseHaloWorkspaceReply(markdown: string): ParsedHaloReply {
  let text = markdown;
  const actions: ElevationHaloWorkspaceAction[] = [];
  for (const match of markdown.matchAll(ACTION_BLOCK)) {
    const block = match[1] ?? "";
    actions.push(...parseActionJson(block));
    text = text.replace(match[0], "").trim();
  }
  return { text: text.trim(), actions };
}

export function actionNeedsConfirm(action: ElevationHaloWorkspaceAction): boolean {
  switch (action.type) {
    case "navigate":
      return false;
    case "draft_checklist_email":
      return false;
    case "update_workbook_note":
      return false;
    default:
      return true;
  }
}