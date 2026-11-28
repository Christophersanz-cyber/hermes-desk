import { CHECK_INTERVAL_MS, NO_TOKEN_DETAIL, UNPACKAGED_DETAIL, blankUpdate, canInstall, redactSecret, reduceUpdate, type FeedEvent, type UpdateView } from "../shared/updates";

export type UpdateFeed = {
  configure: (token: string) => void;
  check: () => Promise<void>;
  install: () => void;
};

export function createUpdateController(options: {
  version: string;
  packaged: boolean;
  portable: boolean;
  readToken: () => Promise<string | null>;
  writeToken: (secret: string) => Promise<void>;
  feed: UpdateFeed;
  log?: (line: string) => void;
}) {
  let token: string | null = null;
  let state = blankUpdate(options.version, false, options.packaged, options.portable);
  const listeners = new Set<(view: UpdateView) => void>();

  function emit(next: UpdateView) {
    state = { ...next, detail: redactSecret(next.detail, token) };
    options.log?.(state.detail);
    for (const listener of listeners) listener(state);
  }

  async function loadToken() {
    token = await options.readToken();
    if (!token) {
      emit(blankUpdate(options.version, false, options.packaged, options.portable));
      return false;
    }
    emit({ ...state, tokenSaved: true, phase: state.phase === "blocked" ? "idle" : state.phase, detail: state.phase === "blocked" ? "" : state.detail });
    return true;
  }

  return {
    view: () => state,
    subscribe(listener: (view: UpdateView) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    apply(event: FeedEvent) {
      emit(reduceUpdate({ ...state, packaged: options.packaged, portable: options.portable, tokenSaved: Boolean(token) }, event, token));
    },
    async saveToken(secret: string) {
      if (!secret.trim()) return state;
      await options.writeToken(secret.trim());
      token = secret.trim();
      emit({
        ...state,
        tokenSaved: true,
        phase: state.phase === "blocked" ? "idle" : state.phase,
        detail: state.phase === "blocked" ? "" : redactSecret(state.detail, token),
      });
      return state;
    },
    async check() {
      const ready = await loadToken();
      if (!options.packaged) {
        emit({
          ...blankUpdate(options.version, Boolean(token), false, options.portable),
          phase: "blocked",
          detail: UNPACKAGED_DETAIL,
        });
        return state;
      }
      if (!ready || !token) {
        emit({ ...blankUpdate(options.version, false, true, options.portable), phase: "blocked", detail: NO_TOKEN_DETAIL });
        return state;
      }
      options.feed.configure(token);
      emit(reduceUpdate(state, { type: "checking" }, token));
      try {
        await options.feed.check();
      } catch (error) {
        emit(reduceUpdate(state, { type: "failed", detail: error instanceof Error ? error.message : "The check did not finish." }, token));
      }
      return state;
    },
    install() {
      if (!canInstall(state)) return false;
      options.feed.install();
      return true;
    },
    intervalMs: CHECK_INTERVAL_MS,
    blockedDetail: NO_TOKEN_DETAIL,
  };
}
