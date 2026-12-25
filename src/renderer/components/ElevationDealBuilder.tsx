import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import type { ElevationHaloStep } from "../../shared/elevation";
import {
  ENGAGEMENT_TYPE_LABEL,
  type ElevationDealBuildSummary,
  type ElevationEngagementType,
} from "../../shared/deal-builder";
import {
  fileToBase64,
  filesFromDataTransfer,
  haloAttachError,
  haloFileDecision,
  type HaloAttachment,
} from "../halo-attachments";
import { HaloThinkingPanel } from "./HaloThinkingPanel";

const TYPE_OPTIONS: Array<{ id: ElevationEngagementType | "auto"; label: string }> = [
  { id: "auto", label: "Auto-detect" },
  { id: "sell_side", label: "Sell-Side" },
  { id: "buy_side", label: "Buy-Side" },
  { id: "loan_origination", label: "Loan Origination" },
];

export function ElevationDealBuilder({
  open,
  seedFiles = [],
  seedInstructions = "",
  onClose,
  onOpenEngagement,
  onNotice,
}: {
  open: boolean;
  seedFiles?: HaloAttachment[];
  seedInstructions?: string;
  onClose: () => void;
  onOpenEngagement: (id: string) => void;
  onNotice: (message: string) => void;
}) {
  const api = window.hermesDesk.elevation;
  const desk = window.hermesDesk;
  const [files, setFiles] = useState<HaloAttachment[]>([]);
  const [instructions, setInstructions] = useState("");
  const [engagementType, setEngagementType] = useState<ElevationEngagementType | "auto">("auto");
  const [dropping, setDropping] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [steps, setSteps] = useState<ElevationHaloStep[]>([]);
  const [thinking, setThinking] = useState("");
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [finishedAt, setFinishedAt] = useState<string | null>(null);
  const [summary, setSummary] = useState<ElevationDealBuildSummary | null>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    if (!open) return;
    setFiles(seedFiles);
    setInstructions(seedInstructions);
    setError("");
    setSummary(null);
    setSteps([]);
    setThinking("");
    setStartedAt(null);
    setFinishedAt(null);
  }, [open, seedFiles, seedInstructions]);

  const addFiles = useCallback((incoming: HaloAttachment[]) => {
    setFiles((current) => {
      const next = [...current];
      for (const file of incoming) {
        if (!next.some((row) => row.path === file.path)) next.push(file);
      }
      return next.slice(0, 12);
    });
  }, []);

  const acceptBrowserFiles = useCallback(async (incoming: File[]) => {
    const saved: HaloAttachment[] = [];
    for (const file of incoming) {
      const decision = haloFileDecision(file.name, file.size);
      if (decision !== "ok") {
        setError(haloAttachError(file.name, decision));
        continue;
      }
      const local = desk.pathForFile?.(file) || (file as File & { path?: string }).path || "";
      if (local) {
        saved.push({ name: file.name, path: local, bytes: file.size });
        continue;
      }
      if (typeof desk.savePastedFile !== "function") {
        setError("That file could not be attached.");
        continue;
      }
      const stored = await desk.savePastedFile({ name: file.name || "dropped-file", base64: await fileToBase64(file) });
      if (stored.error) setError(stored.error);
      if (stored.file) saved.push(stored.file);
    }
    if (saved.length) addFiles(saved);
  }, [addFiles, desk]);

  async function pickFiles() {
    const picked = await api?.pickLocalFiles();
    if (!picked) return;
    if (!picked.ok) {
      setError(picked.message);
      return;
    }
    addFiles(picked.paths.map((filePath) => ({
      name: filePath.replace(/\\/g, "/").split("/").pop() || "file",
      path: filePath,
    })));
  }

  async function startBuild() {
    if (!api || running) return;
    if (!files.length) {
      setError("Drop at least one document so Halo can build the engagement.");
      return;
    }
    const requestId = `${Date.now().toString(36)}-deal`;
    setRunning(true);
    setError("");
    setSummary(null);
    setSteps([]);
    setThinking("");
    setStartedAt(new Date().toISOString());
    setFinishedAt(null);
    const stop = api.onDealBuildStream?.((payload) => {
      if (payload.requestId !== requestId) return;
      if (payload.startedAt) setStartedAt(payload.startedAt);
      if (payload.finishedAt) setFinishedAt(payload.finishedAt);
      if (payload.steps) setSteps(payload.steps);
      if (typeof payload.thinking === "string") setThinking(payload.thinking);
      if (payload.summary) setSummary(payload.summary);
    });
    try {
      const result = await api.dealBuild({
        requestId,
        files,
        engagementType,
        instructions,
      });
      stop?.();
      setRunning(false);
      setFinishedAt(new Date().toISOString());
      if (!result.ok) {
        setError(result.message);
        onNotice(result.message);
        return;
      }
      setSummary(result.summary);
      onNotice(`Halo built ${result.summary.engagementName}.`);
    } catch (err) {
      stop?.();
      setRunning(false);
      const message = err instanceof Error ? err.message : "Halo could not build this engagement.";
      setError(message);
      onNotice(message);
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDropping(false);
    void acceptBrowserFiles(filesFromDataTransfer(event.dataTransfer?.files));
  }

  if (!open) return null;

  return (
    <div className="elevation-modal-backdrop" role="presentation">
      <div className="elevation-modal elevation-deal-builder" role="dialog" aria-labelledby="deal-builder-title" aria-modal="true">
        <header className="elevation-modal-head">
          <div>
            <h2 id="deal-builder-title">New Deal with Halo</h2>
            <p className="meta">Drop files and Halo will scan them, create the engagement, and list what is still missing.</p>
          </div>
          <button className="text-btn" type="button" onClick={onClose}>Close</button>
        </header>

        <div
          className={`elevation-dropzone${dropping ? " dropping" : ""}`}
          onDragEnter={(event) => { event.preventDefault(); dragDepth.current += 1; setDropping(true); }}
          onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
          onDragLeave={(event) => { event.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDropping(false); }}
          onDrop={onDrop}
        >
          <strong>Drop PDFs, Excel, Word, text, or images here</strong>
          <p className="meta">Halo classifies each file, finds the primary business, and reads Schedule K-1 owners. Tax IDs are omitted.</p>
          <button className="text-btn primary" type="button" onClick={() => void pickFiles()}>Choose files</button>
        </div>

        {files.length > 0 && (
          <ul className="elevation-builder-files" aria-label="Dropped files">
            {files.map((file) => (
              <li key={file.path}>
                <span>{file.name}</span>
                <button className="text-btn" type="button" onClick={() => setFiles((rows) => rows.filter((row) => row.path !== file.path))}>Remove</button>
              </li>
            ))}
          </ul>
        )}

        <label className="elevation-builder-field">
          Engagement type
          <select value={engagementType} onChange={(event) => setEngagementType(event.target.value as ElevationEngagementType | "auto")}>
            {TYPE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <label className="elevation-builder-field">
          Optional instructions
          <textarea
            rows={3}
            value={instructions}
            placeholder="Example: Build a sell-side engagement for this manufacturer."
            onChange={(event) => setInstructions(event.target.value)}
          />
        </label>

        {error ? <p className="elevation-builder-error" role="alert">{error}</p> : null}

        {(running || steps.length > 0) && (
          <HaloThinkingPanel
            running={running}
            startedAt={startedAt}
            finishedAt={finishedAt}
            steps={steps}
            thinking={thinking}
            defaultOpen
          />
        )}

        {summary && (
          <section className="elevation-build-summary" aria-label="Build Summary">
            <h3>Build Summary</h3>
            <p><strong>{summary.engagementName}</strong> · {ENGAGEMENT_TYPE_LABEL[summary.engagementType]}</p>
            <ul>
              <li>Files filed: {summary.filesFiled}</li>
              <li>Contacts and K-1 owners added: {summary.contactsAdded}</li>
              <li>Financial lines mapped: {summary.financialLines}</li>
              <li>Missing Items: {summary.missingCount}</li>
            </ul>
            {summary.owners.length > 0 && (
              <p>K-1 owners: {summary.owners.map((owner) => `${owner.name}${owner.ownershipPercent != null ? ` (${owner.ownershipPercent}%)` : ""}`).join(", ")}</p>
            )}
            {summary.ocrFlags.length > 0 && (
              <p className="elevation-ocr-flag">Needs OCR: {summary.ocrFlags.join(", ")}</p>
            )}
            <div className="elevation-missing-list">
              <h4>Missing Items</h4>
              <ul>
                {summary.missingItems.map((item) => (
                  <li key={item.id}>
                    <strong>{item.title}</strong>
                    <span className="meta">{item.status === "received" ? "Received" : "Missing"} · {item.notes}</span>
                  </li>
                ))}
              </ul>
            </div>
            <button className="text-btn primary" type="button" onClick={() => onOpenEngagement(summary.engagementId)}>Open Engagement</button>
          </section>
        )}

        <div className="row-actions">
          <button className="text-btn primary" type="button" disabled={running || files.length === 0} onClick={() => void startBuild()}>
            {running ? "Halo is building…" : "Build engagement"}
          </button>
        </div>
      </div>
    </div>
  );
}
