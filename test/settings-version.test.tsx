// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { SettingsScreen } from "../src/renderer/components/SettingsScreen";
import type { DeskApi } from "../src/shared/api";
import { APP_VERSION } from "../src/shared/types";
import { displayVersion } from "../src/shared/version";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

describe("Settings shows the running binary version", () => {
  it("prefers Electron's stamped version over a dummy fallback", () => {
    expect(displayVersion("0.9.7", "0.9.4")).toBe("0.9.7");
    expect(displayVersion("0.0.0", "0.9.7")).toBe("0.9.7");
    expect(displayVersion("  ", "0.9.7")).toBe("0.9.7");
    expect(displayVersion(undefined, "0.9.7")).toBe("0.9.7");
  });

  it("prints Elevate OS APP_VERSION from boot, not a stale 0.9.4 string", async () => {
    window.hermesDesk = {
      boot: async () => ({
        version: APP_VERSION,
        platform: "win32",
        hardwareAcceleration: true,
        capture: false,
        accountName: "Christopher",
        hostname: "desk",
        execPath: "C:\\Users\\chris\\AppData\\Local\\Programs\\My Bot\\MyBot.exe",
        packaged: true,
      }),
      getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
      connections: async () => ({
        reachable: false,
        hermesVersion: null,
        nousAuth: "not-reported",
        chatgptAuth: "not-reported",
        bots: [],
      }),
    } as DeskApi;
    await render(<SettingsScreen settings={defaultSettings()} />);
    expect(document.body.textContent).toContain(`Elevate OS ${APP_VERSION}`);
    expect(document.body.textContent).toContain("C:\\Users\\chris\\AppData\\Local\\Programs\\My Bot\\MyBot.exe");
    expect(document.body.textContent).not.toContain("0.9.4");
    expect(APP_VERSION).toBe("0.16.39");

  });
});
