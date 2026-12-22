import { useEffect, useState } from "react";
import { accentFromSet, cleanThemeColors, paletteFor, resolveTheme } from "../shared/theme-colors";
import type { DeskSettings } from "../shared/types";
import { DeskScreen } from "./components/DeskScreen";
import { SettingsScreen } from "./components/SettingsScreen";

function luminance(hex: string): number {
  const parts = [0, 1, 2].map((index) => {
    const value = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}

export function applyTheme(settings: Pick<DeskSettings, "theme" | "accent" | "themeColors">) {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = resolveTheme(settings.theme, systemDark);
  const colors = cleanThemeColors(settings.themeColors);
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.colors = colors;
  if (accentFromSet(colors)) {
    const palette = paletteFor(colors, theme);
    document.documentElement.style.setProperty("--accent", palette.accent);
    document.documentElement.style.setProperty("--accent-ink", palette.accentInk);
  } else {
    document.documentElement.style.setProperty("--accent", settings.accent);
    const ink = luminance(settings.accent) > 0.45 ? "#10131a" : "#f7f8fb";
    document.documentElement.style.setProperty("--accent-ink", ink);
  }
}

export function App() {
  const [hash, setHash] = useState(window.location.hash);
  const [settings, setSettings] = useState<DeskSettings | null>(null);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    void window.hermesDesk.boot().then((boot) => { document.documentElement.dataset.platform = boot.platform; });
    void window.hermesDesk.getSettings().then(setSettings);
    return window.hermesDesk.onSettings(setSettings);
  }, []);

  useEffect(() => {
    if (!settings) return;
    applyTheme(settings);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme(settings);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [settings]);

  if (!settings) return <div className="empty">Opening Elevate OS…</div>;
  return (
    <>
      <div className="drag-strip" />
      <div className="window-controls">
        <button aria-label="Minimize" onClick={() => void window.hermesDesk.minimize()}>–</button>
        <button aria-label="Maximize" onClick={() => void window.hermesDesk.maximize()}>□</button>
        <button className="close" aria-label="Close" onClick={() => void window.hermesDesk.closeWindow()}>×</button>
      </div>
      <DeskScreen settings={settings} />
      {hash.startsWith("#/settings") && (
        <div className="settings-backdrop" onClick={() => { window.location.hash = ""; }}>
          <SettingsScreen settings={settings} onClose={() => { window.location.hash = ""; }} />
        </div>
      )}
    </>
  );
}
