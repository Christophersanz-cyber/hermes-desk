export type StageBox = { left: number; top: number; width: number; height: number };
export type ToolBounds = { x: number; y: number; width: number; height: number };

/** Keep the native tile in the chat column so it cannot cover the left rail or flyout. */
export function clampToolBounds(stage: StageBox, railRight: number): ToolBounds {
  const x = Math.max(0, Math.round(Math.max(stage.left, railRight)));
  const y = Math.max(0, Math.round(stage.top));
  const width = Math.max(0, Math.round(stage.left + stage.width - x));
  const height = Math.max(0, Math.round(stage.height));
  return { x, y, width, height };
}
