/** How close to the newest message still counts as the bottom of the chat. */
export const BOTTOM_SLOP_PX = 80;

export function isNearBottom(scrollTop: number, scrollHeight: number, clientHeight: number, slop = BOTTOM_SLOP_PX): boolean {
  // No layout yet. Treat that as the bottom so the jump button does not flash on open.
  if (clientHeight <= 0) return true;
  return scrollHeight - scrollTop - clientHeight <= slop;
}

export function unseenCount(previous: ReadonlySet<string>, ids: readonly string[]): number {
  let count = 0;
  for (const id of ids) if (id && !previous.has(id)) count += 1;
  return count;
}

/**
 * True when the open transcript was swapped: cleared, or every id is new.
 * A single new reply is not a swap, so reading older messages stays put.
 */
export function historyReplaced(previous: ReadonlySet<string>, ids: readonly string[]): boolean {
  if (previous.size === 0) return false;
  if (ids.length === 0) return true;
  for (const id of ids) if (previous.has(id)) return false;
  return true;
}

export function planFollow(input: {
  switched: boolean;
  replaced: boolean;
  stick: boolean;
  arrived: number;
  fresh: number;
}): { stick: boolean; away: boolean; fresh: number; scroll: boolean } {
  if (input.switched || input.replaced || input.stick) {
    return { stick: true, away: false, fresh: 0, scroll: true };
  }
  return {
    stick: false,
    away: true,
    fresh: input.arrived > 0 ? input.fresh + input.arrived : input.fresh,
    scroll: false,
  };
}
