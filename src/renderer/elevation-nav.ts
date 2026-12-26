export type ElevationTopTab =
  | "command"
  | "clients"
  | "relationships"
  | "partners"
  | "engagements"
  | "workbook"
  | "pipeline"
  | "inbox"
  | "dataroom"
  | "loanboard"
  | "useoffunds"
  | "reviewqueue"
  | "creditpolicy"
  | "facts"
  | "spreads"
  | "templates"
  | "knowledge"
  | "approvals"
  | "audit";

export type ElevationDealTab =
  | "overview"
  | "documents"
  | "portal"
  | "buyers"
  | "contacts"
  | "ownership"
  | "collaborators"
  | "questions"
  | "checklist"
  | "workbook"
  | "package"
  | "halo"
  | "analysis"
  | "spread"
  | "loans"
  | "approvals"
  | "audit";

export const ELEVATION_TOP_TABS: { id: ElevationTopTab; label: string; group: string }[] = [
  { id: "command", label: "Home", group: "Workspace" },
  { id: "clients", label: "Clients", group: "Workspace" },
  { id: "relationships", label: "Relationships", group: "Workspace" },
  { id: "partners", label: "Limited partners", group: "Workspace" },
  { id: "engagements", label: "Engagements", group: "Workspace" },
  { id: "pipeline", label: "Pipeline", group: "Workspace" },
  { id: "inbox", label: "Inbox", group: "Workspace" },
  { id: "workbook", label: "Workbook", group: "Deal work" },
  { id: "dataroom", label: "Data Room", group: "Deal work" },
  { id: "loanboard", label: "Loan Board", group: "Deal work" },
  { id: "useoffunds", label: "Use of Funds", group: "Deal work" },
  { id: "reviewqueue", label: "Review Queue", group: "Deal work" },
  { id: "creditpolicy", label: "Credit Policy", group: "Deal work" },
  { id: "facts", label: "Cited Facts", group: "Deal work" },
  { id: "spreads", label: "Spreads", group: "Deal work" },
  { id: "templates", label: "Forms & Templates", group: "Library" },
  { id: "knowledge", label: "Knowledge", group: "Library" },
  { id: "approvals", label: "Approvals", group: "Governance" },
  { id: "audit", label: "Audit Log", group: "Governance" },
];

export const ELEVATION_DEAL_TABS: { id: ElevationDealTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "documents", label: "Documents" },
  { id: "portal", label: "Portals & NDAs" },
  { id: "buyers", label: "Buyers" },
  { id: "contacts", label: "Contacts & Q&A" },
  { id: "ownership", label: "Ownership" },
  { id: "collaborators", label: "Collaborators" },
  { id: "questions", label: "Client Questions" },
  { id: "checklist", label: "Checklist" },
  { id: "workbook", label: "Workbook & CIM" },
  { id: "loans", label: "Loans & Underwriting" },
  { id: "package", label: "Deal Package" },
  { id: "halo", label: "Halo AI" },
  { id: "analysis", label: "Analysis" },
  { id: "spread", label: "Spread" },
  { id: "approvals", label: "Approvals" },
  { id: "audit", label: "Audit Log" },
];

export type ElevationDealHubId = "overview" | "documents" | "portal" | "contacts" | "workbook" | "loans";

export const ELEVATION_DEAL_HUBS: {
  id: ElevationDealHubId;
  label: string;
  tabs: { id: ElevationDealTab; label: string }[];
}[] = [
  { id: "overview", label: "Overview", tabs: [{ id: "overview", label: "Summary" }, { id: "checklist", label: "Checklist" }] },
  { id: "documents", label: "Documents", tabs: [{ id: "documents", label: "Documents" }, { id: "package", label: "Deal Package" }] },
  { id: "portal", label: "Portals & NDAs", tabs: [{ id: "portal", label: "Portals & NDAs" }, { id: "buyers", label: "Buyers" }] },
  { id: "contacts", label: "Contacts & Q&A", tabs: [{ id: "contacts", label: "Contacts & Closing" }, { id: "ownership", label: "Ownership" }, { id: "collaborators", label: "Collaborators" }, { id: "questions", label: "Client Questions" }] },
  { id: "workbook", label: "Workbook & Halo", tabs: [{ id: "workbook", label: "Workbook & CIM" }, { id: "halo", label: "Halo AI" }, { id: "analysis", label: "Analysis" }, { id: "spread", label: "Spread" }] },
  { id: "loans", label: "Loans & Underwriting", tabs: [{ id: "loans", label: "Loans & Underwriting" }] },
];

export function dealHubForTab(tab: ElevationDealTab): ElevationDealHubId | null {
  if (tab === "approvals" || tab === "audit") return null;
  for (const hub of ELEVATION_DEAL_HUBS) {
    if (hub.tabs.some((item) => item.id === tab) || hub.id === tab) return hub.id;
  }
  return "overview";
}

export type ElevationNavState = {
  tab: ElevationTopTab;
  openEngagementId: string | null;
  detail: unknown;
  dealInitialTab: ElevationDealTab;
};

export type ElevationNavSnapshot = {
  tab: ElevationTopTab;
  engagementId: string | null;
  dealTab: ElevationDealTab;
  clientId: string | null;
  invitationId: string | null;
  scrollTop: number;
};

export function elevationNavEqual(a: ElevationNavSnapshot, b: ElevationNavSnapshot): boolean {
  return a.tab === b.tab
    && a.engagementId === b.engagementId
    && a.dealTab === b.dealTab
    && a.clientId === b.clientId
    && a.invitationId === b.invitationId;
}

export function defaultElevationNav(): ElevationNavSnapshot {
  return {
    tab: "command",
    engagementId: null,
    dealTab: "overview",
    clientId: null,
    invitationId: null,
    scrollTop: 0,
  };
}

export function clearEngagementNav(state: ElevationNavState, tab: ElevationTopTab): ElevationNavState {
  void state;
  return {
    tab,
    openEngagementId: null,
    detail: null,
    dealInitialTab: "overview",
  };
}

const HALO_TOP_TAB: Record<string, ElevationTopTab> = {
  "command-center": "command",
  clients: "clients",
  relationships: "relationships",
  engagements: "engagements",
  workbook: "workbook",
  pipeline: "pipeline",
  inbox: "inbox",
  dataroom: "dataroom",
  "loan-board": "loanboard",
  loanboard: "loanboard",
  "use-of-funds": "useoffunds",
  useoffunds: "useoffunds",
  "review-queue": "reviewqueue",
  reviewqueue: "reviewqueue",
  "credit-policy": "creditpolicy",
  creditpolicy: "creditpolicy",
  facts: "facts",
  "cited-facts": "facts",
  spreads: "spreads",
  templates: "templates",
  knowledge: "knowledge",
  approvals: "approvals",
  audit: "audit",
  "audit-log": "audit",
};

const HALO_DEAL_TAB: Record<string, ElevationDealTab> = {
  "deal-room": "overview",
  overview: "overview",
  workbook: "workbook",
  cim: "workbook",
  checklists: "checklist",
  documents: "documents",
  approvals: "approvals",
  halo: "halo",
  portal: "portal",
  contacts: "contacts",
  ownership: "ownership",
  questions: "questions",
  "client-questions": "questions",
  package: "package",
  loans: "loans",
  analysis: "analysis",
  spread: "spread",
  spreads: "spread",
  los: "loans",
  capacity: "loans",
  scenarios: "loans",
  underwriting: "loans",
  preflight: "loans",
  reports: "loans",
  review: "loans",
  credit: "loans",
  audit: "audit",
};

export function haloNavigateClearsEngagement(tab: string, engagementId?: string): boolean {
  if (engagementId && HALO_DEAL_TAB[tab]) return false;
  return true;
}

export function haloTopTab(tab: string): ElevationTopTab | null {
  return HALO_TOP_TAB[tab] ?? null;
}

export function haloDealTab(tab: string): ElevationDealTab {
  return HALO_DEAL_TAB[tab] ?? "overview";
}
