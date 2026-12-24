/** Atmospheric backgrounds the desk can paint behind the shell. Stored in settings.backdrop. */
export const BACKDROPS = [
  { id: "solid", label: "Clean Solid", hint: "Flat canvas from the colour set", default: true },
  { id: "dusk", label: "Dusk Horizon", hint: "Twilight sky with a warm amber horizon", default: false },
  { id: "coastal", label: "Coastal Mist", hint: "Warm dawn ivory and sand", default: false },
  { id: "aurora", label: "Midnight Aurora", hint: "Deep navy-indigo glow", default: false },
  { id: "custom", label: "Custom Photo", hint: "A picture from this computer, with a frosted overlay", default: false },
] as const;

export type BackdropId = (typeof BACKDROPS)[number]["id"];

const BACKDROP_IDS = new Set<string>(BACKDROPS.map((item) => item.id));
const BACKDROP_IMAGE = /^backdrop\/custom\.(png|jpe?g|webp)$/i;

export function cleanBackdrop(value: unknown): BackdropId {
  return typeof value === "string" && BACKDROP_IDS.has(value) ? (value as BackdropId) : "solid";
}

export function cleanBackdropImage(value: unknown): string {
  return typeof value === "string" && BACKDROP_IMAGE.test(value) ? value.toLowerCase().replace("jpeg", "jpg") : "";
}
