import { useCallback, useEffect, useState } from "react";
import { MarkdownView } from "./MarkdownView";
import type { ElevationWorkspaceSnapshot } from "../../elevation/halo-workspace-context";
import { actionNeedsConfirm, parseHaloWorkspaceReply, type ElevationHaloWorkspaceAction } from "../../shared/halo-workspace";
import type { ElevationHaloSkillView } from "../../shared/elevation";
import { CloseIcon } from "../icons";
import { Halo } from "./Halo";
import { botColor } from "../../shared/bot-color";

type ChatLine = { role: "user" | "assistant"; text: string; actions?: ElevationHaloWorkspaceAction[] };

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
  const api = window.hermesDesk.elevation;

  useEffect(() => {
    void api?.haloSkills().then((result) => {
      if (result.ok) setSkills(result.data.skills.filter((row) => row.enabled));
    });
  }, [api]);

  const run = useCallback(async (text: string) => {
    if (!api || !text.trim() || running) return;
    const targetId = engagementId ?? snapshot().activeEngagement?.id ?? snapshot().engagementsSummary[0]?.id;
    if (!targetId) {
      onNotice("Open or create an engagement so Halo can act on the workspace.");
      return;
    }
    setRunning(true);
    setLines((rows) => [...rows, { role: "user", text: text.trim() }]);
    setDraft("");
    const workspaceJson = JSON.stringify(snapshot(), null, 2);
    const customPrompt = [
      text.trim(),
      "",
      "Workspace snapshot:",
      workspaceJson,
    ].join("\n");
    const requestId = `${Date.now().toString(36)}-halo`;
    const stopStream = api.onHaloStream?.((payload) => {
      if (payload.requestId !== requestId) return;
      setLines((rows) => {
        const withoutTail = rows.filter((row, index) => index < rows.length - 1 || row.role !== "assistant");
        return [...withoutTail, { role: "assistant", text: payload.text }];
      });
    });
    try {
      const result = await api.haloRun(targetId, { requestId, skillId: skillId as never, customPrompt });
      stopStream?.();
      setRunning(false);
      if (!result.ok) {
        onNotice(result.message);
        return;
      }
      const parsed = parseHaloWorkspaceReply(result.text);
      setLines((rows) => [...rows.filter((row) => row.role === "user" || row.text !== parsed.text), { role: "assistant", text: parsed.text || result.text, actions: parsed.actions }]);
    } catch (error) {
      stopStream?.();
      setRunning(false);
      onNotice(error instanceof Error ? error.message : "Halo could not run.");
    }
  }, [api, engagementId, onNotice, running, skillId, snapshot]);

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
    <div className={`elevation-ask-halo-drawer${minimized ? " minimized" : ""}`} role="dialog" aria-label="Ask Halo">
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
            {lines.map((line, index) => (
              <div key={`${index}-${line.role}`} className={`halo-line ${line.role}`}>
                {line.role === "assistant" ? <MarkdownView text={line.text} /> : <p>{line.text}</p>}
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
            {running && <p className="meta" role="status">Halo is thinking…</p>}
          </div>
          <form className="elevation-ask-halo-compose" onSubmit={(event) => {
            event.preventDefault();
            void run(draft);
          }}>
            <input aria-label="Message Halo" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void run(draft);
              }
            }} placeholder="Ask about this workspace…" disabled={running} />
            <button type="submit" className="text-btn primary" disabled={running || !draft.trim()}>Send</button>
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