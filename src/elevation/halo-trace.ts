import type { ElevationHaloRunProgress, ElevationHaloStep, ElevationHaloStreamPayload } from "../shared/elevation";

/** Collects real Halo runner events and emits a full snapshot the UI can render. */
export class HaloTrace {
  readonly startedAt: string;
  private finishedAt = "";
  private text = "";
  private thinking = "";
  private steps: ElevationHaloStep[] = [];
  private seq = 0;

  constructor(
    private readonly requestId: string,
    private readonly emit: (payload: ElevationHaloStreamPayload) => void,
    startedAt = new Date().toISOString(),
  ) {
    this.startedAt = startedAt;
  }

  snapshot(): ElevationHaloStreamPayload {
    return {
      requestId: this.requestId,
      text: this.text,
      thinking: this.thinking || undefined,
      steps: this.steps.slice(),
      startedAt: this.startedAt,
      finishedAt: this.finishedAt || undefined,
    };
  }

  start(): void {
    this.emit(this.snapshot());
  }

  step(label: string, detail?: string): void {
    const clean = label.replace(/\s+/g, " ").trim();
    if (!clean) return;
    const last = this.steps.at(-1);
    if (last && last.label === clean && (last.detail ?? "") === (detail ?? "")) return;
    this.seq += 1;
    this.steps.push({
      id: `step-${this.seq}`,
      label: clean,
      ...(detail ? { detail } : {}),
      at: new Date().toISOString(),
    });
    this.emit(this.snapshot());
  }

  delta(text: string): void {
    this.text = text;
    this.emit(this.snapshot());
  }

  think(text: string): void {
    this.thinking = text;
    this.emit(this.snapshot());
  }

  finish(finishedAt = new Date().toISOString()): void {
    this.finishedAt = finishedAt;
    this.emit(this.snapshot());
  }

  progress(): ElevationHaloRunProgress {
    return {
      onDelta: (text) => this.delta(text),
      onThinking: (text) => this.think(text),
      onStep: (label, detail) => this.step(label, detail),
      onStarted: () => this.start(),
      onFinished: (at) => this.finish(at),
    };
  }
}
