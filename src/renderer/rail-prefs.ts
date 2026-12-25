import {
  cleanLeftRailState,
  defaultLeftRailState,
  type LeftRailState,
} from "../shared/rail-layout";

export const LEFT_RAIL_PREFS_KEY = "elevate-os.left-rail";
export const ELEVATION_RAIL_PREFS_KEY = "elevate-os.elevation-rail";

export function readRailPrefs(key: string, fallback: LeftRailState = defaultLeftRailState()): LeftRailState {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...fallback };
    return cleanLeftRailState(JSON.parse(raw), fallback);
  } catch {
    return { ...fallback };
  }
}

export function writeRailPrefs(key: string, state: LeftRailState): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(cleanLeftRailState(state)));
  } catch {
    /* private mode or blocked storage */
  }
}
