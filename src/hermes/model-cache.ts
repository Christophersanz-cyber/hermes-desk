import type { ModelAvailability } from "../shared/models";

export const MODEL_CACHE_TTL_MS = 30_000;

export function createTtlCache<T>(ttlMs: number, now: () => number = Date.now) {
  let slot: { at: number; value: T } | null = null;
  let inflight: Promise<T> | null = null;
  let generation = 0;

  return {
    get(load: () => Promise<T>, force = false): Promise<T> {
      if (!force && slot && now() - slot.at < ttlMs) return Promise.resolve(slot.value);
      if (!force && inflight) return inflight;
      const gen = ++generation;
      const run = load().then((value) => {
        if (gen === generation) slot = { at: now(), value };
        return value;
      });
      const tracked = run.finally(() => {
        if (inflight === tracked) inflight = null;
      });
      inflight = tracked;
      return tracked;
    },
    invalidate(): void {
      generation += 1;
      slot = null;
      inflight = null;
    },
  };
}

/** Desktop host probe (`currentModels`). The desk service keeps its own cache that calls this. */
export const hostModelCache = createTtlCache<ModelAvailability>(MODEL_CACHE_TTL_MS);

export function invalidateHostModels(): void {
  hostModelCache.invalidate();
}
