// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ElevationService } from "../src/elevation/service";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { memoryCipher } from "../src/hermes/secret-box";
import { deskBriefDemoCalendarActive, extractHttpsUrls, parseTaskSubItems, tasksToBrief } from "../src/hermes/desk-brief-utils";
import { sampleCalendarForDemo } from "../src/hermes/desk-brief";
import type { TaskRecord } from "../src/hermes/orchestrator-store";
import { Halo } from "../src/renderer/components/Halo";
import {
  DetailModal,
  renderBriefDetailBody,
  TaskDetailBody,
} from "../src/renderer/components/DetailModal";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
  return host;
}

describe("desk-brief v0.16.2", () => {
  it("does not treat demo calendar as active outside demo flags", () => {
    const previous = { ...process.env };
    delete process.env.HERMES_ELEVATION_DEMO;
    delete process.env.HERMES_DESK_ELEVATION_DEMO;
    expect(deskBriefDemoCalendarActive()).toBe(false);
    process.env.HERMES_ELEVATION_DEMO = "1";
    expect(deskBriefDemoCalendarActive()).toBe(true);
    process.env = previous;
  });

  it("keeps full task logs and extracts sub-items plus source URLs", () => {
    const task: TaskRecord = {
      id: "t1",
      title: "events today 2026-12-14",
      tool: "gcalendar",
      status: "done",
      logs: [
        "Fetched calendar",
        "• Q4 lender sync @ 2026-12-14 14:00",
        "See https://calendar.google.com/calendar/u/0/r/day/2026/12/14",
      ],
      createdAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    };
    const brief = tasksToBrief([task])[0]!;
    expect(brief.logs.length).toBe(3);
    expect(brief.sourceUrl).toMatch(/calendar\.google\.com/);
    expect(brief.subItems?.length).toBeGreaterThan(0);
    expect(extractHttpsUrls(task.logs.join("\n")).length).toBeGreaterThan(0);
    expect(parseTaskSubItems(task).some((row) => row.kind === "calendar-event")).toBe(true);
  });

  it("marks demo sample calendar with demo provider", () => {
    expect(sampleCalendarForDemo()[0]?.provider).toBe("google");
    expect(sampleCalendarForDemo().some((event) => event.provider === "outlook")).toBe(true);
  });
});

describe("elevation auth v0.16.2", () => {
  it("verifyMfa reports signedIn, emits auth-changed, and restoreSession recovers rebuilt clients", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elevation-v162-"));
    const events: unknown[] = [];
    let aalLevel: "aal1" | "aal2" = "aal1";
    const client = {
      auth: {
        signInWithPassword: vi.fn(),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockImplementation(async () => ({ data: { currentLevel: aalLevel, nextLevel: "aal2" } })),
          listFactors: vi.fn().mockResolvedValue({ data: { totp: [{ id: "factor-1", status: "verified" }] } }),
          challengeAndVerify: vi.fn().mockImplementation(async () => {
            aalLevel = "aal2";
            return { data: {}, error: null };
          }),
        },
        getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "a2", refresh_token: "r2", user: { id: "u", email: "a@test.com" } } } }),
        signOut: vi.fn().mockResolvedValue({}),
        setSession: vi.fn().mockResolvedValue({ error: null }),
      },
      from: vi.fn(() => ({ select: vi.fn(() => ({ limit: vi.fn().mockResolvedValue({ data: [], error: null }) })) })),
    };
    const service = new ElevationService(
      dir,
      memoryCipher(),
      () => ({ ...defaultElevationWorkspaceConfig(), supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "anon" }),
      {
        pickFiles: async () => [],
        pickFinancialFiles: async () => [],
        readFile: async () => Buffer.from(""),
        gdriveToken: async () => null,
        gdriveSearch: async () => [],
        gdriveDownload: async () => null,
        printHtmlToPdf: async () => undefined,
      },
      undefined,
      (status) => events.push(status),
    );
    (service as unknown as { buildClient: () => typeof client }).buildClient = () => client;
    (service as unknown as { client: typeof client }).client = client;
    (service as unknown as { resolveWorkspaceLink: (id: string) => Promise<string | null> }).resolveWorkspaceLink = async () => "ws-1";
    await service.verifyMfa("123456", "factor-1");
    const status = await service.authStatus();
    expect(status.signedIn).toBe(true);
    expect(status.mfaRequired).toBe(false);
    expect(events.length).toBeGreaterThan(0);
    expect(events.at(-1)).toMatchObject({ signedIn: true });
    (service as unknown as { client: null }).client = null;
    (service as unknown as { clientKey: string }).clientKey = "";
    const restored = await service.authStatus();
    expect(restored.signedIn).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("DetailModal drill-down UI", () => {
  it("renders task sub-cards and supports back navigation controls", () => {
    const task = tasksToBrief([{
      id: "task-1",
      title: "Brief",
      tool: "gcalendar",
      status: "running",
      logs: ["• Standup @ 2026-12-21 09:00"],
      createdAt: new Date().toISOString(),
      finishedAt: null,
    }])[0]!;
    const host = mount(
      <DetailModal title={task.title} onClose={() => undefined} onBack={() => undefined} actions={<button type="button">Go to source</button>}>
        <TaskDetailBody task={task} onDrillSub={() => undefined} />
      </DetailModal>,
    );
    expect(host.querySelector(".detail-subcard")).toBeTruthy();
    expect(host.textContent).toContain("Go to source");
    const body = renderBriefDetailBody({ kind: "task", task });
    const bodyHost = mount(<div>{body}</div>);
    expect(bodyHost.textContent).toContain("gcalendar");
  });
});

describe("Ask Halo animated mark", () => {
  it("renders the Halo ring markup on launcher-sized instances", () => {
    const host = mount(<Halo size={44} color="#3da5ff" state="thinking" />);
    expect(host.querySelector(".halo")).toBeTruthy();
    expect(host.querySelector(".sweep")).toBeTruthy();
    expect(host.querySelector(".halo")?.getAttribute("data-state")).toBe("thinking");
  });
});