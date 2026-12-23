// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ElevationAskHaloDrawer } from "../src/renderer/components/ElevationAskHaloDrawer";
import { ElevationHaloPanel } from "../src/renderer/components/ElevationHaloPanel";
import { HaloThinkingPanel } from "../src/renderer/components/HaloThinkingPanel";
import type { ElevationHaloStreamPayload } from "../src/shared/elevation";
import type { ElevationWorkspaceSnapshot } from "../src/elevation/halo-workspace-context";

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

function snapshot(): ElevationWorkspaceSnapshot {
  return {
    view: { area: "engagement", tab: "overview", engagementId: "deal-1" },
    engagementsSummary: [{ id: "deal-1", name: "Example HVAC", stage: "Diligence" }],
    activeEngagement: { id: "deal-1", name: "Example HVAC", stage: "Diligence" },
  };
}

describe("Ask Halo attachments and thinking", () => {
  it("attaches picked files, shows chips, and sends filenames with the Halo request", async () => {
    let captured: { attachments?: { name: string }[] } | null = null;
    const haloRun = vi.fn(async (_id: string, request: { attachments?: { name: string }[] }) => {
      captured = request;
      return { ok: true as const, text: "The example note says Harbor.", provider: "demo", skillId: "custom" as const, draftOnlyEmail: false };
    });
    window.hermesDesk = {
      pickFiles: async () => ({ files: [{ name: "FAKE-note.txt", path: "/tmp/FAKE-note.txt", bytes: 24 }], error: "" }),
      acceptLocalFiles: async (paths: string[]) => ({
        files: paths.map((filePath) => ({ name: filePath.split("/").pop() || "file", path: filePath, bytes: 24 })),
        error: "",
      }),
      elevation: {
        haloSkills: async () => ({ ok: true, data: { skills: [], source: "merged" } }),
        haloRun,
        onHaloStream: () => () => undefined,
      },
    } as never;

    await render(
      <ElevationAskHaloDrawer snapshot={snapshot} engagementId="deal-1" onNavigate={() => undefined} onNotice={() => undefined} />,
    );
    await act(async () => { document.querySelector<HTMLButtonElement>("[aria-label='Ask Halo']")?.click(); });
    await act(async () => { document.querySelector<HTMLButtonElement>("[aria-label='Attach a file']")?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("FAKE-note.txt");
    const input = document.querySelector<HTMLInputElement>("[aria-label='Message Halo']");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "What does this say?");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>(".elevation-ask-halo-compose button[type='submit']")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(haloRun).toHaveBeenCalled();
    expect(captured?.attachments?.map((file) => file.name)).toEqual(["FAKE-note.txt"]);
    expect(document.body.textContent).toContain("FAKE-note.txt");
  });

  it("shows drop-zone feedback and rejects an oversized file with inline error", async () => {
    window.hermesDesk = {
      pathForFile: () => "/tmp/big.txt",
      acceptLocalFiles: async () => ({ files: [], error: "big.txt is too large. Elevate OS reads PDFs up to 12 MB and other attachments up to 4 MB." }),
      elevation: {
        haloSkills: async () => ({ ok: true, data: { skills: [], source: "merged" } }),
        haloRun: async () => ({ ok: false, message: "no" }),
        onHaloStream: () => () => undefined,
      },
    } as never;
    await render(
      <ElevationAskHaloDrawer snapshot={snapshot} engagementId="deal-1" onNavigate={() => undefined} onNotice={() => undefined} />,
    );
    await act(async () => { document.querySelector<HTMLButtonElement>("[aria-label='Ask Halo']")?.click(); });
    const drawer = document.querySelector(".elevation-ask-halo-drawer")!;
    await act(async () => {
      drawer.dispatchEvent(new Event("dragenter", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Drop files to attach them to Halo");
    const file = new File(["x"], "big.txt", { type: "text/plain" });
    Object.defineProperty(file, "size", { value: 5_000_000 });
    await act(async () => {
      const drop = new Event("drop", { bubbles: true }) as Event & { dataTransfer: { files: File[] } };
      Object.defineProperty(drop, "dataTransfer", { value: { files: [file], dropEffect: "copy" } });
      drawer.dispatchEvent(drop);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.querySelector("[role='alert']")?.textContent).toMatch(/too large|4 MB/);
  });

  it("expands Halo is thinking to show streamed steps, reasoning, and the elapsed timer", async () => {
    let emit: ((payload: ElevationHaloStreamPayload) => void) | undefined;
    let finish: ((value: unknown) => void) | undefined;
    let requestId = "";
    window.hermesDesk = {
      elevation: {
        haloSkills: async () => ({ ok: true, data: { skills: [], source: "merged" } }),
        onHaloStream: (listener: (payload: ElevationHaloStreamPayload) => void) => {
          emit = listener;
          return () => undefined;
        },
        haloRun: (_id: string, request: { requestId: string }) => {
          requestId = request.requestId;
          return new Promise((resolve) => { finish = resolve; });
        },
      },
    } as never;
    await render(
      <ElevationAskHaloDrawer snapshot={snapshot} engagementId="deal-1" onNavigate={() => undefined} onNotice={() => undefined} />,
    );
    await act(async () => { document.querySelector<HTMLButtonElement>("[aria-label='Ask Halo']")?.click(); });
    const input = document.querySelector<HTMLInputElement>("[aria-label='Message Halo']");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Summarize this deal");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>(".elevation-ask-halo-compose button[type='submit']")?.click();
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("Halo is thinking");
    expect(document.querySelector("[data-testid='live-elapsed']")).toBeTruthy();
    await act(async () => {
      emit?.({
        requestId,
        text: "",
        startedAt: new Date().toISOString(),
        steps: [{ id: "step-1", label: "Asking Codex", at: new Date().toISOString() }],
        thinking: "Look at the open checklist first.",
      });
    });
    expect(document.body.textContent).toContain("Asking Codex");
    expect(document.body.textContent).toContain("Look at the open checklist first.");
    await act(async () => {
      finish?.({ ok: true, text: "Two checklist items are open.", provider: "Codex", skillId: "custom", draftOnlyEmail: false });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("Two checklist items are open.");
    expect(document.body.textContent).toContain("Halo is thinking");
  });
});

describe("Halo thinking panel", () => {
  it("starts collapsed after a reply and expands to the real steps and thinking text", async () => {
    await render(
      <HaloThinkingPanel
        running={false}
        startedAt="2026-12-23T21:00:00.000Z"
        finishedAt="2026-12-23T21:00:12.000Z"
        steps={[{ id: "step-1", label: "Asking Codex", at: "2026-12-23T21:00:01.000Z" }, { id: "step-2", label: "Reading FAKE-note.txt", at: "2026-12-23T21:00:02.000Z" }]}
        thinking="Need the T12 before mapping add-backs."
      />,
    );
    expect(document.body.textContent).toContain("Halo is thinking");
    expect(document.body.textContent).toContain("Worked for 12s");
    expect(document.body.textContent).not.toContain("Need the T12");
    await act(async () => { document.querySelector<HTMLButtonElement>(".halo-thinking-toggle")?.click(); });
    expect(document.body.textContent).toContain("Asking Codex");
    expect(document.body.textContent).toContain("Reading FAKE-note.txt");
    expect(document.body.textContent).toContain("Need the T12 before mapping add-backs.");
  });

  it("shows the live timer while Halo is running", async () => {
    await render(
      <HaloThinkingPanel
        running
        startedAt={new Date(Date.now() - 12_000).toISOString()}
        steps={[{ id: "step-1", label: "Asking Codex", at: new Date().toISOString() }]}
        thinking=""
        defaultOpen
      />,
    );
    expect(document.body.textContent).toContain("Halo is thinking");
    expect(document.querySelector("[data-testid='live-elapsed']")?.textContent).toMatch(/0:1[12]/);
    expect(document.body.textContent).toContain("Asking Codex");
  });
});

describe("Halo panel thinking", () => {
  it("uses the expandable thinking view while a skill run is in flight", async () => {
    let finish: ((value: unknown) => void) | undefined;
    let emit: ((payload: ElevationHaloStreamPayload) => void) | undefined;
    let requestId = "";
    window.hermesDesk = {
      elevation: {
        haloSkills: async () => ({
          ok: true,
          data: {
            skills: [{ id: "sde-ebitda-review", name: "SDE review", description: "", enabled: true, systemPrompt: "", userPromptTemplate: "", draftOnlyEmail: false }],
            source: "merged",
          },
        }),
        onHaloStream: (listener: (payload: ElevationHaloStreamPayload) => void) => {
          emit = listener;
          return () => undefined;
        },
        haloRun: (_id: string, request: { requestId: string }) => {
          requestId = request.requestId;
          return new Promise((resolve) => { finish = resolve; });
        },
      },
    } as never;
    await render(
      <ElevationHaloPanel
        detail={{
          id: "deal-1", name: "Example HVAC", stage: "Diligence", value: 1, nextStep: "", side: "sell", summary: "",
          clientName: "Owner", updatedAt: null, workspaceId: "ws", contactPhone: "", contactEmail: "", closingDate: null, closingStatus: "", milestones: "",
        }}
        cimSections={[]}
        onApplyCim={() => undefined}
        onNotice={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    await act(async () => { document.querySelector<HTMLButtonElement>(".elevation-halo-chip")?.click(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("Halo is thinking");
    await act(async () => {
      emit?.({
        requestId,
        text: "",
        startedAt: new Date().toISOString(),
        steps: [{ id: "step-1", label: "Checking deal data", at: new Date().toISOString() }],
        thinking: "Compare FY24 EBITDA to the workbook.",
      });
    });
    expect(document.body.textContent).toContain("Checking deal data");
    expect(document.body.textContent).toContain("Compare FY24 EBITDA to the workbook.");
    await act(async () => {
      finish?.({ ok: true, text: "Draft review", provider: "Codex", skillId: "sde-ebitda-review", draftOnlyEmail: false });
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("Halo is thinking");
  });
});
