import { autoUpdater } from "electron-updater";
import { notesLine, redactSecret, UPDATE_OWNER, UPDATE_REPO, type FeedEvent } from "../shared/updates";
import type { UpdateFeed } from "./update-controller";

export function attachFeed(apply: (event: FeedEvent) => void, tokenOf: () => string | null, onBeforeQuitForUpdate?: () => void): UpdateFeed {
  const write = (value: unknown) => {
    const line = redactSecret(typeof value === "string" ? value : JSON.stringify(value ?? ""), tokenOf());
    if (!line || line === "undefined") return;
    console.info(line);
  };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = { info: write, warn: write, error: write, debug: write };
  autoUpdater.on("update-available", (info) => {
    apply({ type: "available", latest: info.version, notes: notesLine(info.releaseNotes) });
  });
  autoUpdater.on("download-progress", (progress) => {
    apply({ type: "progress", percent: progress.percent });
  });
  autoUpdater.on("update-downloaded", (info) => {
    apply({ type: "ready", latest: info.version, notes: notesLine(info.releaseNotes) });
  });
  autoUpdater.on("update-not-available", () => apply({ type: "current" }));
  autoUpdater.on("error", (error: Error) => {
    apply({ type: "failed", detail: error?.message || "The check did not finish." });
  });
  (autoUpdater as unknown as { on: (event: string, listener: () => void) => void }).on("before-quit-for-update", () => {
    onBeforeQuitForUpdate?.();
  });
  return {
    configure(token) {
      autoUpdater.setFeedURL({
        provider: "github",
        owner: UPDATE_OWNER,
        repo: UPDATE_REPO,
        private: false,
        ...(token ? { token } : {}),
      });
    },
    async check() {
      await autoUpdater.checkForUpdates();
    },
    install() {
      autoUpdater.quitAndInstall(true, true);
    },
  };
}
