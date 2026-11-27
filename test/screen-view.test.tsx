// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComputerPane } from "../src/renderer/components/ComputerPane";
import type { DeskApi } from "../src/shared/api";
import type { ComputerConfig, ComputerStatus, ScreenStatus } from "../src/shared/types";

const { urls } = vi.hoisted(() => ({ urls: [] as string[] }));

vi.mock("@novnc/novnc/core/rfb.js", () => ({
  default: class FakeScreen {
    constructor(_target: HTMLElement, url: string) {
      urls.push(url);
    }
    disconnect(): void {}
  },
}));

const config: ComputerConfig = {
  mode: "container",
  backend: "docker",
  image: "nousresearch/hermes-sandbox:desktop",
  cpus: 2,
  memoryMb: 2048,
  volume: "mybot-research",
  sharedFolder: "",
  protected: false,
};

const status: ComputerStatus = {
  installed: true,
  detail: "Running.",
  installUrl: null,
  state: "running",
  disk: "1MB",
  volume: "mybot-research",
};

const screen: ScreenStatus = {
  available: true,
  detail: "This image has Xvnc on a private socket inside the container. Nothing is published to the network.",
  endpoint: null,
};

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  urls.length = 0;
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

describe("computer screen viewer", () => {
  it("points noVNC at the tokenized URL from the main process", async () => {
    const endpoint = "ws://127.0.0.1:43123/s/session-token-value";
    window.hermesDesk = {
      computer: async () => config,
      computerStatus: async () => status,
      screenStatus: async () => screen,
      openScreen: async () => ({ ...screen, endpoint }),
      closeScreen: async () => undefined,
    } as DeskApi;
    await render(<ComputerPane slug="research" locked={false} />);
    await settle();
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent === "View screen");
    expect(button?.hasAttribute("disabled")).toBe(false);
    await act(async () => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await settle();
    expect(urls).toEqual([endpoint]);
    expect(endpoint).toContain("/s/session-token-value");
  });
});
