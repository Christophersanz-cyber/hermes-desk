import type { ElevationDeskApi } from "../src/shared/api";
import type { ElevationDataResult } from "../src/shared/elevation";
import { ELEVATION_SUPABASE_URL_DEFAULT } from "../src/shared/elevation";

function err<T>(code: ElevationDataResult<T> extends { ok: false; code: infer C } ? C : never): ElevationDataResult<T> {
  return { ok: false, code, message: "Not available in test.", retryable: false } as ElevationDataResult<T>;
}

export function elevationDeskStub(overrides: Partial<ElevationDeskApi> = {}): ElevationDeskApi {
  const base: ElevationDeskApi = {
    authStatus: async () => ({
      signedIn: false,
      email: null,
      userId: null,
      mfaRequired: false,
      factorId: null,
      detail: "Signed out",
      projectRef: ELEVATION_SUPABASE_URL_DEFAULT.replace("https://", "").split(".")[0] ?? "",
      workspaceError: null,
    }),
    onAuthChanged: () => () => undefined,
    signIn: async () => ({ ok: false, message: "Not available in test." }),
    signInMfa: async () => ({ ok: false, message: "Not available in test." }),
    signOut: async () => undefined,
    commandCenter: async () => err("signed-out"),
    engagements: async () => err("signed-out"),
    engagement: async () => err("signed-out"),
    createEngagement: async () => err("signed-out"),
    setEngagementStage: async () => err("signed-out"),
    clients: async () => err("signed-out"),
    pipeline: async () => err("signed-out"),
    inbox: async () => err("signed-out"),
    approvals: async () => err("signed-out"),
    uploads: async () => err("signed-out"),
    openFolder: async () => undefined,
    openPortal: async () => undefined,
    pickLocalFiles: async () => ({ ok: false, message: "Not available in test." }),
    importLocalFilesToDataRoom: async () => ({ ok: false, message: "Not available in test." }),
    gdriveStatus: async () => ({ connected: false, detail: "Not available in test." }),
    documents: async () => err("signed-out"),
    uploadDocumentsFromLocal: async () => err("signed-out"),
    saveDocumentToLocal: async () => err("signed-out"),
    importDocumentFromGdrive: async () => err("signed-out"),
    contacts: async () => err("signed-out"),
    saveContact: async () => err("signed-out"),
    deleteContact: async () => err("signed-out"),
    updateClosing: async () => err("signed-out"),
    checklist: async () => err("signed-out"),
    saveChecklistItem: async () => err("signed-out"),
    addChecklistItem: async () => err("signed-out"),
    library: async () => err("signed-out"),
    uploadLibraryFromLocal: async () => err("signed-out"),
    saveLibraryToLocal: async () => err("signed-out"),
    auditLog: async () => err("signed-out"),
    approvalGates: async () => err("signed-out"),
    decideApprovalGate: async () => err("signed-out"),
    portalState: async () => err("signed-out"),
    setPortalAccess: async () => err("signed-out"),
    workbookLoad: async () => err("signed-out"),
    workbookSaveCell: async () => err("signed-out"),
    workbookSaveAssumptions: async () => err("signed-out"),
    workbookImportFromLocal: async () => err("signed-out"),
    workbookImportFromGdrive: async () => err("signed-out"),
    workbookApplyImport: async () => err("signed-out"),
    workbookExport: async () => err("signed-out"),
    cimLoad: async () => err("signed-out"),
    cimSaveSection: async () => err("signed-out"),
    cimReorder: async () => err("signed-out"),
    cimInsertFinancialSummary: async () => err("signed-out"),
    cimExport: async () => err("signed-out"),
    openLocalFile: async () => undefined,
    haloSkills: async () => ({
      ok: true,
      data: {
        skills: [],
        source: "merged",
      },
    }),
    haloSaveSkills: async () => ({
      ok: true,
      data: {
        skills: [],
        source: "local",
      },
    }),
    haloRun: async () => ({ ok: false, message: "Not available in test." }),
    onHaloStream: () => () => undefined,
  };
  return { ...base, ...overrides };
}