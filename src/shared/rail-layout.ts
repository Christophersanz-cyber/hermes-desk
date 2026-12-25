export const LEFT_RAIL_DEFAULT_PX = 280;
export const LEFT_RAIL_MIN_PX = 156;
export const LEFT_RAIL_MAX_PX = 360;
export const LEFT_RAIL_ICON_PX = 60;
export const LEFT_RAIL_SNAP_PX = 156;
export const LEFT_RAIL_EXPAND_PX = 170;

export const RIGHT_RAIL_DEFAULT_PX = 336;
export const RIGHT_RAIL_MIN_PX = 240;
export const RIGHT_RAIL_MAX_PX = 520;

export const CENTER_MIN_PX = 360;

export const DEFAULT_RIGHT_RAIL_ORDER = [
  "calendar",
  "tasks",
  "mail",
  "notifications",
] as const;

export type RightRailSectionId = (typeof DEFAULT_RIGHT_RAIL_ORDER)[number];

export type LeftRailState = {
  width: number;
  collapsed: boolean;
};

export function clampLeftRailWidth(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : LEFT_RAIL_DEFAULT_PX;
  return Math.min(LEFT_RAIL_MAX_PX, Math.max(LEFT_RAIL_MIN_PX, n));
}

export function clampRightRailWidth(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : RIGHT_RAIL_DEFAULT_PX;
  return Math.min(RIGHT_RAIL_MAX_PX, Math.max(RIGHT_RAIL_MIN_PX, n));
}

export function defaultLeftRailState(): LeftRailState {
  return { width: LEFT_RAIL_DEFAULT_PX, collapsed: false };
}

export function cleanLeftRailState(value: unknown, fallback: LeftRailState = defaultLeftRailState()): LeftRailState {
  if (!value || typeof value !== "object") return { ...fallback };
  const row = value as { width?: unknown; collapsed?: unknown };
  return {
    width: clampLeftRailWidth(row.width ?? fallback.width),
    collapsed: row.collapsed === true,
  };
}

/** Snap a drag so labels never clip: below 156px becomes icon-only; above 170px restores labels. */
export function applyLeftRailDrag(state: LeftRailState, delta: number): LeftRailState {
  const current = state.collapsed ? LEFT_RAIL_ICON_PX : clampLeftRailWidth(state.width);
  const next = current + delta;
  if (state.collapsed) {
    if (next > LEFT_RAIL_EXPAND_PX) {
      return { collapsed: false, width: clampLeftRailWidth(Math.max(next, LEFT_RAIL_EXPAND_PX)) };
    }
    return { collapsed: true, width: clampLeftRailWidth(state.width) };
  }
  if (next < LEFT_RAIL_SNAP_PX) {
    return { collapsed: true, width: clampLeftRailWidth(state.width) };
  }
  return { collapsed: false, width: clampLeftRailWidth(next) };
}

export function collapseLeftRail(state: LeftRailState): LeftRailState {
  return { collapsed: true, width: clampLeftRailWidth(state.width) };
}

export function expandLeftRail(state: LeftRailState): LeftRailState {
  return { collapsed: false, width: clampLeftRailWidth(state.width || LEFT_RAIL_DEFAULT_PX) };
}

export function visibleLeftRailWidth(state: LeftRailState): number {
  return state.collapsed ? LEFT_RAIL_ICON_PX : clampLeftRailWidth(state.width);
}

export function clampRailsForViewport(
  viewportWidth: number,
  left: number,
  right: number,
  rightOpen: boolean,
): { left: number; right: number } {
  let leftW = left <= LEFT_RAIL_ICON_PX + 4 ? LEFT_RAIL_ICON_PX : clampLeftRailWidth(left);
  let rightW = rightOpen ? clampRightRailWidth(right) : 0;
  const maxPair = Math.max(0, viewportWidth - CENTER_MIN_PX);
  if (leftW + rightW > maxPair) {
    const excess = leftW + rightW - maxPair;
    const fromRight = Math.min(rightW, excess);
    rightW -= fromRight;
    const fromLeft = excess - fromRight;
    leftW = leftW <= LEFT_RAIL_ICON_PX + 4 ? LEFT_RAIL_ICON_PX : clampLeftRailWidth(leftW - fromLeft);
  }
  return { left: leftW, right: rightW };
}

const RAIL_SECTION_SET = new Set<string>(DEFAULT_RIGHT_RAIL_ORDER);

export function cleanRightRailOrder(value: unknown): RightRailSectionId[] {
  if (!Array.isArray(value)) return [...DEFAULT_RIGHT_RAIL_ORDER];
  const seen = new Set<string>();
  const out: RightRailSectionId[] = [];
  for (const item of value) {
    const id = String(item);
    if (!RAIL_SECTION_SET.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id as RightRailSectionId);
  }
  for (const id of DEFAULT_RIGHT_RAIL_ORDER) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}
