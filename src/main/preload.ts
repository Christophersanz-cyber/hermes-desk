import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AccountProfile } from "../shared/profile";
import type { ChatEvent, DeskSettings } from "../shared/types";
import type { DeskApi } from "../shared/api";
import type { UpdateView } from "../shared/updates";
import type { MeterSnapshot } from "../shared/usage-meter";
import type { CursorWatch } from "../shared/cursor";

const api: DeskApi = {
  boot: () => ipcRenderer.invoke("boot"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  updateSettings: (patch) => ipcRenderer.invoke("settings:update", patch),
  onSettings: (listener) => {
    const wrapped = (_event: unknown, settings: DeskSettings) => listener(settings);
    ipcRenderer.on("settings:changed", wrapped);
    return () => ipcRenderer.removeListener("settings:changed", wrapped);
  },
  listBots: () => ipcRenderer.invoke("bots:list"),
  createBot: (input) => ipcRenderer.invoke("bots:create", input),
  setAppearance: (slug, appearance) => ipcRenderer.invoke("bots:appearance", slug, appearance),
  setDescription: (slug, description) => ipcRenderer.invoke("bots:description", slug, description),
  setModel: (slug, provider, model) => ipcRenderer.invoke("bots:model", slug, provider, model),
  getAccount: () => ipcRenderer.invoke("account:get"),
  saveAccount: (profile) => ipcRenderer.invoke("account:save", profile),
  onAccount: (listener) => {
    const wrapped = (_event: unknown, profile: AccountProfile) => listener(profile);
    ipcRenderer.on("account:changed", wrapped);
    return () => ipcRenderer.removeListener("account:changed", wrapped);
  },
  connections: () => ipcRenderer.invoke("connections:get"),
  ollamaStatus: () => ipcRenderer.invoke("ollama:status"),
  ollamaPull: (name) => ipcRenderer.invoke("ollama:pull", name),
  ollamaChat: (model, text) => ipcRenderer.invoke("ollama:chat", model, text),
  orchestratorStatus: () => ipcRenderer.invoke("orchestrator:status"),
  saveAnthropicKey: (secret) => ipcRenderer.invoke("orchestrator:key", secret),
  clearAnthropicKey: () => ipcRenderer.invoke("orchestrator:key-clear"),
  saveOpenAIKey: (secret) => ipcRenderer.invoke("orchestrator:openai-key", secret),
  clearOpenAIKey: () => ipcRenderer.invoke("orchestrator:openai-key-clear"),
  modelCatalog: () => ipcRenderer.invoke("models:catalog"),
  cursorStatus: () => ipcRenderer.invoke("cursor:status"),
  saveCursorKey: (secret) => ipcRenderer.invoke("cursor:key", secret),
  clearCursorKey: () => ipcRenderer.invoke("cursor:key-clear"),
  cursorList: () => ipcRenderer.invoke("cursor:list"),
  cursorLaunch: (repo, prompt, ref) => ipcRenderer.invoke("cursor:launch", repo, prompt, ref),
  cursorFollow: (id, prompt) => ipcRenderer.invoke("cursor:follow", id, prompt),
  cursorStop: (id) => ipcRenderer.invoke("cursor:stop", id),
  cursorWatch: (id) => ipcRenderer.invoke("cursor:watch", id),
  cursorLocal: (prompt) => ipcRenderer.invoke("cursor:local", prompt),
  cursorMerge: (prUrl) => ipcRenderer.invoke("cursor:merge", prUrl),
  onCursor: (listener) => {
    const wrapped = (_event: unknown, watch: CursorWatch) => listener(watch);
    ipcRenderer.on("cursor:progress", wrapped);
    return () => ipcRenderer.removeListener("cursor:progress", wrapped);
  },
  onInbox: (listener) => {
    const wrapped = (_event: unknown, payload: { slug: string }) => listener(payload);
    ipcRenderer.on("inbox:changed", wrapped);
    return () => ipcRenderer.removeListener("inbox:changed", wrapped);
  },
  onChatChanged: (listener) => {
    const wrapped = (_event: unknown, payload: { slug: string }) => listener(payload);
    ipcRenderer.on("chat:changed", wrapped);
    return () => ipcRenderer.removeListener("chat:changed", wrapped);
  },
  addCapability: (input) => ipcRenderer.invoke("orchestrator:add", input),
  removeCapability: (id) => ipcRenderer.invoke("orchestrator:remove", id),
  tasks: () => ipcRenderer.invoke("tasks:list"),
  deskBrief: () => ipcRenderer.invoke("desk:brief"),
  deskBriefCalendar: (window) => ipcRenderer.invoke("desk:calendar", window),
  cancelTask: (id) => ipcRenderer.invoke("tasks:cancel", id),
  connectors: () => ipcRenderer.invoke("connectors:list"),
  saveConnectorKey: (id, secret) => ipcRenderer.invoke("connectors:save-key", id, secret),
  disconnectConnector: (id) => ipcRenderer.invoke("connectors:disconnect", id),
  addConnectorAccount: (connectorId, label) => ipcRenderer.invoke("connectors:add", connectorId, label),
  connectConnector: (id) => ipcRenderer.invoke("connectors:oauth", id),
  testConnector: (id) => ipcRenderer.invoke("connectors:test", id),
  patchConnector: (id, patch) => ipcRenderer.invoke("connectors:patch", id, patch),
  connectClaudeDesktop: () => ipcRenderer.invoke("claude-desktop:connect"),
  onApproval: (listener) => {
    const wrapped = (_event: unknown, pending: { id: string; title: string; detail: string }) => listener(pending);
    ipcRenderer.on("approval:pending", wrapped);
    return () => ipcRenderer.removeListener("approval:pending", wrapped);
  },
  persona: (slug) => ipcRenderer.invoke("persona:get", slug),
  savePersona: (slug, content) => ipcRenderer.invoke("persona:save", slug, content),
  computer: (slug) => ipcRenderer.invoke("computer:get", slug),
  saveComputer: (slug, draft) => ipcRenderer.invoke("computer:save", slug, draft),
  computerStatus: (slug) => ipcRenderer.invoke("computer:status", slug),
  screenStatus: (slug) => ipcRenderer.invoke("screen:status", slug),
  openScreen: (slug) => ipcRenderer.invoke("screen:open", slug),
  closeScreen: (slug) => ipcRenderer.invoke("screen:close", slug),
  startComputer: (slug) => ipcRenderer.invoke("computer:start", slug),
  stopComputer: (slug) => ipcRenderer.invoke("computer:stop", slug),
  resetComputer: (slug, confirmation) => ipcRenderer.invoke("computer:reset", slug, confirmation),
  openComputerTerminal: (slug) => ipcRenderer.invoke("computer:terminal", slug),
  pickFolder: () => ipcRenderer.invoke("dialog:folder"),
  drivesList: () => ipcRenderer.invoke("drives:list"),
  drivesStatus: () => ipcRenderer.invoke("drives:status"),
  drivesOpen: (targetPath) => ipcRenderer.invoke("drives:open", targetPath),
  pickFile: () => ipcRenderer.invoke("dialog:file"),
  pickBackdrop: () => ipcRenderer.invoke("backdrop:pick"),
  saveBackdrop: (dataUrl) => ipcRenderer.invoke("backdrop:save", dataUrl),
  readBackdrop: () => ipcRenderer.invoke("backdrop:read"),
  clearBackdrop: () => ipcRenderer.invoke("backdrop:clear"),
  memories: (slug) => ipcRenderer.invoke("memories:list", slug),
  addMemory: (slug, kind, text) => ipcRenderer.invoke("memories:add", slug, kind, text),
  editMemory: (slug, id, text) => ipcRenderer.invoke("memories:edit", slug, id, text),
  removeMemory: (slug, id) => ipcRenderer.invoke("memories:remove", slug, id),
  skills: (slug) => ipcRenderer.invoke("skills:list", slug),
  readSkill: (slug, folder, relativePath) => ipcRenderer.invoke("skills:read", slug, folder, relativePath),
  saveSkill: (slug, folder, content) => ipcRenderer.invoke("skills:save", slug, folder, content),
  saveHelper: (slug, folder, relativePath, content) => ipcRenderer.invoke("skills:saveHelper", slug, folder, relativePath, content),
  restoreFile: (slug, relativePath, backupId) => ipcRenderer.invoke("skills:restore", slug, relativePath, backupId),
  backups: (slug, relativePath) => ipcRenderer.invoke("skills:backups", slug, relativePath),
  createSkill: (slug, folder, description) => ipcRenderer.invoke("skills:create", slug, folder, description),
  renameSkill: (slug, folder, nextFolder) => ipcRenderer.invoke("skills:rename", slug, folder, nextFolder),
  setSkillEnabled: (slug, skillName, enabled) => ipcRenderer.invoke("skills:enabled", slug, skillName, enabled),
  removeSkill: (slug, folder) => ipcRenderer.invoke("skills:remove", slug, folder),
  createHelper: (slug, folder, relativePath, content) => ipcRenderer.invoke("skills:helper:create", slug, folder, relativePath, content),
  removeHelper: (slug, folder, relativePath) => ipcRenderer.invoke("skills:helper:remove", slug, folder, relativePath),
  cron: (slug) => ipcRenderer.invoke("cron:list", slug),
  createCron: (slug, input) => ipcRenderer.invoke("cron:create", slug, input),
  setCronPaused: (slug, jobId, paused) => ipcRenderer.invoke("cron:pause", slug, jobId, paused),
  routines: (slug) => ipcRenderer.invoke("routines:list", slug),
  saveRoutine: (slug, input) => ipcRenderer.invoke("routines:save", slug, input),
  deleteRoutine: (slug, id) => ipcRenderer.invoke("routines:delete", slug, id),
  vaultStatus: () => ipcRenderer.invoke("vault:status"),
  saveVault: (name, secret) => ipcRenderer.invoke("vault:save", name, secret),
  removeVault: (id) => ipcRenderer.invoke("vault:remove", id),
  submitVault: (slug, messageId, secret) => ipcRenderer.invoke("vault:submit", slug, messageId, secret),
  channels: () => ipcRenderer.invoke("channels:list"),
  saveChannel: (id, token) => ipcRenderer.invoke("channels:save", id, token),
  clearChannel: (id) => ipcRenderer.invoke("channels:clear", id),
  messages: (slug) => ipcRenderer.invoke("messages:list", slug),
  markRead: (slug) => ipcRenderer.invoke("messages:read", slug),
  markAllRead: () => ipcRenderer.invoke("messages:read-all"),
  setDraft: (slug, draft) => ipcRenderer.invoke("messages:draft", slug, draft),
  sendOutgoing: (slug, messageId, fields) => ipcRenderer.invoke("messages:send-outgoing", slug, messageId, fields),
  discardOutgoing: (slug, messageId) => ipcRenderer.invoke("messages:discard-outgoing", slug, messageId),
  pickQuestion: (slug, messageId, option) => ipcRenderer.invoke("messages:pick-question", slug, messageId, option),
  setReaction: (slug, messageId, emoji) => ipcRenderer.invoke("messages:react", slug, messageId, emoji),
  startChat: (payload) => ipcRenderer.invoke("chat:start", payload),
  onChat: (listener) => {
    const wrapped = (_event: unknown, payload: { requestId: string; event: ChatEvent }) => listener(payload);
    ipcRenderer.on("chat:event", wrapped);
    return () => ipcRenderer.removeListener("chat:event", wrapped);
  },
  stopChat: (slug) => ipcRenderer.invoke("chat:stop", slug),
  clearChat: (slug) => ipcRenderer.invoke("chat:clear", slug),
  answerApproval: (id, choice) => ipcRenderer.invoke("chat:approval", id, choice),
  answerClarify: (id, answers) => ipcRenderer.invoke("chat:clarify", id, answers),
  gateway: () => ipcRenderer.invoke("gateway:status"),
  usage: () => ipcRenderer.invoke("usage:get"),
  usageMeter: (slug, refresh) => ipcRenderer.invoke("usage:meter", slug, refresh === true),
  phoneTools: (slug) => ipcRenderer.invoke("phone:tools", slug),
  phoneTexts: {
    list: () => ipcRenderer.invoke("phone-texts:list"),
    searchContacts: (query) => ipcRenderer.invoke("phone-texts:contacts", query),
    conversation: (number) => ipcRenderer.invoke("phone-texts:conversation", number),
    edit: (id, body) => ipcRenderer.invoke("phone-texts:edit", id, body),
    confirm: (id, body) => ipcRenderer.invoke("phone-texts:confirm", id, body),
    cancel: (id) => ipcRenderer.invoke("phone-texts:cancel", id),
    botSees: (number) => ipcRenderer.invoke("phone-texts:bot-sees", number),
  },
  onUsageMeter: (listener) => {
    const wrapped = (_event: unknown, snapshot: MeterSnapshot) => listener(snapshot);
    ipcRenderer.on("usage:meter-changed", wrapped);
    return () => ipcRenderer.removeListener("usage:meter-changed", wrapped);
  },
  fallbackStatus: () => ipcRenderer.invoke("fallback:status"),
  syncFallback: () => ipcRenderer.invoke("fallback:sync"),
  sharedMemories: () => ipcRenderer.invoke("memory:shared"),
  addSharedMemory: (text) => ipcRenderer.invoke("memory:shared-add", text),
  editSharedMemory: (id, text) => ipcRenderer.invoke("memory:shared-edit", id, text),
  removeSharedMemory: (id) => ipcRenderer.invoke("memory:shared-remove", id),
  library: (slug) => ipcRenderer.invoke("library:list", slug),
  page: (id) => ipcRenderer.invoke("pages:get", id),
  checkPageItem: (id, itemId, done) => ipcRenderer.invoke("pages:check", id, itemId, done),
  clearPage: (id) => ipcRenderer.invoke("pages:clear", id),
  groups: () => ipcRenderer.invoke("groups:list"),
  addGroup: (name, members) => ipcRenderer.invoke("groups:add", name, members),
  deleteGroup: (id) => ipcRenderer.invoke("groups:delete", id),
  shareChat: (text) => ipcRenderer.invoke("chat:share", text),
  exportTemplate: (slug) => ipcRenderer.invoke("templates:export", slug),
  importTemplate: () => ipcRenderer.invoke("templates:import"),
  pickFiles: () => ipcRenderer.invoke("dialog:files"),
  acceptLocalFiles: (paths) => ipcRenderer.invoke("files:accept", paths),
  savePastedFile: (file) => ipcRenderer.invoke("files:save-paste", file),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },
  openFile: (slug, target) => ipcRenderer.invoke("files:open", slug, target),
  openSettings: (tab?: string) => ipcRenderer.invoke("window:settings", tab),
  openExternal: (url) => ipcRenderer.invoke("shell:open", url),
  updateState: () => ipcRenderer.invoke("updates:state"),
  onUpdate: (listener) => {
    const wrapped = (_event: unknown, view: UpdateView) => listener(view);
    ipcRenderer.on("updates:changed", wrapped);
    return () => ipcRenderer.removeListener("updates:changed", wrapped);
  },
  checkUpdates: () => ipcRenderer.invoke("updates:check"),
  installUpdate: () => ipcRenderer.invoke("updates:install"),
  saveUpdateToken: (secret) => ipcRenderer.invoke("updates:token", secret),
  saveAvatar: (owner, picture) => ipcRenderer.invoke("avatars:save", owner, picture),
  readAvatar: (relative) => ipcRenderer.invoke("avatars:read", relative),
  minimize: () => ipcRenderer.invoke("window:minimize"),
  maximize: () => ipcRenderer.invoke("window:maximize"),
  closeWindow: () => ipcRenderer.invoke("window:close"),
  imaginationStatus: () => ipcRenderer.invoke("imagination:status"),
  imaginationStart: () => ipcRenderer.invoke("imagination:start"),
  imaginationStop: (force?: boolean) => ipcRenderer.invoke("imagination:stop", force === true),
  imaginationPreview: (file: string) => ipcRenderer.invoke("imagination:preview", file),
  wslMemory: () => ipcRenderer.invoke("imagination:wsl"),
  fixWslMemory: () => ipcRenderer.invoke("imagination:wsl-fix"),
  openDesktopApp: (id) => ipcRenderer.invoke("desktop:open", id),
  t3Status: () => ipcRenderer.invoke("t3:status"),
  t3Connect: () => ipcRenderer.invoke("t3:connect"),
  t3Disconnect: () => ipcRenderer.invoke("t3:disconnect"),
  t3Open: () => ipcRenderer.invoke("t3:open"),
  subscriptionStatus: () => ipcRenderer.invoke("subscription:status"),
  subscriptionLogin: (provider) => ipcRenderer.invoke("subscription:login", provider),
  onSubscriptionLoginStatus: (listener) => {
    const wrapped = (_event: unknown, message: string) => listener(message);
    ipcRenderer.on("subscription:login-status", wrapped);
    return () => ipcRenderer.removeListener("subscription:login-status", wrapped);
  },
  showTool: (id, bounds) => ipcRenderer.invoke("tools:show", id, bounds),
  hideTool: () => ipcRenderer.invoke("tools:hide"),
  commandTool: (id, command) => ipcRenderer.invoke("tools:command", id, command),
  saveTool: (input) => ipcRenderer.invoke("tools:save", input),
  removeTool: (id) => ipcRenderer.invoke("tools:remove", id),
  restoreTool: (id) => ipcRenderer.invoke("tools:restore", id),
  moveTool: (id, direction) => ipcRenderer.invoke("tools:move", id, direction),
  reorderTools: (ids) => ipcRenderer.invoke("tools:reorder", ids),
  resetToolSession: (id) => ipcRenderer.invoke("tools:reset", id),
  restoreDefaultTools: () => ipcRenderer.invoke("tools:restoreDefaults"),
  fetchToolIcon: (url) => ipcRenderer.invoke("tools:favicon", url),
  pickToolIcon: () => ipcRenderer.invoke("tools:pickIcon"),
  previewFile: (filePath) => ipcRenderer.invoke("files:preview", filePath),
  voicePrivacy: () => ipcRenderer.invoke("voice:privacy"),
  transcribe: (wav) => ipcRenderer.invoke("voice:transcribe", wav),
  onVoiceProgress: (listener) => {
    const wrapped = (_event: unknown, progress: { label: string; ratio: number }) => listener(progress);
    ipcRenderer.on("voice:progress", wrapped);
    return () => ipcRenderer.removeListener("voice:progress", wrapped);
  },
  speak: (text) => ipcRenderer.invoke("voice:speak", text),
  mobileStatus: () => ipcRenderer.invoke("mobile:status"),
  setMobileEnabled: (enabled) => ipcRenderer.invoke("mobile:set", enabled),
  refreshMobilePairing: () => ipcRenderer.invoke("mobile:refresh"),
  revokeMobileDevice: (id) => ipcRenderer.invoke("mobile:revoke", id),
  backupSyncStatus: () => ipcRenderer.invoke("backupsync:status"),
  backupSyncPair: (url, code) => ipcRenderer.invoke("backupsync:pair", url, code),
  backupSyncNow: () => ipcRenderer.invoke("backupsync:now"),
  backupSyncEnable: (enabled) => ipcRenderer.invoke("backupsync:enable", enabled),
  elevation: {
    authStatus: () => ipcRenderer.invoke("elevation:auth-status"),
    onAuthChanged: (listener: (status: import("../shared/elevation").ElevationAuthStatus) => void) => {
      const wrapped = (_event: unknown, status: import("../shared/elevation").ElevationAuthStatus) => listener(status);
      ipcRenderer.on("elevation:auth-changed", wrapped);
      return () => ipcRenderer.removeListener("elevation:auth-changed", wrapped);
    },
    signIn: (email, password) => ipcRenderer.invoke("elevation:sign-in", email, password),
    signInMfa: (code, factorId) => ipcRenderer.invoke("elevation:sign-in-mfa", code, factorId),
    signOut: () => ipcRenderer.invoke("elevation:sign-out"),
    commandCenter: () => ipcRenderer.invoke("elevation:command-center"),
    engagements: (search, view) => ipcRenderer.invoke("elevation:engagements", search, view),
    engagement: (id) => ipcRenderer.invoke("elevation:engagement", id),
    createEngagement: (name) => ipcRenderer.invoke("elevation:engagement-create", name),
    archiveEngagement: (id) => ipcRenderer.invoke("elevation:engagement-archive", id),
    restoreEngagement: (id) => ipcRenderer.invoke("elevation:engagement-restore", id),
    deleteEngagement: (id, confirmName) => ipcRenderer.invoke("elevation:engagement-delete", id, confirmName),
    setEngagementStage: (id, stage) => ipcRenderer.invoke("elevation:engagement-stage", id, stage),
    clients: () => ipcRenderer.invoke("elevation:clients"),
    clientDashboard: (clientId) => ipcRenderer.invoke("elevation:client-dashboard", clientId),
    pipeline: () => ipcRenderer.invoke("elevation:pipeline"),
    inbox: () => ipcRenderer.invoke("elevation:inbox"),
    approvals: () => ipcRenderer.invoke("elevation:approvals"),
    uploads: () => ipcRenderer.invoke("elevation:uploads"),
    openFolder: (folder) => ipcRenderer.invoke("elevation:open-folder", folder),
    openPortal: () => ipcRenderer.invoke("elevation:open-portal"),
    pickLocalFiles: (defaultPath?: string) => ipcRenderer.invoke("elevation:pick-local-files", defaultPath),
    importLocalFilesToDataRoom: (engagementId?: string) => ipcRenderer.invoke("elevation:import-local-files", engagementId),
    gdriveStatus: () => ipcRenderer.invoke("elevation:gdrive-status"),
    listGdriveFiles: (query?: string) => ipcRenderer.invoke("elevation:gdrive-list", query),
    dataRoom: () => ipcRenderer.invoke("elevation:data-room"),
    documents: (engagementId) => ipcRenderer.invoke("elevation:documents", engagementId),
    documentReviews: (engagementId) => ipcRenderer.invoke("elevation:document-reviews", engagementId),
    saveDocumentReview: (engagementId, review) => ipcRenderer.invoke("elevation:document-review-save", engagementId, review),
    uploadDocumentsFromLocal: (engagementId, folder) => ipcRenderer.invoke("elevation:documents-upload-local", engagementId, folder),
    saveDocumentToLocal: (engagementId, documentId) => ipcRenderer.invoke("elevation:documents-save-local", engagementId, documentId),
    importDocumentFromGdrive: (engagementId, folder, fileId) => ipcRenderer.invoke("elevation:documents-import-gdrive", engagementId, folder, fileId),
    contacts: (engagementId) => ipcRenderer.invoke("elevation:contacts", engagementId),
    saveContact: (engagementId, contact) => ipcRenderer.invoke("elevation:contact-save", engagementId, contact),
    deleteContact: (participantId) => ipcRenderer.invoke("elevation:contact-delete", participantId),
    updateClosing: (engagementId, patch) => ipcRenderer.invoke("elevation:closing-update", engagementId, patch),
    checklist: (engagementId) => ipcRenderer.invoke("elevation:checklist", engagementId),
    saveChecklistItem: (engagementId, itemId, status, notes) => ipcRenderer.invoke("elevation:checklist-save", engagementId, itemId, status, notes),
    addChecklistItem: (engagementId, title, group) => ipcRenderer.invoke("elevation:checklist-add", engagementId, title, group),
    library: (search, category) => ipcRenderer.invoke("elevation:library", search, category),
    uploadLibraryFromLocal: (category, title) => ipcRenderer.invoke("elevation:library-upload-local", category, title),
    saveLibraryToLocal: (itemId) => ipcRenderer.invoke("elevation:library-save-local", itemId),
    templates: (search, category) => ipcRenderer.invoke("elevation:templates", search, category),
    uploadTemplatesFromLocal: (input) => ipcRenderer.invoke("elevation:templates-upload-local", input),
    openTemplate: (itemId) => ipcRenderer.invoke("elevation:templates-open", itemId),
    downloadTemplate: (itemId) => ipcRenderer.invoke("elevation:templates-download", itemId),
    addTemplateToDeal: (itemId, dealId) => ipcRenderer.invoke("elevation:templates-add-to-deal", itemId, dealId),
    requestTemplateFromClient: (itemId, dealId, note) => ipcRenderer.invoke("elevation:templates-request-client", itemId, dealId, note),
    dealPackage: (engagementId) => ipcRenderer.invoke("elevation:deal-package", engagementId),
    saveListingDraft: (engagementId, draft) => ipcRenderer.invoke("elevation:listing-save", engagementId, draft),
    generateBuyerFaq: (engagementId) => ipcRenderer.invoke("elevation:faq-generate", engagementId),
    saveBuyerFaq: (engagementId, answers) => ipcRenderer.invoke("elevation:faq-save", engagementId, answers),
    exportBuyerFaq: (engagementId) => ipcRenderer.invoke("elevation:faq-export", engagementId),
    applyHaloAction: (action) => ipcRenderer.invoke("elevation:halo-apply-action", action),
    auditLog: (engagementId) => ipcRenderer.invoke("elevation:audit-log", engagementId),
    auditAdminState: () => ipcRenderer.invoke("elevation:audit-admin"),
    clearAuditLog: (confirm) => ipcRenderer.invoke("elevation:audit-clear", confirm),
    setAuditLock: (locked) => ipcRenderer.invoke("elevation:audit-lock", locked),
    approvalGates: () => ipcRenderer.invoke("elevation:approval-gates"),
    decideApprovalGate: (workflowId, gateId, decision, note) => ipcRenderer.invoke("elevation:approval-decide", workflowId, gateId, decision, note),
    portalState: (engagementId) => ipcRenderer.invoke("elevation:portal-state", engagementId),
    setPortalAccess: (accessId, revoked) => ipcRenderer.invoke("elevation:portal-access", accessId, revoked),
    clientLink: (input) => ipcRenderer.invoke("elevation:client-link", input),
    openClientLink: (url) => ipcRenderer.invoke("elevation:client-link-open", url),
    copyClientLink: (url) => ipcRenderer.invoke("elevation:client-link-copy", url),
    copyClientLinkDraft: (draft) => ipcRenderer.invoke("elevation:client-link-copy-draft", draft),
    sendPortalEmail: (input) => ipcRenderer.invoke("elevation:portal-email-send", input),
    webOsLibrary: (search, category) => ipcRenderer.invoke("elevation:web-os-library", search, category),
    downloadWebOsLibraryFile: (input) => ipcRenderer.invoke("elevation:web-os-library-file", input),
    openWebOs: (path) => ipcRenderer.invoke("elevation:web-os-open", path),
    searchSop: (query) => ipcRenderer.invoke("elevation:sop-search", query),
    searchIndustry: (query) => ipcRenderer.invoke("elevation:industry-search", query),
    listNdaEnvelopes: (dealId) => ipcRenderer.invoke("elevation:nda-envelopes", dealId),
    sellerIntake: (engagementId) => ipcRenderer.invoke("elevation:seller-intake", engagementId),
    sendNdaEnvelope: (input) => ipcRenderer.invoke("elevation:nda-envelope-send", input),
    downloadEnvelopePdf: (dealId, envelopeId) => ipcRenderer.invoke("elevation:nda-envelope-pdf", dealId, envelopeId),
    downloadBlankNda: (dealId) => ipcRenderer.invoke("elevation:nda-blank", dealId),
    downloadSignedNda: (dealId, accessId) => ipcRenderer.invoke("elevation:nda-signed", dealId, accessId),
    copyNdaSigningLink: (url) => ipcRenderer.invoke("elevation:nda-copy-link", url),
    listQuestions: (dealId) => ipcRenderer.invoke("elevation:questions", dealId),
    replyQuestion: (dealId, reply) => ipcRenderer.invoke("elevation:questions-reply", dealId, reply),
    workbookLoad: (engagementId) => ipcRenderer.invoke("elevation:workbook-load", engagementId),
    workbookSaveCell: (engagementId, statement, lineKey, periodId, value) =>
      ipcRenderer.invoke("elevation:workbook-save-cell", engagementId, statement, lineKey, periodId, value),
    workbookSaveAssumptions: (engagementId, assumptions) =>
      ipcRenderer.invoke("elevation:workbook-save-assumptions", engagementId, assumptions),
    workbookImportFromLocal: (engagementId) => ipcRenderer.invoke("elevation:workbook-import-local", engagementId),
    workbookImportLocalFiles: (engagementId) => ipcRenderer.invoke("elevation:workbook-import-local-files", engagementId),
    fileImportedDocument: (engagementId, preview, folder) => ipcRenderer.invoke("elevation:workbook-file-imported", engagementId, preview, folder),
    workbookImportFromGdrive: (engagementId, fileId) => ipcRenderer.invoke("elevation:workbook-import-gdrive", engagementId, fileId),
    workbookImportGdriveFolderFiles: (engagementId) => ipcRenderer.invoke("elevation:workbook-import-gdrive-folder-files", engagementId),
    workbookApplyImport: (engagementId, preview) => ipcRenderer.invoke("elevation:workbook-apply-import", engagementId, preview),
    workbookApplyHaloSpread: (engagementId, payload, brain, sourceName) => ipcRenderer.invoke("elevation:workbook-apply-halo-spread", engagementId, payload, brain, sourceName),
    workbookUndoImport: (engagementId) => ipcRenderer.invoke("elevation:workbook-undo-import", engagementId),
    workbookChooseImportCompany: (engagementId, companyId) => ipcRenderer.invoke("elevation:workbook-choose-company", engagementId, companyId),
    workbookSetLock: (engagementId, locked) => ipcRenderer.invoke("elevation:workbook-set-lock", engagementId, locked),
    workbookUpdateLine: (engagementId, lineId, patch) => ipcRenderer.invoke("elevation:workbook-update-line", engagementId, lineId, patch),
    workbookSetCompanyIncluded: (engagementId, companyId, included) => ipcRenderer.invoke("elevation:workbook-set-included", engagementId, companyId, included),
    workbookAssignFile: (engagementId, fileId, companyId) => ipcRenderer.invoke("elevation:workbook-assign-file", engagementId, fileId, companyId),
    workbookCreateCompany: (engagementId, name, code, kind) => ipcRenderer.invoke("elevation:workbook-create-company", engagementId, name, code, kind),
    workbookKeepDeskFigures: (engagementId) => ipcRenderer.invoke("elevation:workbook-keep-desk", engagementId),
    workbookUseWebFigures: (engagementId) => ipcRenderer.invoke("elevation:workbook-use-web", engagementId),
    workbookExport: (engagementId, options) => ipcRenderer.invoke("elevation:workbook-export", engagementId, options),
    workbookCoverExport: (engagementId, kind) => ipcRenderer.invoke("elevation:workbook-cover-export", engagementId, kind),
    workbookSourceDocument: (engagementId, documentId) => ipcRenderer.invoke("elevation:workbook-source-document", engagementId, documentId),
    cimLoad: (engagementId) => ipcRenderer.invoke("elevation:cim-load", engagementId),
    cimSaveSection: (engagementId, section) => ipcRenderer.invoke("elevation:cim-save-section", engagementId, section),
    cimReorder: (engagementId, orderedIds) => ipcRenderer.invoke("elevation:cim-reorder", engagementId, orderedIds),
    cimInsertFinancialSummary: (engagementId, sectionId) => ipcRenderer.invoke("elevation:cim-insert-financial", engagementId, sectionId),
    cimExport: (engagementId, options) => ipcRenderer.invoke("elevation:cim-export", engagementId, options),
    openLocalFile: (filePath) => ipcRenderer.invoke("elevation:open-local-file", filePath),
    haloSkills: () => ipcRenderer.invoke("elevation:halo-skills"),
    haloSaveSkills: (rows) => ipcRenderer.invoke("elevation:halo-skills-save", rows),
    haloRun: (engagementId, request) => ipcRenderer.invoke("elevation:halo-run", engagementId, request),
    onHaloStream: (listener) => {
      const wrapped = (_event: unknown, payload: import("../shared/elevation").ElevationHaloStreamPayload) => listener(payload);
      ipcRenderer.on("elevation:halo-stream", wrapped);
      return () => ipcRenderer.removeListener("elevation:halo-stream", wrapped);
    },
    dealBuild: (request) => ipcRenderer.invoke("elevation:deal-build", request),
    onDealBuildStream: (listener) => {
      const wrapped = (_event: unknown, payload: import("../shared/deal-builder").ElevationDealBuildStreamPayload) => listener(payload);
      ipcRenderer.on("elevation:deal-build-stream", wrapped);
      return () => ipcRenderer.removeListener("elevation:deal-build-stream", wrapped);
    },
  },
};

contextBridge.exposeInMainWorld("hermesDesk", api);
