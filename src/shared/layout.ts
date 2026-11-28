import type { WindowState } from "./types";

/** Below this width the info pane leaves the chat column and the sidebar compacts. */
export const NARROW_LAYOUT_PX = 1120;

export function layoutNarrow(width: number): boolean {
  return width < NARROW_LAYOUT_PX;
}

export function leftRailOpen(window: Pick<WindowState, "leftOpen">): boolean {
  return window.leftOpen !== false;
}

export function sidebarCompact(window: Pick<WindowState, "compact">): boolean {
  return window.compact === true;
}
