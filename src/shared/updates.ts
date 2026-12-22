export const UPDATE_OWNER = "Christophersanz-cyber";
export const UPDATE_REPO = "hermes-desk";
export const CREDENTIAL_TARGET = "My Bot GitHub updates";
export const NO_TOKEN_DETAIL = "Updates need GitHub access: add a read-only token.";
export const UNPACKAGED_DETAIL = "This copy is not an installed My Bot. Check now reads GitHub Releases after you install the setup from a Release.";
export const NO_RELEASE_DETAIL = "No GitHub Release is published for My Bot yet. Check now looks at Releases, not Actions artifacts.";
export const PRIVATE_REPO_DETAIL = "GitHub refused access. This repository is private — save a read-only token.";
export const NETWORK_DETAIL = "Could not reach GitHub to check for a Release.";
export const CHECK_INTERVAL_MS = 10 * 60 * 1000;
export const FOCUS_CHECK_THROTTLE_MS = 2 * 60 * 1000;

export function explainFeedError(detail: string): string {
  const text = detail.toLowerCase();
  if (!detail.trim()) return "The check did not finish.";
  if (/(enotfound|econnreset|etimedout|enetunreach|network|offline|getaddrinfo)/.test(text)) return NETWORK_DETAIL;
  if (/(401|403|unauthorized|bad credentials|requires authentication|private)/.test(text)) return PRIVATE_REPO_DETAIL;
  if (/(404|not found|no published versions|latest\.yml|cannot find|http 404)/.test(text)) return NO_RELEASE_DETAIL;
  return detail;
}

export type UpdatePhase = "idle" | "checking" | "current" | "available" | "downloading" | "ready" | "blocked" | "error";

/** Quiet background check when the window regains focus; skip if busy or throttled. */
export function shouldCheckUpdatesOnFocus(phase: UpdatePhase, lastFocusCheckAt: number, nowMs: number): boolean {
  if (phase === "checking" || phase === "downloading" || phase === "ready") return false;
  return nowMs - lastFocusCheckAt >= FOCUS_CHECK_THROTTLE_MS;
}

export type UpdateView = {
  phase: UpdatePhase;
  current: string;
  latest: string | null;
  percent: number | null;
  notes: string | null;
  detail: string;
  tokenSaved: boolean;
  packaged: boolean;
  portable: boolean;
};

export function blankUpdate(current: string, tokenSaved: boolean, packaged = true, portable = false): UpdateView {
  return {
    phase: "idle",
    current,
    latest: null,
    percent: null,
    notes: null,
    detail: "",
    tokenSaved,
    packaged,
    portable,
  };
}

export type FeedEvent =
  | { type: "checking" }
  | { type: "available"; latest: string; notes: string | null }
  | { type: "current" }
  | { type: "progress"; percent: number }
  | { type: "ready"; latest: string; notes: string | null }
  | { type: "failed"; detail: string };

export function notesLine(value: unknown): string | null {
  if (typeof value === "string") {
    const line = value.split("\n").map((item) => item.trim()).filter(Boolean)[0];
    return line ? line.slice(0, 240) : null;
  }
  if (Array.isArray(value)) {
    const text = value.map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object" && typeof (item as { note?: unknown }).note === "string") return (item as { note: string }).note;
      return "";
    }).join(" ");
    return notesLine(text);
  }
  return null;
}

export function redactSecret(detail: string, secret: string | null): string {
  if (!secret) return detail;
  return detail.split(secret).join("a saved token");
}

export function reduceUpdate(state: UpdateView, event: FeedEvent, secret: string | null): UpdateView {
  if (event.type === "checking") {
    return { ...state, phase: "checking", detail: "Checking for a newer My Bot.", percent: null };
  }
  if (event.type === "available") {
    return {
      ...state,
      phase: "available",
      latest: event.latest,
      notes: event.notes,
      detail: `Update available (v${event.latest}).`,
      percent: null,
    };
  }
  if (event.type === "progress") {
    return { ...state, phase: "downloading", percent: Math.max(0, Math.min(100, Math.round(event.percent))), detail: `Downloading ${Math.round(event.percent)}%.` };
  }
  if (event.type === "ready") {
    return { ...state, phase: "ready", latest: event.latest || state.latest, notes: event.notes ?? state.notes, percent: 100, detail: "Ready. Restart when you want the new version." };
  }
  if (event.type === "current") {
    return { ...state, phase: "current", latest: state.current, percent: null, detail: "You're up to date." };
  }
  return { ...state, phase: "error", detail: redactSecret(explainFeedError(event.detail), secret) || "The check did not finish." };
}

export function canInstall(state: UpdateView): boolean {
  return state.phase === "ready" && state.packaged && !state.portable;
}

export function updateRailVisible(phase: UpdatePhase): boolean {
  return phase === "available" || phase === "downloading" || phase === "ready";
}

export function updateRailTitle(view: Pick<UpdateView, "phase" | "latest" | "percent">): string {
  const version = view.latest ? `v${view.latest}` : "";
  if (view.phase === "ready") return version ? `Restart to install ${version}` : "Restart to install update";
  if (view.phase === "downloading") {
    return view.percent != null ? `Downloading update… ${view.percent}%` : "Downloading update…";
  }
  if (view.phase === "available") return version ? `Update available (${version})` : "Update available";
  return "";
}
