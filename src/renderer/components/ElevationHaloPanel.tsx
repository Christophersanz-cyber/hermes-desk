import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MarkdownView } from "./MarkdownView";
import { HaloThinkingPanel } from "./HaloThinkingPanel";
import type {
  ElevationCimSection,
  ElevationEngagementDetail,
  ElevationHaloRunRequest,
  ElevationHaloSkillId,
  ElevationHaloSkillView,
  ElevationHaloStep,
  ElevationHaloStreamPayload,
  ElevationImportPreview,
} from "../../shared/elevation";

function newRequestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export type ElevationHaloLaunch = {
  skillId?: ElevationHaloSkillId;
  customPrompt?: string;
  cimSectionId?: string;
  importPreview?: ElevationImportPreview | null;
  returnToTab?: "workbook";
  autoRun?: boolean;
};

export function ElevationHaloPanel({
  detail,
  launch,
  cimSections,
  onApplyCim,
  onNotice,
  onBackToWorkbook,
}: {
  detail: ElevationEngagementDetail;
  launch?: ElevationHaloLaunch | null;
  cimSections: ElevationCimSection[];
  onApplyCim: (sectionId: string, markdown: string) => void;
  onNotice: (message: string) => void;
  onBackToWorkbook?: () => void;
}) {
  const api = window.hermesDesk.elevation;
  const [skills, setSkills] = useState<ElevationHaloSkillView[]>([]);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState(launch?.customPrompt ?? "");
  const [activeSkill, setActiveSkill] = useState<ElevationHaloSkillId | null>(launch?.skillId ?? null);
  const [cimSectionId, setCimSectionId] = useState(launch?.cimSectionId ?? cimSections[0]?.id ?? "");
  const [importPreview] = useState(launch?.importPreview ?? null);
  const [running, setRunning] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [resultText, setResultText] = useState("");
  const [draftOnly, setDraftOnly] = useState(false);
  const [provider, setProvider] = useState("");
  const [brainLabel, setBrainLabel] = useState("");
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const autoRan = useRef<string>("");
  const [lastSkill, setLastSkill] = useState<ElevationHaloSkillId | "custom" | null>(null);
  const [applySectionId, setApplySectionId] = useState("");
  const [steps, setSteps] = useState<ElevationHaloStep[]>([]);
  const [thinking, setThinking] = useState("");
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [finishedAt, setFinishedAt] = useState<string | null>(null);

  const reloadSkills = useCallback(() => {
    void api?.haloSkills().then((snapshot) => {
      if (snapshot.ok) {
        setSkills(snapshot.data.skills);
        setSkillsError(null);
      } else {
        setSkills([]);
        setSkillsError(snapshot.message);
      }
    });
  }, [api]);

  useEffect(() => { reloadSkills(); }, [reloadSkills]);

  useEffect(() => {
    if (!launch) return;
    if (launch.skillId) setActiveSkill(launch.skillId);
    if (launch.customPrompt) setCustomPrompt(launch.customPrompt);
    if (launch.cimSectionId) setCimSectionId(launch.cimSectionId);
    if (launch.autoRun && launch.skillId) {
      const key = `${launch.skillId}:${launch.customPrompt ?? ""}:${launch.returnToTab ?? ""}`;
      if (autoRan.current !== key) {
        autoRan.current = key;
        void run(launch.skillId);
      }
    }
    // Auto-run uses the latest launch payload from the workbook or CIM shortcut.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launch]);

  const enabledSkills = useMemo(() => skills.filter((row) => row.enabled), [skills]);

  async function run(skillId?: ElevationHaloSkillId) {
    if (!api || running) return;
    const requestId = newRequestId();
    const request: ElevationHaloRunRequest = {
      requestId,
      skillId: skillId ?? activeSkill ?? undefined,
      customPrompt: customPrompt.trim() || undefined,
      cimSectionId: skillId === "cim-section-draft" || activeSkill === "cim-section-draft" ? cimSectionId : undefined,
      importPreview: importPreview ?? undefined,
    };
    const started = new Date().toISOString();
    setRunning(true);
    setStreamText("");
    setResultText("");
    setProvider("");
    setSteps([]);
    setThinking("");
    setStartedAt(started);
    setFinishedAt(null);
    const stopStream = api.onHaloStream?.((payload: ElevationHaloStreamPayload) => {
      if (payload.requestId !== requestId) return;
      if (payload.text) setStreamText(payload.text);
      if (payload.steps) setSteps(payload.steps);
      if (typeof payload.thinking === "string") setThinking(payload.thinking);
      if (payload.startedAt) setStartedAt(payload.startedAt);
      if (payload.finishedAt) setFinishedAt(payload.finishedAt);
    });
    const result = await api.haloRun(detail.id, request);
    stopStream?.();
    setRunning(false);
    setFinishedAt((current) => current ?? new Date().toISOString());
    if (!result.ok) {
      onNotice(result.message);
      return;
    }
    setResultText(result.text);
    setStreamText(result.text);
    setProvider(result.provider);
    setBrainLabel(result.brainLabel || result.provider);
    setFallbackUsed(Boolean(result.fallbackUsed));
    setDraftOnly(result.draftOnlyEmail);
    setLastSkill(result.skillId);
    if (result.skillId === "cim-section-draft" && cimSectionId) setApplySectionId(cimSectionId);
  }

  const displayText = streamText || resultText;
  const showThinking = running || Boolean(startedAt);

  return (
    <section className="elevation-panel elevation-halo-panel">
      {launch?.returnToTab === "workbook" && (
        <button className="text-btn primary elevation-halo-back" type="button" onClick={() => onBackToWorkbook?.()}>
          ← Back to Financial Workbook
        </button>
      )}
      <header className="elevation-halo-head">
        <div>
          <h3>Halo AI</h3>
          <p className="meta">Local advisor on this laptop · structured deal context only</p>
        </div>
        {(brainLabel || provider) && (
          <span className="elevation-status-pill on elevation-halo-brain-badge">
            {brainLabel || provider}{fallbackUsed ? " · fallback" : ""}
          </span>
        )}
      </header>
      {skillsError && <p className="meta" role="status">{skillsError}</p>}
      <div className="elevation-halo-chips" role="toolbar" aria-label="Halo skills">
        {enabledSkills.map((skill) => (
          <button
            key={skill.id}
            type="button"
            className={`elevation-halo-chip${activeSkill === skill.id ? " on" : ""}`}
            disabled={running}
            onClick={() => { setActiveSkill(skill.id); void run(skill.id); }}
          >
            {skill.name}
          </button>
        ))}
      </div>
      <label className="elevation-field">
        <span>Custom advisor prompt</span>
        <textarea
          rows={3}
          value={customPrompt}
          onChange={(event) => setCustomPrompt(event.target.value)}
          placeholder="Optional instructions for Halo…"
        />
      </label>
      {activeSkill === "cim-section-draft" && (
        <label className="elevation-field">
          <span>CIM section</span>
          <select aria-label="CIM section for Halo" value={cimSectionId} onChange={(event) => setCimSectionId(event.target.value)}>
            {cimSections.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
          </select>
        </label>
      )}
      <div className="row-actions">
        <button className="text-btn primary" type="button" disabled={running} onClick={() => void run()}>
          {running ? "Halo is thinking…" : "Run Halo"}
        </button>
      </div>
      {showThinking && (
        <HaloThinkingPanel
          running={running}
          startedAt={startedAt}
          finishedAt={finishedAt}
          steps={steps}
          thinking={thinking}
          defaultOpen={running}
        />
      )}
      {displayText && (
        <div className="elevation-halo-response">
          <MarkdownView text={displayText} />
          <div className="row-actions elevation-halo-actions">
            {draftOnly && (
              <button
                className="text-btn"
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(displayText).then(() => onNotice("Draft copied — review before sending any email."));
                }}
              >
                Copy draft — review before sending
              </button>
            )}
            {lastSkill === "cim-section-draft" && (
              <>
                <select aria-label="Apply to CIM section" value={applySectionId} onChange={(event) => setApplySectionId(event.target.value)}>
                  {cimSections.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
                </select>
                <button
                  className="text-btn primary"
                  type="button"
                  disabled={!applySectionId}
                  onClick={() => {
                    if (!applySectionId) return;
                    onApplyCim(applySectionId, displayText);
                  }}
                >
                  Apply to CIM section
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
