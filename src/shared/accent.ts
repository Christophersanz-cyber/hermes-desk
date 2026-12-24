const HEX = /^#[0-9a-fA-F]{6}$/;

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
}

function luminance(hex: string): number {
  const parts = [0, 1, 2].map((index) => {
    const value = channel(hex, index);
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}

export function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function accentAllowed(hex: string, theme: "dark" | "light" | "system" = "dark"): boolean {
  if (!HEX.test(hex)) return false;
  const value = hex.toLowerCase();
  const ink = luminance(hex) > 0.45 ? "#10131a" : "#f7f8fb";
  if (contrast(hex, ink) < 4.5) return false;
  const black = value === "#000000" || value === "#111111";
  if (black) return theme === "light";
  return contrast(hex, "#0e1014") >= 3.5;
}

function darken(hex: string, factor: number): string {
  return `#${[0, 1, 2].map((index) => {
    const value = Math.max(0, Math.round(Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) * factor));
    return value.toString(16).padStart(2, "0");
  }).join("")}`;
}

/** Filled primary buttons: white (or dark) ink, and a deeper fill when the accent is too light for 7:1. */
export function filledButtonColors(accent: string): { fill: string; ink: string } {
  const value = HEX.test(accent) ? accent.toLowerCase() : "#116dd2";
  if (contrast("#ffffff", value) >= 7) return { fill: value, ink: "#ffffff" };
  if (contrast("#10131a", value) >= 7) return { fill: value, ink: "#10131a" };
  let fill = value;
  for (let step = 0; step < 24 && contrast("#ffffff", fill) < 7; step += 1) fill = darken(fill, 0.94);
  return { fill, ink: "#ffffff" };
}
