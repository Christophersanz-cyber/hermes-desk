import { useCallback, useEffect, useRef, useState, type DragEvent, type ClipboardEvent } from "react";
import { MarkdownView } from "./MarkdownView";
import type { ElevationWorkspaceSnapshot } from "../../elevation/halo-workspace-context";
import { actionNeedsConfirm, parseHaloWorkspaceReply, type ElevationHaloWorkspaceAction } from "../../shared/halo-workspace";
import type { ElevationHaloSkillView, ElevationHaloStep, ElevationHaloStreamPayload } from "../../shared/elevation";
import { CloseIcon, PaperclipIcon } from "../icons";
import { Halo } from "./Halo";
import { HaloThinkingPanel } from "./HaloThinkingPanel";
import { botColor } from "../../shared/bot-color";
import {
  fileToBase64,
  filesFromDataTransfer,
  haloAttachError,
  haloFileDecision,
  mergeHaloAttachments,
  type HaloAttachment,
} from "../halo-attachments";

type ChatLine = {
  role: "user" | "assistant";
  text: string;
  actions?: ElevationHaloWorkspaceAction[];
  attachments?: HaloAttachment[];
  steps?: ElevationHaloStep[];
  thinking?: string;
  startedAt?: string;
  finishedAt?: string;
};

export function ElevationAskHaloDrawer({
  snapshot,
  engagementId,
  onNavigate,
  onNotice,
}: {
  snapshot: () => ElevationWorkspaceSnapshot;
  engagementId: string | null;
  onNavigate: (action: Extract<ElevationHaloWorkspaceAction, { type: "navigate" }>) => void;
  onNotice: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [skills, setSkills] = useState<ElevationHaloSkillView[]>([]);
  const [skillId, setSkillId] = useState<string | null>(null);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [pendingAction, setPendingAction] = useState<ElevationHaloWorkspaceAction | null>(null);
  const [attachments, setAttachments] = useState<HaloAttachment[]>([]);
  const [attachError, setAttachError] = useState("");
  const [dropping, setDropping] = useState(false);
  const [liveSteps, setLiveSteps] = useState<ElevationHaloStep[]>([]);
  const [liveThinking, setLiveThinking] = useState("");
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const dragDepth = useRef(0);
  const api = window.hermesDesk.elevation;
  const desk = window.hermesDesk;

  useEffect(() => {
    void api?.haloSkills().then((result) => {
      if (result.ok) setSkills(result.data.skills.filter((row) => row.enabled));
    });
  }, [api]);

  const addAttachments = useCallback((incoming: HaloAttachment[], error = "") => {
    setAttachments((current) => {
      const merged = mergeHaloAttachments(current, incoming);
      setAttachError(error || merged.error);
      return merged.files;
    });
  }, []);

  const acceptPaths = useCallback(async (paths: string[]) => {
    if (!paths.length) return;
    if (typeof desk.acceptLocalFiles === "function") {
      const accepted = await desk.acceptLocalFiles(paths);
      addAttachments(accepted.files ?? [], accepted.error ?? "");
      return;
    }
    const files: HaloAttachment[] = [];
    for (const filePath of paths) {
      const name = filePath.replace(/\\/g, "/").split("/").pop() || "file";
      files.push({ name, path: filePath });
    }
    addAttachments(files);
  }, [addAttachments, desk]);

  const acceptBrowserFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const paths: string[] = [];
    const unsaved: File[] = [];
    for (const file of files) {
      const decision = haloFileDecision(file.name, file.size);
      if (decision !== "ok") {
        setAttachError(haloAttachError(file.name, decision));
        continue;
      }
      const local = desk.pathForFile?.(file) || (file as File & { path?: string }).path || "";
      if (local) paths.push(local);
      else unsaved.push(file);
    }
    if (paths.length) await acceptPaths(paths);
    for (const file of unsaved) {
      if (typeof desk.savePastedFile !== "function") {
        setAttachError("That file could not be attached.");
        continue;
      }
      const saved = await desk.savePastedFile({ name: file.name || "pasted-image.png", base64: await fileToBase64(file) });
      if (saved.error) setAttachError(saved.error);
      if (saved.file) addAttachments([saved.file]);
    }
  }, [acceptPaths, addAttachments, desk]);

  const run = useCallback(async (text: string) => {
    const outgoing = attachments;
    if (!api || running) return;
    if (!text.trim() && outgoing.length === 0) return;
    const targetId = engagementId ?? snapshot().activeEngagement?.id ?? snapshot().engagementsSummary[0]?.id;
    if (!targetId) {
      onNotice("Open or create an engagement so Halo can act on the workspace.");
      return;
    }
    const started = new Date().toISOString();
    setRunning(true);
    setLiveSteps([]);
    setLiveThinking("");
    setStartedAt(started);
    setLines((rows) => [...rows, { role: "user", text: text.trim() || "(attachment)", attachments: outgoing }]);
    setDraft("");
    setAttachments([]);
    setAttachError("");
    const workspaceJson = JSON.stringify(snapshot(), null, 2);
    const customPrompt = [
      text.trim() || "Read the attached files.",
      "",
      "Workspace snapshot:",
      workspaceJson,
    ].join("\n");
    const requestId = `${Date.now().toString(36)}-halo`;
    let latestSteps: ElevationHaloStep[] = [];
    let latestThinking = "";
    let latestStart = started;
    let latestFinish = "";
    const stopStream = api.onHaloStream?.((payload: ElevationHaloStreamPayload) => {
      if (payload.requestId !== requestId) return;
      if (payload.startedAt) {
        latestStart = payload.startedAt;
        setStartedAt(payload.startedAt);
      }
      if (payload.finishedAt) latestFinish = payload.finishedAt;
      if (payload.steps) {
        latestSteps = payload.steps;
        setLiveSteps(payload.steps);
      }
      if (typeof payload.thinking === "string") {
        latestThinking = payload.thinking;
        setLiveThinking(payload.thinking);
      }
      if (payload.text) {
        setLines((rows) => {
          const withoutTail = rows.filter((row, index) => index < rows.length - 1 || row.role !== "assistant");
          return [...withoutTail, {
            role: "assistant",
            text: payload.text,
            steps: latestSteps,
            thinking: latestThinking,
            startedAt: latestStart,
            finishedAt: latestFinish || undefined,
          }];
        });
      }
    });
    try {
      const result = await api.haloRun(targetId, {
        requestId,
        skillId: skillId as never,
        customPrompt,
        attachments: outgoing,
      });
      stopStream?.();
      const finishedAt = latestFinish || new Date().toISOString();
      setRunning(false);
      if (!result.ok) {
        onNotice(result.message);
        setLines((rows) => [...rows, {
          role: "assistant",
          text: result.message,
          steps: latestSteps,
          thinking: latestThinking,
          startedAt: latestStart,
          finishedAt,
        }]);
        return;
      }
      const parsed = parseHaloWorkspaceReply(result.text);
      setLines((rows) => [...rows.filter((row) => row.role === "user" || row.text !== parsed.text), {
        role: "assistant",
        text: parsed.text || result.text,
        actions: parsed.actions,
        steps: latestSteps,
        thinking: latestThinking,
        startedAt: latestStart,
        finishedAt,
      }]);
    } catch (error) {
      stopStream?.();
      setRunning(false);
      onNotice(error instanceof Error ? error.message : "Halo could not run.");
    }
  }, [api, attachments, engagementId, onNotice, running, skillId, snapshot]);

  async function executeAction(action: ElevationHaloWorkspaceAction) {
    if (!api) return;
    if (action.type === "navigate") {
      onNavigate(action);
      onNotice(`Opened ${action.tab}.`);
      return;
    }
    try {
      switch (action.type) {
        case "create_checklist_item":
          await api.addChecklistItem(action.engagementId, action.title, action.group ?? "Halo");
          onNotice("Checklist item created.");
          break;
        case "update_checklist_status":
          await api.saveChecklistItem(action.engagementId, action.itemId, action.status as never, action.notes ?? "");
          onNotice("Checklist item updated.");
          break;
        case "draft_checklist_email":
          onNotice("Draft-only checklist email skill queued in Halo (never auto-sent).");
          break;
        case "update_cim_section": {
          const sections = await api.cimLoad(action.engagementId);
          if (!sections.ok) throw new Error(sections.message);
          const hit = sections.data.find((row) => row.id === action.sectionId);
          if (!hit) throw new Error("CIM section not found.");
          const markdown = action.mode === "replace" ? action.markdown : `${hit.bodyMarkdown}\n\n${action.markdown}`;
          await api.cimSaveSection(action.engagementId, { ...hit, bodyMarkdown: markdown });
          onNotice("CIM section updated.");
          break;
        }
        case "update_engagement_stage":
          await api.setEngagementStage(action.engagementId, action.stage);
          onNotice("Deal stage updated.");
          break;
        case "add_deal_note":
        case "add_workbook_adjustment":
        case "update_workbook_note": {
          const saved = await api.applyHaloAction(action);
          if (!saved.ok) throw new Error(saved.message);
          if (!saved.data.saved) throw new Error(saved.data.message || "Halo action was not saved.");
          onNotice(saved.data.message);
          break;
        }
        default:
          break;
      }
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Action failed.");
    }
    setPendingAction(null);
  }

  function onDragEnter(event: DragEvent) {
    event.preventDefault();
    dragDepth.current += 1;
    setDropping(true);
  }
  function onDragOver(event: DragEvent) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
  function onDragLeave(event: DragEvent) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropping(false);
  }
  function onDrop(event: DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDropping(false);
    void acceptBrowserFiles(filesFromDataTransfer(event.dataTransfer?.files));
  }
  function onPaste(event: ClipboardEvent) {
    const files = filesFromDataTransfer(event.clipboardData?.files);
    if (!files.length) return;
    event.preventDefault();
    void acceptBrowserFiles(files);
  }

  const haloColor = botColor("my-bot");

  if (!open) {
    return (
      <button type="button" className="elevation-ask-halo-fab" onClick={() => setOpen(true)} aria-label="Ask Halo">
        <Halo size={44} color={haloColor} state={running ? "thinking" : "idle"} className="elevation-ask-halo-fab-halo" />
        <span>Ask Halo</span>
      </button>
    );
  }

  return (
    <div
      className={`elevation-ask-halo-drawer${minimized ? " minimized" : ""}${dropping ? " dropping" : ""}`}
      role="dialog"
      aria-label="Ask Halo"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="elevation-ask-halo-head">
        <Halo size={36} color={haloColor} state={running ? "thinking" : "idle"} className="elevation-ask-halo-head-halo" />
        <strong>Ask Halo</strong>
        <span className="meta">Workspace-aware · local AI</span>
        <div className="row-actions">
          <button type="button" className="text-btn" onClick={() => setMinimized((v) => !v)}>{minimized ? "Expand" : "Minimize"}</button>
          <button type="button" className="icon-btn" aria-label="Close Ask Halo" onClick={() => setOpen(false)}><CloseIcon /></button>
        </div>
      </header>
      {!minimized && (
        <>
          <div className="elevation-ask-halo-context meta" aria-label="Workspace context">
            View: {snapshot().view.tab}
            {snapshot().activeEngagement?.name ? ` · ${snapshot().activeEngagement?.name}` : ""}
          </div>
          <div className="elevation-ask-halo-chips" role="group" aria-label="Halo skills">
            {skills.slice(0, 6).map((skill) => (
              <button key={skill.id} type="button" className={skillId === skill.id ? "on" : ""} onClick={() => setSkillId(skill.id === skillId ? null : skill.id)}>{skill.name}</button>
            ))}
          </div>
          <div className="elevation-ask-halo-quick" role="group" aria-label="Quick prompts">
            {["Summarize this deal", "What checklist items are open?", "Draft client follow-up (email draft only)"].map((chip) => (
              <button key={chip} type="button" className="text-btn" disabled={running} onClick={() => void run(chip)}>{chip}</button>
            ))}
          </div>
          <div className="elevation-ask-halo-chat">
            {dropping && <div className="elevation-ask-halo-drop" role="status">Drop files to attach them to Halo</div>}
            {lines.map((line, index) => (
              <div key={`${index}-${line.role}`} className={`halo-line ${line.role}`}>
                {line.role === "assistant" && (line.steps?.length || line.thinking || line.startedAt) ? (
                  <HaloThinkingPanel
                    running={false}
                    startedAt={line.startedAt ?? null}
                    finishedAt={line.finishedAt}
                    steps={line.steps ?? []}
                    thinking={line.thinking ?? ""}
                  />
                ) : null}
                {line.role === "assistant" ? <MarkdownView text={line.text} /> : <p>{line.text}</p>}
                {line.attachments?.length ? (
                  <ul className="halo-attach-sent" aria-label="Attached files">
                    {line.attachments.map((file) => <li key={file.path}>{file.name}</li>)}
                  </ul>
                ) : null}
                {line.actions?.length ? (
                  <div className="halo-action-cards">
                    {line.actions.map((action, i) => (
                      <button
                        key={`${action.type}-${i}`}
                        type="button"
                        className="halo-action-card"
                        onClick={() => {
                          if (actionNeedsConfirm(action)) setPendingAction(action);
                          else void executeAction(action);
                        }}
                      >
                        <strong>{action.type.replace(/_/g, " ")}</strong>
                        <span className="meta">{JSON.stringify(action).slice(0, 120)}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {running && (
              <HaloThinkingPanel
                running
                startedAt={startedAt}
                steps={liveSteps}
                thinking={liveThinking}
                defaultOpen
              />
            )}
          </div>
          {attachments.length > 0 && (
            <div className="elevation-ask-halo-attached" aria-label="Files to send">
              {attachments.map((file) => (
                <span key={file.path} className="halo-file-chip">
                  {file.name}
                  <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setAttachments((rows) => rows.filter((row) => row.path !== file.path))}>×</button>
                </span>
              ))}
            </div>
          )}
          {attachError ? <p className="elevation-ask-halo-attach-error" role="alert">{attachError}</p> : null}
          <form className="elevation-ask-halo-compose" onSubmit={(event) => {
            event.preventDefault();
            void run(draft);
          }}>
            <button
              type="button"
              className="icon-btn"
              aria-label="Attach a file"
              disabled={running}
              onClick={() => void desk.pickFiles().then(async (picked) => {
                if (picked.error) setAttachError(picked.error);
                const paths = (picked.files ?? []).map((file) => file.path);
                if (paths.length) await acceptPaths(paths);
              }).catch((error: unknown) => setAttachError(error instanceof Error ? error.message : "That file could not be attached."))}
            >
              <PaperclipIcon />
            </button>
            <input aria-label="Message Halo" value={draft} onChange={(event) => setDraft(event.target.value)} onPaste={onPaste} onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void run(draft);
              }
            }} placeholder="Ask about this workspace…" disabled={running} />
            <button type="submit" className="text-btn primary" disabled={running || (!draft.trim() && attachments.length === 0)}>Send</button>
          </form>
        </>
      )}
      {pendingAction && (
        <div className="elevation-ask-halo-confirm">
          <p>Run <strong>{pendingAction.type}</strong>?</p>
          <div className="row-actions">
            <button type="button" className="text-btn primary" onClick={() => void executeAction(pendingAction)}>Confirm</button>
            <button type="button" className="text-btn" onClick={() => setPendingAction(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
