import {
  castNames,
  imagineAction,
  imagineJobOptions,
  imagineMetadata,
  imagineMode,
  imaginationOrigin,
  type CastCard,
  type ImaginationSettings,
  type ImagineAction,
} from "../shared/imagination";

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

type JobBody = {
  id?: unknown;
  prompt_id?: unknown;
  status?: unknown;
  error?: unknown;
  outputs?: unknown;
  output_paths?: unknown;
  retried?: unknown;
  retry_notes?: unknown;
  progress?: unknown;
  final_prompt?: unknown;
  interrupted?: unknown;
  queue_kept?: unknown;
};

function localUrl(origin: string, path: string): string {
  const base = new URL(origin);
  if (base.protocol !== "http:" || base.hostname !== "127.0.0.1") throw new Error("Your Imagination stays on 127.0.0.1.");
  return new URL(path, base).toString();
}

async function readJson(fetchImpl: FetchLike, url: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  const response = await fetchImpl(url, init);
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) as unknown };
  } catch {
    return { status: response.status, body: { error: text.slice(0, 180) } };
  }
}

function postJson(body: unknown, signal?: AbortSignal): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  };
}

function errorText(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as { error?: unknown }).error;
  return typeof value === "string" ? value.replace(/[\r\n]/g, " ").trim() : "";
}

function plainFailure(status: number, body: unknown): string {
  const message = errorText(body);
  if (status === 400) return message || "That request was not accepted.";
  if (status === 409) return "Your Imagination is not connected.";
  if (status === 502) return "ComfyUI is offline.";
  return message || "Your Imagination did not accept the job.";
}

function asRecord(body: unknown): JobBody {
  return body && typeof body === "object" ? body as JobBody : {};
}

function jobIdOf(body: JobBody): string {
  return typeof body.id === "string" ? body.id : "";
}

function promptIdOf(body: JobBody): string {
  return typeof body.prompt_id === "string" ? body.prompt_id : "";
}

function progressPct(body: JobBody): number {
  const progress = body.progress;
  if (typeof progress === "number" && Number.isFinite(progress)) return progress;
  if (progress && typeof progress === "object" && typeof (progress as { pct?: unknown }).pct === "number") {
    return (progress as { pct: number }).pct;
  }
  if (body.status === "done") return 100;
  return 0;
}

function outputPaths(body: JobBody): string[] {
  if (!Array.isArray(body.output_paths)) return [];
  return body.output_paths.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []));
}

function fileToken(paths: string[]): string {
  return paths.map((item) => item.split(/[\\/]/).pop() || item).join(",").slice(0, 180);
}

function retryNote(body: JobBody): string {
  const raw = body.retry_notes;
  const lines = Array.isArray(raw)
    ? raw.flatMap((item) => (typeof item === "string" ? [item] : []))
    : typeof raw === "string" ? [raw] : [];
  const text = lines.join(" ").replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 240);
  return body.retried === true ? "The job was retried." : "";
}

function libraryLine(body: unknown): string {
  if (!body || typeof body !== "object") return imagineMetadata({ status: "empty" });
  const gallery = Array.isArray((body as { gallery?: unknown }).gallery) ? (body as { gallery: unknown[] }).gallery : [];
  const names = gallery.slice(0, 12).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const name = (item as { filename?: unknown }).filename;
    return typeof name === "string" ? [name.replace(/[\r\n]/g, " ").slice(0, 80)] : [];
  });
  return imagineMetadata({ status: "library", file: names.join(",") });
}

function castCards(body: unknown): CastCard[] {
  if (!body || typeof body !== "object") return [];
  const cards = (body as { cards?: unknown }).cards;
  if (!Array.isArray(cards)) return [];
  return cards.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { name?: unknown; aliases?: unknown };
    if (typeof row.name !== "string" || !row.name.trim()) return [];
    const aliases = Array.isArray(row.aliases) ? row.aliases.flatMap((alias) => (typeof alias === "string" ? [alias] : [])) : [];
    return [{ name: row.name.trim(), aliases }];
  });
}

function castLine(body: unknown): string {
  const names = castCards(body).map((card) => card.name);
  return imagineMetadata({ status: "cast", cast: names.join(",") });
}

type JobSize = ReturnType<typeof imagineJobOptions>;

function sizedFields(options: JobSize): JobSize & { options?: JobSize } {
  if (!Object.keys(options).length) return {};
  return { ...options, options };
}

function filmClips(input: string, cast: string[], options: JobSize): { prompt: string; cast?: string[] }[] {
  const lines = input.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const shots = lines.length > 1 ? lines : [input.trim()];
  return shots.slice(0, 8).map((prompt) => ({
    prompt: prompt.slice(0, 2000),
    ...(cast.length ? { cast } : {}),
    ...sizedFields(options),
  }));
}

function jobIdIn(input: string): string {
  const labeled = /\bid=([A-Za-z0-9_-]+)/.exec(input);
  if (labeled) return labeled[1];
  const token = /\b(job-[A-Za-z0-9_-]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i.exec(input);
  return token?.[1] || "";
}

function castFrom(body: JobBody, fallback: string[]): string {
  const value = (body as { cast?: unknown }).cast;
  if (Array.isArray(value)) {
    const names = value.flatMap((item) => {
      if (typeof item === "string") return [item];
      if (item && typeof item === "object" && typeof (item as { name?: unknown }).name === "string") return [(item as { name: string }).name];
      return [];
    });
    if (names.length) return names.join(",");
  }
  return fallback.join(",");
}

function resultFor(body: JobBody, status: string, cast: string[] = [], id = ""): string {
  const paths = outputPaths(body);
  return imagineMetadata({
    status,
    jobId: jobIdOf(body) || id,
    promptId: promptIdOf(body),
    pct: progressPct(body),
    file: fileToken(paths),
    paths: paths.join(" | "),
    cast: castFrom(body, cast),
    note: retryNote(body),
    error: status === "failed" ? errorText(body) : "",
  });
}

export async function runImagination(options: {
  settings: ImaginationSettings;
  action: string;
  input: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  approved?: boolean;
  delayMs?: number;
  prepareInputs?: (names: string[]) => Promise<void> | void;
}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = imaginationOrigin(options.settings);
  const kind: ImagineAction = imagineAction(options.action, options.input);
  if (kind === "clear" && !options.approved) return "Denied. The queue was left as it is.";
  try {
    if (kind === "library") {
      const library = await readJson(fetchImpl, localUrl(origin, "/api/library"), { signal: options.signal });
      return libraryLine(library.body);
    }
    if (kind === "cast") {
      const listed = await readJson(fetchImpl, localUrl(origin, "/api/cast"), { signal: options.signal });
      if (listed.status === 400 || listed.status === 409 || listed.status === 502) {
        return imagineMetadata({ status: "error", error: plainFailure(listed.status, listed.body) });
      }
      return castLine(listed.body);
    }
    if (kind === "progress") {
      const id = jobIdIn(options.input);
      if (!id) return imagineMetadata({ status: "idle" });
      const job = await readJson(fetchImpl, localUrl(origin, `/api/jobs/${encodeURIComponent(id)}`), { signal: options.signal });
      return resultFor(asRecord(job.body), typeof asRecord(job.body).status === "string" ? String(asRecord(job.body).status) : "progress");
    }
    if (kind === "interrupt") {
      const id = jobIdIn(options.input);
      if (id) {
        const cancelled = await readJson(fetchImpl, localUrl(origin, `/api/jobs/${encodeURIComponent(id)}/cancel`), postJson({}, options.signal));
        if (cancelled.status >= 400) return imagineMetadata({ status: "error", jobId: id, error: plainFailure(cancelled.status, cancelled.body) });
        return imagineMetadata({ status: "interrupted", jobId: id });
      }
      const stopped = await readJson(fetchImpl, localUrl(origin, "/api/interrupt"), postJson({}, options.signal));
      const row = asRecord(stopped.body);
      return imagineMetadata({
        status: "interrupted",
        promptId: promptIdOf(row),
        note: row.queue_kept === true ? "The rest of the queue was kept." : "",
      });
    }
    if (kind === "clear") {
      const cleared = await readJson(fetchImpl, localUrl(origin, "/api/queue/clear"), postJson({ confirm: true }, options.signal));
      if (cleared.status >= 400) return imagineMetadata({ status: "error", error: plainFailure(cleared.status, cleared.body) });
      return imagineMetadata({ status: "cleared" });
    }
    let cast: string[] = [];
    const listed = await readJson(fetchImpl, localUrl(origin, "/api/cast"), { signal: options.signal });
    if (listed.status >= 200 && listed.status < 300) cast = castNames(options.input, castCards(listed.body));
    const named = options.input.match(/[A-Za-z0-9][\w .()-]{0,80}\.(?:png|jpe?g|webp|mp4|mov)/gi) ?? [];
    try {
      await options.prepareInputs?.([...cast, ...named]);
    } catch {
      /* A missing input stays on the hub. The job still starts. */
    }
    const mode = kind === "film" ? "film" : imagineMode(options.input);
    const prompt = options.input.slice(0, 2000);
    const jobOptions = imagineJobOptions(prompt);
    const started = await readJson(fetchImpl, localUrl(origin, "/api/jobs"), postJson({
      mode,
      prompt,
      ...(cast.length ? { cast } : {}),
      ...sizedFields(jobOptions),
      ...(mode === "film" ? { clips: filmClips(prompt, cast, jobOptions) } : {}),
    }, options.signal));
    if (started.status >= 400) return imagineMetadata({ status: "error", error: plainFailure(started.status, started.body) });
    const job = asRecord(started.body);
    const id = jobIdOf(job);
    if (!id) return imagineMetadata({ status: "error", error: "Your Imagination did not return a job id." });
    let latest = job;
    const limit = mode === "film" ? 720 : 180;
    for (let tick = 0; tick < limit; tick += 1) {
      if (options.signal?.aborted) return resultFor(latest, "stopped");
      const polled = await readJson(fetchImpl, localUrl(origin, `/api/jobs/${encodeURIComponent(id)}`), { signal: options.signal });
      latest = asRecord(polled.body);
      const state = typeof latest.status === "string" ? latest.status : "";
      if (state === "done" || state === "failed" || state === "interrupted") break;
      await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 1000));
    }
    const state = typeof latest.status === "string" ? latest.status : "done";
    const settled = state === "done" || state === "failed" || state === "interrupted" || state === "stopped" ? state : "running";
    return resultFor(latest, settled, cast, id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Your Imagination did not answer.";
    return imagineMetadata({ status: "offline", error: message.slice(0, 120) });
  }
}
