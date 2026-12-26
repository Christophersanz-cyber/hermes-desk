import type { IpcMain } from "electron";
import type { ElevationHaloAttachment } from "../shared/elevation";
import type { ElevationService } from "./service";
import { HaloTrace } from "./halo-trace";

type Wrap = (fn: (...args: unknown[]) => unknown) => (_event: unknown, ...args: unknown[]) => Promise<unknown>;

export function registerElevationIpc(ipcMain: IpcMain, wrap: Wrap, service: ElevationService): void {
  ipcMain.handle("elevation:auth-status", wrap(() => service.authStatus()));
  ipcMain.handle("elevation:sign-in", wrap((email, password) => service.signIn(String(email ?? ""), String(password ?? ""))));
  ipcMain.handle("elevation:sign-in-mfa", wrap((code, factorId) => service.verifyMfa(String(code ?? ""), factorId ? String(factorId) : undefined)));
  ipcMain.handle("elevation:verify-mfa", wrap((factorId, code) => service.verifyMfa(String(code ?? ""), factorId ? String(factorId) : undefined)));
  ipcMain.handle("elevation:cancel-mfa", wrap(() => { service.cancelPendingMfa(); return true; }));
  ipcMain.handle("elevation:sign-out", wrap(() => service.signOut()));
  ipcMain.handle("elevation:command-center", wrap(() => service.commandCenter()));
  ipcMain.handle("elevation:engagements", wrap((search, view) => service.listEngagements(String(search ?? ""), (view === "archived" || view === "all" ? view : "active"))));
  ipcMain.handle("elevation:engagement", wrap((id) => service.getEngagement(String(id ?? ""))));
  ipcMain.handle("elevation:engagement-create", wrap((name) => service.createEngagement(String(name ?? ""))));
  ipcMain.handle("elevation:engagement-archive", wrap((id) => service.archiveEngagement(String(id ?? ""))));
  ipcMain.handle("elevation:engagement-restore", wrap((id) => service.restoreEngagement(String(id ?? ""))));
  ipcMain.handle("elevation:engagement-delete", wrap((id, confirmName) => service.deleteEngagement(String(id ?? ""), String(confirmName ?? ""))));
  ipcMain.handle("elevation:engagement-stage", wrap((id, stage) => service.setEngagementStage(String(id ?? ""), String(stage ?? ""))));
  ipcMain.handle("elevation:clients", wrap(() => service.listClients()));
  ipcMain.handle("elevation:client-dashboard", wrap((clientId) => service.clientDashboard(String(clientId ?? ""))));
  ipcMain.handle("elevation:pipeline", wrap(() => service.pipeline()));
  ipcMain.handle("elevation:inbox", wrap(() => service.inbox()));
  ipcMain.handle("elevation:approvals", wrap(() => service.approvals()));
  ipcMain.handle("elevation:uploads", wrap(() => service.recentUploads()));
  ipcMain.handle("elevation:open-folder", wrap((folder) => service.openLocalFolder(String(folder ?? ""))));
  ipcMain.handle("elevation:open-portal", wrap(() => service.openPortal()));
  ipcMain.handle("elevation:pick-local-files", wrap((defaultPath) => service.pickLocalFiles(defaultPath ? String(defaultPath) : undefined)));
  ipcMain.handle("elevation:import-local-files", wrap((engagementId) => service.importLocalFilesToDataRoom(String(engagementId ?? ""))));
  ipcMain.handle("elevation:gdrive-status", wrap(() => service.gdriveStatus()));
  ipcMain.handle("elevation:gdrive-list", wrap((query) => service.listGdriveFiles(String(query ?? ""))));
  ipcMain.handle("elevation:data-room", wrap(() => service.listDataRoom()));
  ipcMain.handle("elevation:documents", wrap((engagementId) => service.listDocuments(String(engagementId ?? ""))));
  ipcMain.handle("elevation:document-reviews", wrap((engagementId) => service.listDocumentReviews(String(engagementId ?? ""))));
  ipcMain.handle("elevation:document-review-save", wrap((engagementId, review) => service.saveDocumentReview(String(engagementId ?? ""), review as never)));
  ipcMain.handle("elevation:documents-upload-local", wrap((engagementId, folder) => service.uploadFromLocal(String(engagementId ?? ""), String(folder ?? ""))));
  ipcMain.handle("elevation:documents-save-local", wrap((engagementId, documentId) => service.saveDocumentToLocal(String(engagementId ?? ""), String(documentId ?? ""))));
  ipcMain.handle("elevation:documents-import-gdrive", wrap((engagementId, folder, fileId) => service.importFromGdrive(String(engagementId ?? ""), String(folder ?? ""), String(fileId ?? ""))));
  ipcMain.handle("elevation:documents-rename", wrap((documentId, name) => service.renameDocument(String(documentId ?? ""), String(name ?? ""))));
  ipcMain.handle("elevation:documents-move", wrap((documentId, folder) => service.moveDocument(String(documentId ?? ""), String(folder ?? ""))));
  ipcMain.handle("elevation:documents-delete", wrap((documentId, confirmName) => service.deleteDocument(String(documentId ?? ""), String(confirmName ?? ""))));
  ipcMain.handle("elevation:templates-remove", wrap((itemId, confirmTitle) => service.removeWorkspaceTemplate(String(itemId ?? ""), String(confirmTitle ?? ""))));
  ipcMain.handle("elevation:contacts", wrap((engagementId) => service.listContacts(String(engagementId ?? ""))));
  ipcMain.handle("elevation:deal-ownership", wrap((engagementId) => service.dealOwnership(String(engagementId ?? ""))));
  ipcMain.handle("elevation:deal-ownership-save", wrap((engagementId, rows) => service.saveDealOwnership(String(engagementId ?? ""), Array.isArray(rows) ? rows as { name: string; percent: number | null; guarantor: boolean }[] : [])));
  ipcMain.handle("elevation:relationships", wrap(() => service.relationships()));
  ipcMain.handle("elevation:client-pipeline", wrap(() => service.clientPipeline()));
  ipcMain.handle("elevation:partners", wrap(() => service.limitedPartners()));
  ipcMain.handle("elevation:partners-action", wrap((body) => service.limitedPartnerAction(body && typeof body === "object" ? body as Record<string, unknown> : {})));
  ipcMain.handle("elevation:collaborators", wrap((engagementId) => service.dealCollaborators(String(engagementId ?? ""))));
  ipcMain.handle("elevation:collaborators-action", wrap((engagementId, body) => service.collaboratorAction(String(engagementId ?? ""), body && typeof body === "object" ? body as Record<string, unknown> : {})));
  ipcMain.handle("elevation:buyers", wrap((engagementId) => service.buyersBoard(String(engagementId ?? ""))));
  ipcMain.handle("elevation:buyers-action", wrap((engagementId, body) => service.buyersAction(String(engagementId ?? ""), body && typeof body === "object" ? body as Record<string, unknown> : {})));
  ipcMain.handle("elevation:workspace-settings", wrap(() => service.workspaceSettings()));
  ipcMain.handle("elevation:workspace-settings-save", wrap((body) => service.saveWorkspaceSettings(body && typeof body === "object" ? body as Record<string, unknown> : {})));
  ipcMain.handle("elevation:mfa-factors", wrap(() => service.listMfaFactors()));
  ipcMain.handle("elevation:mfa-enroll", wrap(() => service.startMfaEnrollment()));
  ipcMain.handle("elevation:mfa-verify", wrap((factorId, code) => service.verifyMfaEnrollment(String(factorId ?? ""), String(code ?? ""))));
  ipcMain.handle("elevation:mfa-remove", wrap((factorId) => service.removeMfaFactor(String(factorId ?? ""))));
  ipcMain.handle("elevation:password-change", wrap((current, nextPassword, code) => service.changeAdvisorPassword(String(current ?? ""), String(nextPassword ?? ""), String(code ?? ""))));
  ipcMain.handle("elevation:password-reset", wrap((email) => service.requestPasswordReset(String(email ?? ""))));
  ipcMain.handle("elevation:contact-save", wrap((engagementId, contact) => service.saveContact(String(engagementId ?? ""), contact as never)));
  ipcMain.handle("elevation:contact-delete", wrap((participantId) => service.deleteContact(String(participantId ?? ""))));
  ipcMain.handle("elevation:closing-update", wrap((engagementId, patch) => service.updateClosing(String(engagementId ?? ""), patch as never)));
  ipcMain.handle("elevation:checklist", wrap((engagementId) => service.checklist(String(engagementId ?? ""))));
  ipcMain.handle("elevation:checklist-save", wrap((engagementId, itemId, status, notes) => service.saveChecklist(String(engagementId ?? ""), String(itemId ?? ""), String(status ?? "requested") as never, String(notes ?? ""))));
  ipcMain.handle("elevation:checklist-add", wrap((engagementId, title, group) => service.addChecklist(String(engagementId ?? ""), String(title ?? ""), String(group ?? ""))));
  ipcMain.handle("elevation:library", wrap((search, category) => service.library(String(search ?? ""), String(category ?? "all"))));
  ipcMain.handle("elevation:library-upload-local", wrap((category, title) => service.uploadLibraryFromLocal(String(category ?? ""), String(title ?? ""))));
  ipcMain.handle("elevation:library-save-local", wrap((itemId) => service.saveLibraryToLocal(String(itemId ?? ""))));
  ipcMain.handle("elevation:templates", wrap((search, category) => service.templates(String(search ?? ""), String(category ?? "all"))));
  ipcMain.handle("elevation:templates-upload-local", wrap((input) => service.uploadTemplatesFromLocal((input ?? {}) as never)));
  ipcMain.handle("elevation:templates-open", wrap((itemId) => service.openTemplate(String(itemId ?? ""))));
  ipcMain.handle("elevation:templates-download", wrap((itemId) => service.downloadTemplate(String(itemId ?? ""))));
  ipcMain.handle("elevation:templates-add-to-deal", wrap((itemId, dealId) => service.addTemplateToDeal(String(itemId ?? ""), String(dealId ?? ""))));
  ipcMain.handle("elevation:templates-request-client", wrap((itemId, dealId, note) => service.requestTemplateFromClient(String(itemId ?? ""), String(dealId ?? ""), String(note ?? ""))));
  ipcMain.handle("elevation:deal-package", wrap((engagementId) => service.dealPackage(String(engagementId ?? ""))));
  ipcMain.handle("elevation:listing-save", wrap((engagementId, draft) => service.saveListing(String(engagementId ?? ""), draft as never)));
  ipcMain.handle("elevation:faq-generate", wrap((engagementId) => service.generateBuyerFaq(String(engagementId ?? ""))));
  ipcMain.handle("elevation:faq-save", wrap((engagementId, answers) => service.saveFaq(String(engagementId ?? ""), (answers ?? {}) as Record<string, string>)));
  ipcMain.handle("elevation:faq-export", wrap((engagementId) => service.exportBuyerFaq(String(engagementId ?? ""))));
  ipcMain.handle("elevation:halo-apply-action", wrap((action) => service.applyHaloAction(action)));
  ipcMain.handle("elevation:audit-log", wrap((engagementId) => service.auditLog(String(engagementId ?? ""))));
  ipcMain.handle("elevation:audit-admin", wrap(() => service.auditAdminState()));
  ipcMain.handle("elevation:audit-clear", wrap((confirm) => service.clearAuditLog(String(confirm ?? ""))));
  ipcMain.handle("elevation:audit-lock", wrap((locked) => service.setAuditLock(Boolean(locked))));
  ipcMain.handle("elevation:approval-gates", wrap(() => service.approvalGates()));
  ipcMain.handle("elevation:approval-decide", wrap((workflowId, gateId, decision, note) => service.decideGate(String(workflowId ?? ""), String(gateId ?? ""), String(decision ?? "") as never, String(note ?? ""))));
  ipcMain.handle("elevation:portal-state", wrap((engagementId) => service.portalState(String(engagementId ?? ""))));
  ipcMain.handle("elevation:portal-access", wrap((accessId, revoked) => service.setPortalAccess(String(accessId ?? ""), Boolean(revoked))));
  ipcMain.handle("elevation:client-link", wrap((input) => service.clientLink((input ?? {}) as never)));
  ipcMain.handle("elevation:client-link-open", wrap((url) => service.openClientLink(String(url ?? ""))));
  ipcMain.handle("elevation:client-link-copy", wrap((url) => service.copyClientLink(String(url ?? ""))));
  ipcMain.handle("elevation:client-link-copy-draft", wrap((draft) => service.copyClientLinkDraft((draft ?? {}) as never)));
  ipcMain.handle("elevation:portal-email-send", wrap((input) => service.sendPortalEmail((input ?? {}) as never)));
  ipcMain.handle("elevation:web-os-library", wrap((search, category) => service.webOsLibrary(String(search ?? ""), String(category ?? "all"))));
  ipcMain.handle("elevation:web-os-library-file", wrap((input) => service.downloadWebOsLibraryFile((input ?? {}) as never)));
  ipcMain.handle("elevation:web-os-open", wrap((path) => service.openWebOs(String(path ?? "/"))));
  ipcMain.handle("elevation:sop-search", wrap((query) => service.searchSop(String(query ?? ""))));
  ipcMain.handle("elevation:industry-search", wrap((query) => service.searchIndustry(String(query ?? ""))));
  ipcMain.handle("elevation:nda-envelopes", wrap((dealId) => service.listNdaEnvelopes(String(dealId ?? ""))));
  ipcMain.handle("elevation:seller-intake", wrap((engagementId) => service.sellerIntake(String(engagementId ?? ""))));
  ipcMain.handle("elevation:nda-envelope-send", wrap((input) => service.sendNdaEnvelope((input ?? {}) as never)));
  ipcMain.handle("elevation:nda-envelope-pdf", wrap((dealId, envelopeId) => service.downloadEnvelopePdf(String(dealId ?? ""), String(envelopeId ?? ""))));
  ipcMain.handle("elevation:nda-blank", wrap((dealId) => service.downloadBlankNda(String(dealId ?? ""))));
  ipcMain.handle("elevation:nda-signed", wrap((dealId, accessId) => service.downloadSignedNda(String(dealId ?? ""), String(accessId ?? ""))));
  ipcMain.handle("elevation:nda-copy-link", wrap((url) => service.copyNdaSigningLink(String(url ?? ""))));
  ipcMain.handle("elevation:questions", wrap((dealId) => service.listQuestions(dealId ? String(dealId) : undefined)));
  ipcMain.handle("elevation:questions-reply", wrap((dealId, reply) => service.replyQuestion(String(dealId ?? ""), String(reply ?? ""))));
  ipcMain.handle("elevation:loan-board", wrap((q, sort) => service.loanBoard(String(q ?? ""), String(sort ?? "name"))));
  ipcMain.handle("elevation:loan-board-save", wrap((input) => service.saveLenderSubmission((input ?? {}) as never)));
  ipcMain.handle("elevation:use-of-funds", wrap((input) => service.useOfFunds((input ?? {}) as never)));
  ipcMain.handle("elevation:los-math", wrap((input) => service.losMath((input ?? {}) as never)));
  ipcMain.handle("elevation:review-queue", wrap(() => service.reviewQueue()));
  ipcMain.handle("elevation:credit-policy", wrap(() => service.creditPolicy()));
  ipcMain.handle("elevation:credit-policy-save", wrap((enabled) => service.saveCreditPolicy(Array.isArray(enabled) ? enabled.map(String) : [])));
  ipcMain.handle("elevation:deal-loans", wrap((dealId) => service.dealLoanSuite(String(dealId ?? ""))));
  ipcMain.handle("elevation:deal-loans-save", wrap((dealId, action) => service.saveDealLoanAction(String(dealId ?? ""), (action ?? {}) as Record<string, unknown>)));
  ipcMain.handle("elevation:deal-loans-download", wrap((dealId, input) => service.downloadDealLoanReport(String(dealId ?? ""), (input ?? {}) as never)));
  ipcMain.handle("elevation:halo-analysis", wrap((dealId) => service.haloAnalysis(String(dealId ?? ""))));
  ipcMain.handle("elevation:halo-analysis-action", wrap((dealId, action, skillId) => service.haloAnalysisAction(String(dealId ?? ""), String(action ?? ""), skillId ? String(skillId) : undefined)));
  ipcMain.handle("elevation:halo-facts", wrap((dealId) => service.haloFacts(dealId ? String(dealId) : undefined)));
  ipcMain.handle("elevation:halo-spreads", wrap(() => service.haloSpreads()));
  ipcMain.handle("elevation:halo-deal-spread", wrap((dealId) => service.haloDealSpread(String(dealId ?? ""))));
  ipcMain.handle("elevation:halo-spread-action", wrap((dealId, action, layoutId) => service.haloSpreadAction(String(dealId ?? ""), String(action ?? ""), layoutId ? String(layoutId) : undefined)));
  ipcMain.handle("elevation:workbook-load", wrap((engagementId) => service.workbookLoad(String(engagementId ?? ""))));
  ipcMain.handle("elevation:workbook-save-cell", wrap((engagementId, statement, lineKey, periodId, value) =>
    service.workbookSaveCell(String(engagementId ?? ""), String(statement ?? "income") as never, String(lineKey ?? ""), String(periodId ?? ""), value === null || value === undefined ? null : Number(value))));
  ipcMain.handle("elevation:workbook-save-assumptions", wrap((engagementId, assumptions) => service.workbookSaveAssumptions(String(engagementId ?? ""), assumptions as never)));
  ipcMain.handle("elevation:workbook-import-local", wrap((engagementId) => service.workbookImportFromLocal(String(engagementId ?? ""))));
  ipcMain.handle("elevation:workbook-import-local-files", wrap((engagementId) => service.workbookImportLocalFiles(String(engagementId ?? ""))));
  ipcMain.handle("elevation:workbook-file-imported", wrap((engagementId, preview, folder) => service.fileImportedDocument(String(engagementId ?? ""), preview as never, String(folder ?? "Halo filed documents"))));
  ipcMain.handle("elevation:workbook-import-gdrive", wrap((engagementId, fileId) => service.workbookImportFromGdrive(String(engagementId ?? ""), String(fileId ?? ""))));
  ipcMain.handle("elevation:workbook-import-gdrive-folder-files", wrap((engagementId) => service.workbookImportGdriveFolderFiles(String(engagementId ?? ""))));
  ipcMain.handle("elevation:workbook-apply-import", wrap((engagementId, preview) => service.workbookApplyImport(String(engagementId ?? ""), preview as never)));
  ipcMain.handle("elevation:workbook-apply-halo-spread", wrap((engagementId, payload, brain, sourceName) => service.workbookApplyHaloSpread(String(engagementId ?? ""), payload as never, String(brain ?? ""), String(sourceName ?? ""))));
  ipcMain.handle("elevation:workbook-undo-import", wrap((engagementId) => service.workbookUndoImport(String(engagementId ?? ""))));
  ipcMain.handle("elevation:workbook-choose-company", wrap((engagementId, companyId) => service.workbookChooseImportCompany(String(engagementId ?? ""), String(companyId ?? ""))));
  ipcMain.handle("elevation:workbook-set-lock", wrap((engagementId, locked) => service.workbookSetLock(String(engagementId ?? ""), locked === true)));
  ipcMain.handle("elevation:workbook-update-line", wrap((engagementId, lineId, patch) => service.workbookUpdateLine(String(engagementId ?? ""), String(lineId ?? ""), (patch ?? {}) as never)));
  ipcMain.handle("elevation:workbook-set-included", wrap((engagementId, companyId, included) => service.workbookSetCompanyIncluded(String(engagementId ?? ""), String(companyId ?? ""), included === true)));
  ipcMain.handle("elevation:workbook-assign-file", wrap((engagementId, fileId, companyId) => service.workbookAssignFile(String(engagementId ?? ""), String(fileId ?? ""), String(companyId ?? ""))));
  ipcMain.handle("elevation:workbook-create-company", wrap((engagementId, name, code, kind) => service.workbookCreateCompany(String(engagementId ?? ""), String(name ?? ""), String(code ?? ""), String(kind ?? ""))));
  ipcMain.handle("elevation:workbook-keep-desk", wrap((engagementId) => service.workbookKeepDeskFigures(String(engagementId ?? ""))));
  ipcMain.handle("elevation:workbook-use-web", wrap((engagementId) => service.workbookUseWebFigures(String(engagementId ?? ""))));
  ipcMain.handle("elevation:workbook-export", wrap((engagementId, options) => service.workbookExport(String(engagementId ?? ""), options as never)));
  ipcMain.handle("elevation:workbook-cover-export", wrap((engagementId, kind) => service.workbookCoverExport(String(engagementId ?? ""), String(kind ?? "xlsx") as never)));
  ipcMain.handle("elevation:workbook-source-document", wrap((engagementId, documentId) => service.workbookSourceDocument(String(engagementId ?? ""), String(documentId ?? ""))));
  ipcMain.handle("elevation:cim-load", wrap((engagementId) => service.cimLoad(String(engagementId ?? ""))));
  ipcMain.handle("elevation:cim-save-section", wrap((engagementId, section) => service.cimSaveSection(String(engagementId ?? ""), section as never)));
  ipcMain.handle("elevation:cim-reorder", wrap((engagementId, orderedIds) => service.cimReorder(String(engagementId ?? ""), orderedIds as string[])));
  ipcMain.handle("elevation:cim-insert-financial", wrap((engagementId, sectionId) => service.cimInsertFinancialSummary(String(engagementId ?? ""), String(sectionId ?? ""))));
  ipcMain.handle("elevation:cim-export", wrap((engagementId, options) => service.cimExport(String(engagementId ?? ""), options as never)));
  ipcMain.handle("elevation:open-local-file", wrap((filePath) => service.openLocalFile(String(filePath ?? ""))));
  ipcMain.handle("elevation:halo-skills", wrap(() => service.haloSkills()));
  ipcMain.handle("elevation:halo-skills-save", wrap((rows) => service.haloSaveSkills(Array.isArray(rows) ? rows as never : [])));
}

function cleanAttachments(raw: unknown, allowed?: (filePath: string) => boolean, max = 8): ElevationHaloAttachment[] {
  if (!Array.isArray(raw)) return [];
  const files: ElevationHaloAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as { name?: unknown; path?: unknown; bytes?: unknown };
    const filePath = typeof row.path === "string" ? row.path : "";
    const name = typeof row.name === "string" ? row.name : "";
    if (!filePath || !name) continue;
    if (allowed && !allowed(filePath)) continue;
    files.push({
      name,
      path: filePath,
      bytes: typeof row.bytes === "number" ? row.bytes : undefined,
    });
  }
  return files.slice(0, max);
}

export function registerElevationHaloRunIpc(
  ipcMain: IpcMain,
  service: ElevationService,
  redact: (value: string) => string,
  allowedPath?: (filePath: string) => boolean,
): void {
  ipcMain.handle("elevation:halo-run", async (event, engagementId, request) => {
    try {
      const body = (request ?? {}) as {
        requestId?: string;
        skillId?: string;
        customPrompt?: string;
        cimSectionId?: string;
        importPreview?: unknown;
        attachments?: unknown;
        conversationHistory?: unknown;
        workspaceSnapshot?: unknown;
      };
      const requestId = String(body.requestId ?? "");
      const send = (payload: unknown) => {
        if (event.sender.isDestroyed()) return;
        event.sender.send("elevation:halo-stream", payload);
      };
      const trace = new HaloTrace(requestId, send);
      trace.start();
      return await service.haloRun(String(engagementId ?? ""), {
        requestId,
        skillId: body.skillId as never,
        customPrompt: typeof body.customPrompt === "string" ? body.customPrompt : undefined,
        cimSectionId: typeof body.cimSectionId === "string" ? body.cimSectionId : undefined,
        importPreview: body.importPreview as never,
        attachments: cleanAttachments(body.attachments, allowedPath),
        conversationHistory: Array.isArray(body.conversationHistory) ? body.conversationHistory as never : undefined,
        workspaceSnapshot: body.workspaceSnapshot,
      }, (text) => {
        trace.delta(text);
      }, trace.progress());
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : "Halo could not run.");
      throw new Error(message.slice(0, 300), { cause: error });
    }
  });

  ipcMain.handle("elevation:deal-build", async (event, request) => {
    try {
      const body = (request ?? {}) as {
        requestId?: string;
        files?: unknown;
        engagementType?: string;
        instructions?: string;
      };
      const requestId = String(body.requestId ?? "");
      const send = (payload: unknown) => {
        if (event.sender.isDestroyed()) return;
        event.sender.send("elevation:deal-build-stream", payload);
      };
      const trace = new HaloTrace(requestId, send);
      trace.start();
      const files = cleanAttachments(body.files, undefined, 12);
      const engagementType = body.engagementType === "sell_side" || body.engagementType === "buy_side" || body.engagementType === "loan_origination"
        ? body.engagementType
        : "auto";
      const result = await service.dealBuild({
        requestId,
        files,
        engagementType,
        instructions: typeof body.instructions === "string" ? body.instructions : "",
      }, trace.progress());
      if (result.ok) {
        send({ ...trace.snapshot(), summary: result.summary, text: trace.snapshot().text });
      }
      return result;
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : "Halo could not build this engagement.");
      throw new Error(message.slice(0, 300), { cause: error });
    }
  });
}