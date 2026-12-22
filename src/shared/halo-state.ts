export type HaloState = "idle" | "listening" | "thinking" | "speaking";

/** The status line under "Elevate OS" in the rail (and the phone's list header). */
export const HALO_LABEL: Record<HaloState, string> = {
  idle: "Idle",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

/**
 * Which way the halo moves. Listening wins (the mic is open), then speaking (a reply is being
 * read aloud or its text is streaming in), then thinking (a reply is pending and no text has
 * arrived yet). Everything else breathes quietly.
 */
export function haloState(input: { listening?: boolean; speaking?: boolean; working?: boolean; streaming?: string | boolean }): HaloState {
  if (input.listening) return "listening";
  const streaming = typeof input.streaming === "string" ? input.streaming.length > 0 : input.streaming === true;
  if (input.speaking || streaming) return "speaking";
  if (input.working) return "thinking";
  return "idle";
}

/** Size class from halo.md: 56px and up is the full halo, 31 to 55 drops the inner ring, 30 and under is the small ring. */
export function haloSizeClass(size: number): "" | "halo--md" | "halo--sm" {
  if (size >= 56) return "";
  if (size > 30) return "halo--md";
  return "halo--sm";
}
