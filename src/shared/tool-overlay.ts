export type ToolOverlayFlags = {
  settings: boolean;
  switcher: boolean;
  creating: boolean;
  groupDraft: boolean;
  toolEditor: boolean;
  toolMenu: boolean;
  shortcuts: boolean;
  pendingApproval: boolean;
  editTool: boolean;
  clearChat: boolean;
  deleteBot: boolean;
  addMenu: boolean;
  accountOpen: boolean;
  botMenu: boolean;
};

/** Native tool tiles paint above React. Hide them while any of these overlays is open. */
export function toolOverlayHidden(flags: ToolOverlayFlags): boolean {
  return Object.values(flags).some(Boolean);
}
