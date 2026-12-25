import type { ElevationHaloSkillsSnapshot } from "../shared/elevation";

export type ElevationWorkspaceView = {
  area: "command" | "engagement" | "list";
  tab: string;
  engagementId?: string | null;
  dealTab?: string | null;
};

export type ElevationWorkspaceSnapshot = {
  view: ElevationWorkspaceView;
  engagementsSummary: { id: string; name: string; stage: string; value?: number }[];
  activeEngagement?: {
    id: string;
    name: string;
    stage: string;
    notes?: string;
    nextStep?: string;
  } | null;
  openChecklist?: { id: string; title: string; status: string }[];
  recentDocuments?: { id: string; name: string; folder?: string }[];
  pendingApprovals?: { id: string; title: string; status: string }[];
  workbook?: {
    periods: string[];
    kpis: Record<string, number | null>;
    lines?: Array<{ statement: string; lineKey: string; label: string; values: Record<string, number | null> }>;
  } | null;
  cimSections?: { id: string; title: string; status: string }[];
  haloSkills?: ElevationHaloSkillsSnapshot["skills"];
};

export function snapshotToPromptBlock(snapshot: ElevationWorkspaceSnapshot): string {
  return [
    "Elevation HFC workspace snapshot (live):",
    JSON.stringify(snapshot, null, 2),
    "",
    "When you propose changes, append a fenced block:",
    "```halo-actions",
    '[{"type":"navigate","engagementId":"<id>","tab":"checklists"},{"type":"set_workbook_cells","engagementId":"<id>","cells":[{"statement":"income","lineKey":"revenue","periodId":"<period>","value":0}]}]',
    "```",
  ].join("\n");
}