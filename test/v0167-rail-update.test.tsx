// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { settingsUpdatesHash } from "../src/shared/settings-route";
import { blankUpdate, type UpdateView } from "../src/shared/updates";
import { LeftRailFooter } from "../src/renderer/components/LeftRailFooter";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  window.location.hash = "";
  vi.restoreAllMocks();
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); });
}

describe("left rail Halo update icon v0.16.7", () => {
  it("opens Settings → Updates when ready and does not call installUpdate", async () => {
    const ready = { ...blankUpdate("0.16.6", true), phase: "ready" as const, latest: "0.16.7", percent: 100 };
    const installUpdate = vi.fn(async () => true);
    const checkUpdates = vi.fn(async () => ready);
    window.hermesDesk = {
      updateState: async () => ready,
      onUpdate: (listener: (view: UpdateView) => void) => {
        listener(ready);
        return () => undefined;
      },
      installUpdate,
      checkUpdates,
    } as unknown as typeof window.hermesDesk;

    await render(
      <LeftRailFooter
        account={{ schema: 1, displayName: "Christopher", avatar: "" }}
        accountName="Christopher"
        accountOpen={false}
        onToggleAccount={() => undefined}
        onCloseAccount={() => undefined}
        onOpenShortcuts={() => undefined}
      />,
    );
    const button = document.querySelector(".rail-update-btn") as HTMLButtonElement;
    expect(button).toBeTruthy();
    expect(button.getAttribute("aria-label")).toBe("Update available — open Updates");
    await act(async () => { button.click(); });
    expect(window.location.hash).toBe(settingsUpdatesHash());
    expect(installUpdate).not.toHaveBeenCalled();
    expect(button.querySelector(".halo-update-icon-ring")).toBeTruthy();
    expect(button.querySelector(".halo-update-icon-arrow")).toBeTruthy();
  });

  it("spins only the outer Halo ring with a dedicated keyframe", () => {
    const css = readFileSync(path.join(import.meta.dirname, "../src/renderer/styles.css"), "utf8");
    expect(css).toContain(".halo-update-icon-ring");
    expect(css).toContain("@keyframes halo-update-icon-spin");
    expect(css).toContain("animation: halo-update-icon-spin 4s linear infinite");
    expect(css).toContain(".halo-update-icon-arrow");
  });
});
