import {
  imagineAction,
  imagineMetadata,
  imagineMode,
  imaginationOrigin,
  jobBusy,
  type ImaginationSettings,
  type ImagineAction,
} from "../shared/imagination";

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function localUrl(origin: string, path: string): string {
  const base = new URL(origin);
  if (base.protocol !== "http:" || base.hostname !== "127.0.0.1") throw new Error("Your Imagination stays on 127.0.0.1.");
  return new URL(path, base).toString();
}

async function readJson(fetchImpl: FetchLike, url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetchImpl(url, init);
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { ok: response.ok, error: text.slice(0, 180) };
  }
}

function fileName(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const row = body as { gallery?: unknown; filename?: unknown };
  if (typeof row.filename === "string") return row.filename;
  const gallery = Array.isArray(row.gallery) ? row.gallery : [];
  const first = gallery[0];
  if (first && typeof first === "object" && typeof (first as { filename?: unknown }).filename === "string") {
    return (first as { filename: string }).filename;
  }
  return "";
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

export async function runImagination(options: {
  settings: ImaginationSettings;
  action: string;
  input: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  approved?: boolean;
  delayMs?: number;
}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = imaginationOrigin(options.settings);
  const kind: ImagineAction = imagineAction(options.action, options.input);
  if ((kind === "interrupt" || kind === "clear") && !options.approved) {
    return "Denied. The job was left running.";
  }
  try {
    if (kind === "library") {
      return libraryLine(await readJson(fetchImpl, localUrl(origin, "/api/library"), { signal: options.signal }));
    }
    if (kind === "progress") {
      const progress = await readJson(fetchImpl, localUrl(origin, "/api/progress"), { signal: options.signal }) as { prompt_id?: string; pct?: number };
      return imagineMetadata({ status: "progress", promptId: progress.prompt_id, pct: Number(progress.pct) });
    }
    if (kind === "interrupt" || kind === "clear") {
      const queue = await readJson(fetchImpl, localUrl(origin, "/api/queue"), { signal: options.signal });
      const progress = await readJson(fetchImpl, localUrl(origin, "/api/progress"), { signal: options.signal });
      if (!jobBusy(queue, progress) && kind === "clear") {
        return imagineMetadata({ status: "idle" });
      }
      await readJson(fetchImpl, localUrl(origin, "/api/interrupt"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        signal: options.signal,
      });
      return imagineMetadata({ status: kind === "clear" ? "cleared" : "interrupted" });
    }
    const mode = kind === "film" ? "video" : imagineMode(options.input);
    if (kind === "film") {
      await readJson(fetchImpl, localUrl(origin, "/api/film/stories"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "My Bot", snap: { title: "My Bot" } }),
        signal: options.signal,
      });
    }
    const started = await readJson(fetchImpl, localUrl(origin, "/api/generate"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode,
        prompt: options.input.slice(0, 2000),
        prompt_recipe: kind === "film" ? "h3" : "photo",
        film_clip: kind === "film",
        client_id: "my-bot",
      }),
      signal: options.signal,
    }) as { ok?: boolean; error?: string; prompt_id?: string };
    if (started.ok === false) return imagineMetadata({ status: "error", file: String(started.error || "generate failed").slice(0, 120) });
    const promptId = typeof started.prompt_id === "string" ? started.prompt_id : "";
    let pct = 0;
    const limit = kind === "film" ? 720 : 180;
    for (let tick = 0; tick < limit; tick += 1) {
      if (options.signal?.aborted) return imagineMetadata({ status: "stopped", promptId, pct });
      const progress = await readJson(fetchImpl, localUrl(origin, "/api/progress"), { signal: options.signal }) as { pct?: number; prompt_id?: string };
      const queue = await readJson(fetchImpl, localUrl(origin, "/api/queue"), { signal: options.signal });
      pct = Number(progress.pct) || pct;
      if (pct >= 100 || (!jobBusy(queue, progress) && tick > 0)) break;
      await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 1000));
    }
    const library = await readJson(fetchImpl, localUrl(origin, "/api/library"), { signal: options.signal });
    return imagineMetadata({ status: "done", promptId, pct: pct || 100, file: fileName(library) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Your Imagination did not answer.";
    return imagineMetadata({ status: "offline", file: message.slice(0, 120) });
  }
}
