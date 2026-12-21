export const LEFT_RAIL_DEFAULT_PX = 280;
export const LEFT_RAIL_MIN_PX = 180;
export const LEFT_RAIL_MAX_PX = 360;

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

export function clampLeftRailWidth(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : LEFT_RAIL_DEFAULT_PX;
  return Math.min(LEFT_RAIL_MAX_PX, Math.max(LEFT_RAIL_MIN_PX, n));
}

export function clampRightRailWidth(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : RIGHT_RAIL_DEFAULT_PX;
  return Math.min(RIGHT_RAIL_MAX_PX, Math.max(RIGHT_RAIL_MIN_PX, n));
}

export function clampRailsForViewport(
  viewportWidth: number,
  left: number,
  right: number,
  rightOpen: boolean,
): { left: number; right: number } {
  let leftW = clampLeftRailWidth(left);
  let rightW = rightOpen ? clampRightRailWidth(right) : 0;
  const maxPair = Math.max(0, viewportWidth - CENTER_MIN_PX);
  if (leftW + rightW > maxPair) {
    const excess = leftW + rightW - maxPair;
    const fromRight = Math.min(rightW, excess);
    rightW -= fromRight;
    const fromLeft = excess - fromRight;
    leftW = clampLeftRailWidth(leftW - fromLeft);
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