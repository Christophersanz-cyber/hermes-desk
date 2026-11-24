export const PERSONA_READ_MS = 4000;
export const PERSONA_TIMEOUT = "Reading the persona timed out.";
export const PERSONA_BYTE_LIMIT = 200_000;

export function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (ok: boolean, value: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) resolve(value as T);
      else reject(value instanceof Error ? value : new Error(message));
    };
    const timer = setTimeout(() => finish(false, new Error(message)), ms);
    work.then((value) => finish(true, value), (error: unknown) => finish(false, error));
  });
}
