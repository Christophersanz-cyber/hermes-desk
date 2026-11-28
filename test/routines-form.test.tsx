// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { InfoPane } from "../src/renderer/components/InfoPane";
import type { DeskApi } from "../src/shared/api";
import type { BotSummary } from "../src/shared/types";

const bot: BotSummary = {
  slug: "front-desk",
  displayName: "Front desk",
  title: "Desk",
  description: "",
  avatar: "F",
  protected: false,
  pinned: false,
  hidden: false,
  sectionId: null,
  preview: "",
  previewAt: null,
  unread: 0,
  model: "hermes",
  provider: "nous",
  directory: "/tmp/front-desk",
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

describe("Activity routine form", () => {
  it("stacks Create routine fields so the button and helper copy are not clipped", async () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).toMatch(/\.routine-form \{[^}]*flex-direction: column/);
    expect(css).toMatch(/\.routine-form \.text-btn \{[^}]*white-space: nowrap/);
    window.hermesDesk = {
      cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
      routines: async () => [],
      updateSettings: async (patch) => ({ ...defaultSettings(), ...patch }),
      previewFile: async () => null,
    } as DeskApi;
    await render(
      <InfoPane
        bot={bot}
        settings={defaultSettings()}
        messages={[]}
        tab="activity"
        onTab={() => undefined}
        onChanged={() => undefined}
        onClose={() => undefined}
        onOpenPage={() => undefined}
      />,
    );
    const form = document.querySelector('[aria-label="Create routine"]');
    expect(form?.className).toContain("routine-form");
    expect(form?.className).not.toContain("card-row");
    expect(form?.textContent).toContain("Create routine");
    expect(form?.textContent).toContain("Hermes keeps this schedule");
    expect(form?.textContent).not.toMatch(/Create$/);
    expect(document.querySelector('[aria-label="Event routines"] .routine-form')?.textContent).toContain("Add routine");
  });
});
