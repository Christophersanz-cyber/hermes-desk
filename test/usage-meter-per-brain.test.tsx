// @vitest-environment happy-dom
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { DeskApi, UsageMeterView } from "../src/shared/api";
import { UsageMeter } from "../src/renderer/components/UsageMeter";
import { createDesk } from "../src/hermes/service";
import { UsageMeterService } from "../src/hermes/usage-meter";
import type { BrainId } from "../src/shared/brain";
import type { MeterSnapshot } from "../src/shared/usage-meter";
import type { ModelAvailability } from "../src/shared/models";

const NOW = Date.now();
const claudeReading: MeterSnapshot = {
  brain: "claude",
  state: "ok",
  windows: [{ label: "5-hour", usedPercent: 62, resetsAt: NOW + 40 * 60_000 }],
  source: "Claude Code",
  fetchedAt: NOW,
};
const models: ModelAvailability = {
  claude: true, claudeModels: ["claude-opus-4-6"], chatgpt: true, chatgptModels: ["chatgpt"],
  grok: true, grokModels: ["grok"], nous: false, ollama: false, ollamaModels: [],
};

function deskWithMeter() {
  const data = mkdtempSync(path.join(tmpdir(), "mybot-meter-"));
  const usageMeter = new UsageMeterService({ now: () => NOW, readRollout: () => null });
  usageMeter.observe(claudeReading);
  const desk = createDesk({
    dataDir: data,
    env: { HERMES_HOME: path.join(data, "missing-hermes") },
    modelAvailability: async () => models,
    readKey: async () => null,
    readOpenAIKey: async () => null,
    usageMeter,
    runCli: async () => ({ code: null, stdout: "", stderr: "", missing: true }),
  });
  return { desk, usageMeter };
}

describe("each brain's meter shows its own reading (laptop side)", () => {
  it("ChatGPT and Grok Build never get Claude's numbers", async () => {
    const { desk } = deskWithMeter();
    desk.updateSettings({ chatModels: { "my-bot": { mode: "manual", provider: "claude", model: "claude-opus-4-6" } } });
    expect((await desk.usageMeter("my-bot")).snapshot.windows[0]?.usedPercent).toBe(62);

    desk.updateSettings({ chatModels: { "my-bot": { mode: "manual", provider: "chatgpt", model: "chatgpt" } } });
    const chatgpt = await desk.usageMeter("my-bot");
    expect(chatgpt.brain).toBe("chatgpt");
    expect(chatgpt.snapshot.brain).toBe("chatgpt");
    expect(chatgpt.snapshot.windows).toEqual([]);
    expect(chatgpt.snapshot.state).toBe("unknown");

    desk.updateSettings({ chatModels: { "my-bot": { mode: "manual", provider: "grok", model: "grok" } } });
    const grok = await desk.usageMeter("my-bot");
    expect(grok.brain).toBe("grok");
    expect(grok.snapshot.brain).toBe("grok");
    expect(grok.snapshot.windows).toEqual([]);
    expect(grok.snapshot.note).toMatch(/does not share plan usage/);
  });
});

let root: Root | null = null;
afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  document.body.innerHTML = "";
  delete (window as { hermesDesk?: unknown }).hermesDesk;
});

describe("each brain's meter shows its own reading (chat bar)", () => {
  it("switching the model to ChatGPT or Grok Build drops Claude's numbers right away", async () => {
    let brain: BrainId = "claude";
    let push: ((snapshot: MeterSnapshot) => void) | null = null;
    const reading = (b: BrainId): MeterSnapshot => (b === "claude"
      ? claudeReading
      : { brain: b, state: "unknown", windows: [], source: b === "grok" ? "Grok Build" : "Codex", fetchedAt: 0, note: b === "grok" ? "Grok Build does not share plan usage with other apps." : "Codex has not reported plan usage yet." });
    (window as unknown as { hermesDesk: Partial<DeskApi> }).hermesDesk = {
      usageMeter: async (): Promise<UsageMeterView> => ({ brain, snapshot: reading(brain), cooldownUntil: null }),
      onUsageMeter: (listener) => { push = listener; return () => { push = null; }; },
    };
    document.body.innerHTML = `<div id="root"></div>`;
    root = createRoot(document.getElementById("root")!);
    const show = async (key: string) => { await act(async () => { root?.render(<UsageMeter slug="my-bot" brainKey={key} />); }); };
    const label = () => document.querySelector(".usage-meter-btn")?.getAttribute("aria-label") ?? "";

    await show("manual:claude");
    expect(label()).toContain("Claude");
    expect(label()).toContain("62% used");

    brain = "chatgpt";
    await show("manual:chatgpt");
    expect(label()).toContain("ChatGPT");
    expect(label()).toContain("No usage data");
    expect(label()).not.toContain("62%");
    expect(document.querySelector("svg.usage-ring")?.getAttribute("data-state")).toBe("unknown");

    // A Claude update arriving later must not take over the ChatGPT ring.
    await act(async () => { push?.({ ...claudeReading, windows: [{ label: "5-hour", usedPercent: 80, resetsAt: NOW + 60_000 }] }); });
    expect(label()).not.toContain("Claude");
    expect(label()).not.toContain("80%");

    brain = "grok";
    await show("manual:grok");
    expect(label()).toContain("Grok");
    expect(label()).toContain("No usage data");
    expect(label()).toContain("does not share plan usage");
    expect(label()).not.toContain("62%");
  });

  it("ignores a reading filed under a different brain than the chat follows", async () => {
    (window as unknown as { hermesDesk: Partial<DeskApi> }).hermesDesk = {
      usageMeter: async (): Promise<UsageMeterView> => ({ brain: "grok", snapshot: claudeReading, cooldownUntil: null }),
    };
    document.body.innerHTML = `<div id="root"></div>`;
    root = createRoot(document.getElementById("root")!);
    await act(async () => { root?.render(<UsageMeter slug="my-bot" brainKey="manual:grok" />); });
    const label = document.querySelector(".usage-meter-btn")?.getAttribute("aria-label") ?? "";
    expect(label).toBe("Plan usage: No usage data");
  });
});
