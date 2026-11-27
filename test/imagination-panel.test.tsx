// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ToolInfoPane } from "../src/renderer/components/ToolBits";
import type { DeskApi } from "../src/shared/api";
import type { ImaginationStatus } from "../src/shared/imagination";
import type { ToolSpec } from "../src/shared/tools";

const tool: ToolSpec = {
  id: "your-imagination",
  name: "Your Imagination",
  url: "http://127.0.0.1:7860",
  icon: "Y",
  iconData: null,
  hosts: ["127.0.0.1:7860"],
  builtin: true,
  hidden: false,
  pinned: true,
  openAllHttps: false,
};

const idle: ImaginationStatus = {
  appUp: false,
  comfyUp: false,
  busy: false,
  driveMessage: "",
  detail: "Your Imagination is not running.",
  error: "",
  phase: "idle",
  logs: [],
  runtime: "docker",
  container: "Not running",
};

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

describe("imagination panel", () => {
  it("shows starting, a separate drive warning, and a force stop", async () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).toContain(".imagine-panel .text-btn:disabled");
    expect(css).toMatch(/\.imagine-panel \.text-btn:disabled \{[^}]*color: var\(--text\)/);
    let current: ImaginationStatus = idle;
    const stops: boolean[] = [];
    window.hermesDesk = {
      imaginationStatus: async () => current,
      imaginationStart: async () => {
        current = { ...idle, phase: "starting", detail: "Starting Your Imagination." };
        return current;
      },
      imaginationStop: async (force) => {
        stops.push(force === true);
        current = { ...idle, busy: false, detail: "Your Imagination is not running." };
        return current;
      },
    } as DeskApi;
    await render(<ToolInfoPane tool={tool} onClose={() => undefined} onSaved={() => undefined} />);
    expect(document.body.textContent).toContain("Your Imagination is not running.");
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Start")?.click();
    });
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Starting…");
    const warning = "J: is not mounted. Your Imagination needs the media hub at J:\\My Drive\\Comfyui Media Hub.";
    current = {
      ...idle,
      busy: true,
      appUp: true,
      comfyUp: true,
      detail: warning,
      driveMessage: warning,
      error: warning,
      logs: [warning, "Docker computer is healthy."],
      phase: "idle",
      runtime: "docker",
      container: "Healthy",
    };
    (window as Window & { __hermesImaginationPreview?: (next: ImaginationStatus | null) => void }).__hermesImaginationPreview?.(current);
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".imagine-status")?.textContent).toBe("Docker computer is not running.");
    expect(document.querySelector(".imagine-warn")?.textContent).toContain("J: is not mounted");
    expect(document.querySelector(".imagine-error")).toBeNull();
    expect(document.querySelector(".imagine-log")?.textContent).not.toContain("J:");
    expect((document.querySelector(".imagine-panel")?.textContent ?? "").split("J: is not mounted").length - 1).toBe(1);
    expect(document.body.textContent).toContain("Force stop");
    const stop = [...document.querySelectorAll("button")].find((item) => item.textContent === "Stop");
    expect(stop?.hasAttribute("disabled")).toBe(true);
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Force stop")?.click();
    });
    expect(document.body.textContent).toContain("Shut down Your Imagination and ComfyUI even though a job is running?");
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Cancel")?.click();
    });
    expect(stops).toEqual([]);
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Force stop")?.click();
    });
    await act(async () => {
      [...document.querySelectorAll(".modal button")].find((item) => item.textContent === "Force stop")?.click();
    });
    expect(stops).toEqual([true]);
  });
});