// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ElevationAskHaloDrawer } from "../src/renderer/components/ElevationAskHaloDrawer";
import { ASK_HALO_POSITION_KEY } from "../src/renderer/ask-halo-position";
import type { ElevationWorkspaceSnapshot } from "../src/elevation/halo-workspace-context";

let root: Root | null = null;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  localStorage.clear();
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

function snapshot(): ElevationWorkspaceSnapshot {
  return {
    view: { area: "engagement", tab: "overview", engagementId: "deal-1" },
    engagementsSummary: [{ id: "deal-1", name: "Example HVAC", stage: "Diligence" }],
    activeEngagement: { id: "deal-1", name: "Example HVAC", stage: "Diligence" },
  };
}

function stubDesk() {
  window.hermesDesk = {
    pathForFile: () => "/tmp/FAKE-note.txt",
    acceptLocalFiles: async (paths: string[]) => ({
      files: paths.map((filePath) => ({ name: filePath.split("/").pop() || "file", path: filePath, bytes: 24 })),
      error: "",
    }),
    elevation: {
      haloSkills: async () => ({ ok: true, data: { skills: [], source: "merged" } }),
      haloRun: async () => ({ ok: true, text: "ok", provider: "demo", skillId: "custom", draftOnlyEmail: false }),
      onHaloStream: () => () => undefined,
    },
  } as never;
}

function mockBox(el: HTMLElement, box: { left: number; top: number; width: number; height: number }) {
  Object.defineProperty(el, "offsetWidth", { configurable: true, value: box.width });
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: box.height });
  Object.defineProperty(el, "clientWidth", { configurable: true, value: box.width });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: box.height });
  el.getBoundingClientRect = () => ({
    x: box.left,
    y: box.top,
    left: box.left,
    top: box.top,
    width: box.width,
    height: box.height,
    right: box.left + box.width,
    bottom: box.top + box.height,
    toJSON() { return {}; },
  } as DOMRect);
}

function pointer(type: string, target: EventTarget, init: PointerEventInit) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, ...init }));
}

async function openDrawer() {
  stubDesk();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
  await render(
    <div className="elevation-shell" style={{ position: "relative", width: 1200, height: 800 }}>
      <ElevationAskHaloDrawer snapshot={snapshot} engagementId="deal-1" onNavigate={() => undefined} onNotice={() => undefined} />
    </div>,
  );
  await act(async () => { document.querySelector<HTMLButtonElement>("[aria-label='Ask Halo']")?.click(); });
  const shell = document.querySelector<HTMLElement>(".elevation-shell")!;
  const drawer = document.querySelector<HTMLElement>(".elevation-ask-halo-drawer")!;
  mockBox(shell, { left: 0, top: 0, width: 1200, height: 800 });
  mockBox(drawer, { left: 744, top: 264, width: 440, height: 520 });
  Object.defineProperty(drawer, "offsetParent", { configurable: true, value: shell });
  await act(async () => { window.dispatchEvent(new Event("resize")); });
  return { shell, drawer };
}

describe("Ask Halo drawer dragging", () => {
  it("drags from the header and keeps the drawer inside the viewport", async () => {
    const { drawer } = await openDrawer();
    const head = drawer.querySelector<HTMLElement>(".elevation-ask-halo-head")!;
    await act(async () => {
      pointer("pointerdown", head, { clientX: 780, clientY: 280 });
    });
    expect(drawer.classList.contains("dragging")).toBe(true);
    await act(async () => {
      pointer("pointermove", window, { clientX: 220, clientY: 80 });
    });
    expect(drawer.style.left).toBe("184px");
    expect(drawer.style.top).toBe("64px");
    await act(async () => {
      pointer("pointermove", window, { clientX: -40, clientY: -20 });
    });
    expect(drawer.style.left).toBe("8px");
    expect(drawer.style.top).toBe("8px");
    await act(async () => {
      pointer("pointerup", window, { clientX: -40, clientY: -20 });
    });
    expect(drawer.classList.contains("dragging")).toBe(false);
    expect(JSON.parse(localStorage.getItem(ASK_HALO_POSITION_KEY) || "null")).toEqual({ left: 8, top: 8 });
  });

  it("does not start a drag from Minimize or Close", async () => {
    const { drawer } = await openDrawer();
    const minimize = [...drawer.querySelectorAll("button")].find((button) => button.textContent === "Minimize")!;
    await act(async () => {
      pointer("pointerdown", minimize, { clientX: 1100, clientY: 280 });
      pointer("pointermove", window, { clientX: 200, clientY: 40 });
      pointer("pointerup", window, { clientX: 200, clientY: 40 });
    });
    expect(drawer.classList.contains("dragging")).toBe(false);
    expect(drawer.style.left).toBe("");
    await act(async () => { minimize.click(); });
    expect(drawer.classList.contains("minimized")).toBe(true);
    const close = drawer.querySelector<HTMLButtonElement>("[aria-label='Close Ask Halo']")!;
    await act(async () => { close.click(); });
    expect(document.querySelector(".elevation-ask-halo-drawer")).toBeNull();
    expect(document.querySelector("[aria-label='Ask Halo']")).toBeTruthy();
  });

  it("re-clamps a saved position when the window is resized", async () => {
    localStorage.setItem(ASK_HALO_POSITION_KEY, JSON.stringify({ left: 700, top: 240 }));
    const { shell, drawer } = await openDrawer();
    expect(drawer.style.left).toBe("700px");
    expect(drawer.style.top).toBe("240px");
    mockBox(shell, { left: 0, top: 0, width: 640, height: 480 });
    mockBox(drawer, { left: 700, top: 240, width: 440, height: 520 });
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(drawer.style.left).toBe("192px");
    expect(drawer.style.top).toBe("8px");
    expect(JSON.parse(localStorage.getItem(ASK_HALO_POSITION_KEY) || "null")).toEqual({ left: 192, top: 8 });
  });

  it("keeps file drag-and-drop working after the drawer has been moved", async () => {
    const { drawer } = await openDrawer();
    const head = drawer.querySelector<HTMLElement>(".elevation-ask-halo-head")!;
    await act(async () => {
      pointer("pointerdown", head, { clientX: 780, clientY: 280 });
      pointer("pointermove", window, { clientX: 240, clientY: 90 });
      pointer("pointerup", window, { clientX: 240, clientY: 90 });
    });
    expect(drawer.classList.contains("placed")).toBe(true);
    await act(async () => {
      drawer.dispatchEvent(new Event("dragenter", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Drop files to attach them to Halo");
    const file = new File(["FAKE"], "FAKE-note.txt", { type: "text/plain" });
    await act(async () => {
      const drop = new Event("drop", { bubbles: true }) as Event & { dataTransfer: { files: File[] } };
      Object.defineProperty(drop, "dataTransfer", { value: { files: [file], dropEffect: "copy" } });
      drawer.dispatchEvent(drop);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("FAKE-note.txt");
  });

  it("restores a saved position after remount and resets on header double-click", async () => {
    localStorage.setItem(ASK_HALO_POSITION_KEY, JSON.stringify({ left: 48, top: 36 }));
    const first = await openDrawer();
    expect(first.drawer.style.left).toBe("48px");
    expect(first.drawer.style.top).toBe("36px");
    await act(async () => { root?.unmount(); });
    root = null;
    const second = await openDrawer();
    expect(second.drawer.style.left).toBe("48px");
    const head = second.drawer.querySelector<HTMLElement>(".elevation-ask-halo-head")!;
    await act(async () => {
      head.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(second.drawer.style.left).toBe("");
    expect(localStorage.getItem(ASK_HALO_POSITION_KEY)).toBeNull();
  });
});
