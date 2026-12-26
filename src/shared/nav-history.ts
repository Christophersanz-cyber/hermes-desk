export type HistoryState<T> = {
  stack: T[];
  index: number;
};

export function createHistory<T>(initial: T): HistoryState<T> {
  return { stack: [initial], index: 0 };
}

export function currentHistory<T>(state: HistoryState<T>): T {
  return state.stack[state.index] ?? state.stack[0]!;
}

export function canGoBack<T>(state: HistoryState<T>): boolean {
  return state.index > 0;
}

export function canGoForward<T>(state: HistoryState<T>): boolean {
  return state.index < state.stack.length - 1;
}

export function pushHistory<T>(state: HistoryState<T>, entry: T, equal: (a: T, b: T) => boolean): HistoryState<T> {
  const current = currentHistory(state);
  if (equal(current, entry)) return state;
  const stack = [...state.stack.slice(0, state.index + 1), entry];
  return { stack, index: stack.length - 1 };
}

export function replaceHistory<T>(state: HistoryState<T>, entry: T): HistoryState<T> {
  const stack = state.stack.slice();
  stack[state.index] = entry;
  return { stack, index: state.index };
}

export function goBackHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (!canGoBack(state)) return state;
  return { stack: state.stack, index: state.index - 1 };
}

export function goForwardHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (!canGoForward(state)) return state;
  return { stack: state.stack, index: state.index + 1 };
}

export function isHistoryShortcut(event: { key: string; altKey: boolean; metaKey: boolean; ctrlKey: boolean }): "back" | "forward" | null {
  if (event.key === "BrowserBack") return "back";
  if (event.key === "BrowserForward") return "forward";
  if (event.altKey && !event.metaKey && !event.ctrlKey && event.key === "ArrowLeft") return "back";
  if (event.altKey && !event.metaKey && !event.ctrlKey && event.key === "ArrowRight") return "forward";
  if (event.metaKey && !event.altKey && event.key === "[") return "back";
  if (event.metaKey && !event.altKey && event.key === "]") return "forward";
  return null;
}

export function mouseHistoryButton(button: number): "back" | "forward" | null {
  if (button === 3) return "back";
  if (button === 4) return "forward";
  return null;
}
