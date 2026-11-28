export function compareVersions(left: string, right: string): number {
  const parse = (value: string) => value.trim().replace(/^v/i, "").split(".").map((part) => {
    const match = /^(\d+)/.exec(part);
    return match ? Number(match[1]) : 0;
  });
  const a = parse(left);
  const b = parse(right);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function handoverDecision(current: string, incoming: string | null): "yield" | "focus" {
  if (!incoming) return "focus";
  return compareVersions(incoming, current) > 0 ? "yield" : "focus";
}

export type RunningInstance = { version: string; execPath: string; pid?: number };

function pathsEqual(left: string, right: string): boolean {
  return left.replace(/\\/g, "/").toLowerCase() === right.replace(/\\/g, "/").toLowerCase();
}

function looksLikeMyBot(execPath: string): boolean {
  return /mybot\.exe$/i.test(execPath) || /\\my bot\.exe$/i.test(execPath) || /\\hermes desk\.exe$/i.test(execPath);
}

export function secondLaunch(current: RunningInstance, holder: RunningInstance | null): "quit" | "retry" {
  if (!holder?.version) return "retry";
  if (holder.version === current.version) return "quit";
  const sameInstall = holder.execPath !== "" && pathsEqual(holder.execPath, current.execPath);
  if (sameInstall && compareVersions(current.version, holder.version) <= 0) return "quit";
  if (compareVersions(current.version, holder.version) > 0) return "retry";
  return "quit";
}

/** A newer My Bot can replace a tray-hidden older copy of the same (or leftover) install. */
export function shouldKillHolder(current: RunningInstance, holder: RunningInstance | null): boolean {
  if (!holder?.pid || holder.pid === current.pid) return false;
  if (compareVersions(current.version, holder.version) <= 0) return false;
  if (holder.execPath && current.execPath && pathsEqual(holder.execPath, current.execPath)) return true;
  return looksLikeMyBot(holder.execPath);
}

export function runningWindowActions(state: { minimized: boolean; visible: boolean }): Array<"restore" | "show" | "focus"> {
  const actions: Array<"restore" | "show" | "focus"> = [];
  if (state.minimized || !state.visible) actions.push("restore");
  actions.push("show", "focus");
  return actions;
}

export function incomingVersion(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const version = (data as { version?: unknown }).version;
  return typeof version === "string" && version.trim() ? version.trim() : null;
}

export async function retryLock(request: () => boolean, wait: (ms: number) => Promise<void>, budgetMs = 8000, stepMs = 250): Promise<boolean> {
  if (request()) return true;
  let left = budgetMs;
  while (left > 0) {
    const slice = Math.min(stepMs, left);
    await wait(slice);
    left -= slice;
    if (request()) return true;
  }
  return false;
}
