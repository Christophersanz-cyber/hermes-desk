// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { CloudBridge, CloudWorkerStatus } from "../src/shared/cloud";
import { CloudSettings } from "../src/renderer/components/SettingsScreen";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  delete (window as unknown as { myBotCloud?: CloudBridge }).myBotCloud;
});

function bridge(initial: CloudWorkerStatus, calls: string[]): CloudBridge {
  let current = initial;
  return {
    status: async () => current,
    link: async () => { calls.push("link"); current = { ...current, linked: true }; return current; },
    unlink: async () => { calls.push("unlink"); current = { ...current, linked: false, state: "Not connected" }; return current; },
    addFolder: async () => { calls.push("add"); return current; },
    removeFolder: async (folder) => { calls.push(`remove:${folder}`); current = { ...current, folders: current.folders.filter((item) => item !== folder) }; return current; },
    onStatus: () => () => undefined,
  };
}

async function render(status: CloudWorkerStatus, calls: string[] = []) {
  (window as unknown as { myBotCloud?: CloudBridge }).myBotCloud = bridge(status, calls);
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(<CloudSettings />); });
  await act(async () => { await Promise.resolve(); });
}

const base: CloudWorkerStatus = { linked: false, state: "Not connected", url: "", label: "", lastHeartbeatAt: null, folders: [], note: "" };

describe("desktop Cloud settings", () => {
  it("shows Not connected with the link fields before linking", async () => {
    await render(base);
    expect(document.querySelector('[aria-label="Cloud status"]')?.textContent).toBe("Not connected");
    expect(document.querySelector('[aria-label="Link code"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Cloud address"]')).not.toBeNull();
    expect(document.body.textContent).toContain("None yet");
  });

  it("shows Connected, the last heartbeat, Unlink, and the shared folders when linked", async () => {
    const calls: string[] = [];
    await render({ ...base, linked: true, state: "Connected", url: "https://cloud.example.test", label: "Laptop", lastHeartbeatAt: "2026-11-26T12:00:00Z", folders: ["C:\\Shared"] }, calls);
    expect(document.querySelector('[aria-label="Cloud status"]')?.textContent).toBe("Connected");
    expect(document.querySelector('[aria-label="Link code"]')).toBeNull();
    expect(document.body.textContent).toContain("C:\\Shared");
    await act(async () => {
      [...document.querySelectorAll("button")].find((node) => node.textContent === "Remove")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      [...document.querySelectorAll("button")].find((node) => node.textContent === "Unlink")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(calls).toEqual(["remove:C:\\Shared", "unlink"]);
    expect(document.querySelector('[aria-label="Cloud status"]')?.textContent).toBe("Not connected");
  });

  it("uses only the two connection labels", async () => {
    await render({ ...base, linked: true, state: "Not connected", note: "My Bot Cloud could not be reached. Trying again." });
    const label = document.querySelector('[aria-label="Cloud status"]')?.textContent;
    expect(["Connected", "Not connected"]).toContain(label);
    expect(document.body.textContent).not.toMatch(/Online|Offline|Linked|Pending/);
  });
});
