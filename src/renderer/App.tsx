import { useEffect, useState } from "react";
import { filledButtonColors } from "../shared/accent";
import { accentFromSet, cleanThemeColors, paletteFor, resolveTheme } from "../shared/theme-colors";
import { cleanBackdrop } from "../shared/backdrop";
import type { DeskSettings } from "../shared/types";
import { DeskScreen } from "./components/DeskScreen";
import { SettingsScreen } from "./components/SettingsScreen";

export function applyTheme(settings: Pick<DeskSettings, "theme" | "accent" | "themeColors" | "backdrop" | "backdropImage">) {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = resolveTheme(settings.theme, systemDark);
  const colors = cleanThemeColors(settings.themeColors);
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.colors = colors;
  document.documentElement.dataset.backdrop = cleanBackdrop(settings.backdrop);
  if (accentFromSet(colors)) {
    const palette = paletteFor(colors, theme);
    document.documentElement.style.setProperty("--accent", palette.accent);
    document.documentElement.style.setProperty("--accent-fill", palette.accentFill);
    document.documentElement.style.setProperty("--accent-ink", palette.accentInk);
  } else {
    const button = filledButtonColors(settings.accent);
    document.documentElement.style.setProperty("--accent", settings.accent);
    document.documentElement.style.setProperty("--accent-fill", button.fill);
    document.documentElement.style.setProperty("--accent-ink", button.ink);
  }
  if (cleanBackdrop(settings.backdrop) === "custom" && settings.backdropImage) {
    void window.hermesDesk.readBackdrop?.().then((url) => {
      if (url) document.documentElement.style.setProperty("--backdrop-image", `url("${url}")`);
      else document.documentElement.style.removeProperty("--backdrop-image");
    }).catch(() => {
      document.documentElement.style.removeProperty("--backdrop-image");
    });
  } else {
    document.documentElement.style.removeProperty("--backdrop-image");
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
