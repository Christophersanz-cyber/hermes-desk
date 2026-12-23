export type AskHaloPosition = { left: number; top: number };
export type AskHaloSize = { width: number; height: number };
export type AskHaloBounds = { width: number; height: number };

export const ASK_HALO_POSITION_KEY = "elevate-os.ask-halo.position";
export const ASK_HALO_MARGIN = 8;
export const ASK_HALO_DRAG_THRESHOLD = 3;

export function clampAskHaloPosition(
  position: AskHaloPosition,
  size: AskHaloSize,
  bounds: AskHaloBounds,
  margin = ASK_HALO_MARGIN,
): AskHaloPosition {
  const width = Math.max(0, size.width);
  const height = Math.max(0, size.height);
  const maxLeft = Math.max(margin, bounds.width - width - margin);
  const maxTop = Math.max(margin, bounds.height - height - margin);
  return {
    left: Math.min(Math.max(position.left, margin), maxLeft),
    top: Math.min(Math.max(position.top, margin), maxTop),
  };
}

export function parseAskHaloPosition(raw: string | null): AskHaloPosition | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { left?: unknown; top?: unknown };
    if (typeof value.left !== "number" || typeof value.top !== "number") return null;
    if (!Number.isFinite(value.left) || !Number.isFinite(value.top)) return null;
    return { left: value.left, top: value.top };
  } catch {
    return null;
  }
}

export function readAskHaloPosition(storage: Pick<Storage, "getItem"> | null = safeStorage()): AskHaloPosition | null {
  if (!storage) return null;
  try {
    return parseAskHaloPosition(storage.getItem(ASK_HALO_POSITION_KEY));
  } catch {
    return null;
  }
}

export function writeAskHaloPosition(
  position: AskHaloPosition,
  storage: Pick<Storage, "setItem"> | null = safeStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(ASK_HALO_POSITION_KEY, JSON.stringify(position));
  } catch {
    /* Ignore quota or private-mode failures; the drawer still moves for this session. */
  }
}

export function clearAskHaloPosition(storage: Pick<Storage, "removeItem"> | null = safeStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(ASK_HALO_POSITION_KEY);
  } catch {
    /* Ignore storage failures. */
  }
}

export function isAskHaloDragBlocked(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("button, a, input, textarea, select, [role='button']"));
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
