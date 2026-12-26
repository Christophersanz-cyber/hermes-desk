import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import { defaultHermesBin } from "../src/hermes/paths";
import { accentAllowed, defaultSettings, patchSettings } from "../src/hermes/settings";
import { probeBearer } from "../src/shared/live-link";
import { activeModelText, chooseModel, DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, type ModelAvailability } from "../src/shared/models";
import { connectionFor, emptyLive, emptyProbe, hermesProfileBots, type RegistryTool } from "../src/shared/registry";
import { formatClock, timezoneAllowed } from "../src/shared/time";
import { ACCENT_PRESETS, APP_VERSION } from "../src/shared/types";
import { displayVersion } from "../src/shared/version";
import { piperArgs } from "../src/shared/voice";
import { DEFAULT_CLAUDE_MODEL } from "../src/shared/brain";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const connected: ModelAvailability = {
  claude: true,
  claudeModels: [DEFAULT_CLAUDE_MODEL],
  chatgpt: true,
  chatgptModels: ["chatgpt"],
  grok: false,
  grokModels: [],
  nous: true,
  ollama: true,
  ollamaModels: ["llama3"],
};

describe("settings that apply", () => {
  it("uses one version and the Gradle artifact name", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
    expect(APP_VERSION).toBe("0.16.38");
    const settings = readFileSync(path.join(root, "src/renderer/components/SettingsScreen.tsx"), "utf8");
    expect(settings).toContain("Elevate OS {version}");
    expect(settings).toContain("Brain access");
    expect(settings).toContain("Full access (no prompts)");
    expect(settings).toContain("Sending, deploying, and deleting through Elevate OS tools still need your OK.");
    expect(settings).toContain("boot?.version ?? APP_VERSION");
    expect(settings).not.toContain("update?.current ?? APP_VERSION");
    expect(settings).toContain("boot?.execPath");
    expect(displayVersion("0.9.8", APP_VERSION)).toBe("0.9.8");
    expect(defaultSettings().brainAccess).toBe("full");
    expect(patchSettings(defaultSettings(), { brainAccess: "readonly" }).brainAccess).toBe("readonly");
    expect(readFileSync(path.join(root, "src/main/index.ts"), "utf8")).toContain("runningVersion()");
    expect(readFileSync(path.join(root, "src/main/index.ts"), "utf8")).toContain("app.getVersion()");
    const gradle = readFileSync(path.join(root, "android/app/build.gradle.kts"), "utf8");
    const version = gradle.match(/versionName = "([^"]+)"/)?.[1];
    const workflow = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
    expect(version).toBe("1.4.38");
    expect(gradle).toContain("versionCode = 67");
    expect(gradle).toContain("**/CalendarChatUiTest*");
    // The phone reads version.json (versionName + versionCode). The APK file name is not the version.
    expect(workflow).toContain("version.json");
    expect(workflow).toContain("versionCode");
    expect(workflow).toContain("Android ");
    expect(workflow).not.toContain("MyBot-1.0.7.apk");
    expect(workflow).not.toContain("MyBot-1.0.0.apk");
    expect(workflow).not.toContain("MyBot-1.0.1.apk");
    expect(workflow).not.toContain("MyBot-1.0.2.apk");
  });

  it("keeps America/New_York and shows that clock", () => {
    expect(timezoneAllowed("America/New_York")).toBe(true);
    expect(timezoneAllowed("America/")).toBe(false);
    const next = patchSettings(defaultSettings(), { timezone: "America/New_York" });
    expect(next.timezone).toBe("America/New_York");
    expect(() => patchSettings(defaultSettings(), { timezone: "America/" })).toThrow(/America\/New_York/);
    expect(formatClock("2026-01-15T15:00:00.000Z", "America/New_York", "en-US")).toContain("10:00");
    const css = readFileSync(path.join(root, "src/renderer/styles.css"), "utf8");
    expect(css).toMatch(/\.commit-field \{[^}]*flex-direction: column/);
    expect(css).toContain("width: 100%");
  });

  it("accepts the built-in accents and rejects black on the dark theme", () => {
    for (const preset of ACCENT_PRESETS) {
      if (preset.id === "black") {
        expect(accentAllowed(preset.value, "dark")).toBe(false);
        expect(accentAllowed(preset.value, "light")).toBe(true);
      } else {
        expect(accentAllowed(preset.value, "dark")).toBe(true);
      }
    }
    expect(accentAllowed("#116dd2", "dark")).toBe(true);
    expect(accentAllowed("#000000", "dark")).toBe(false);
    expect(accentAllowed("#5c6370", "dark")).toBe(false);
    expect(() => patchSettings(defaultSettings(), { accent: "#111111" })).toThrow(/dark theme/);
    expect(() => patchSettings(defaultSettings(), { accent: "#5c6370" })).toThrow(/faint/);
  });

  it("connects GitHub, Vercel, Supabase, Resend, Imagination, and Cursor only after a live check", async () => {
    const blank = { profile: "", risks: [] as RegistryTool["risks"], enabled: true, custom: false };
    const tools: RegistryTool[] = [
      { ...blank, id: "github", name: "GitHub", kind: "code" as const, invoke: "http" as const, command: "", endpoint: "https://api.github.com", runnable: false },
      { ...blank, id: "vercel", name: "Vercel", kind: "deploy" as const, invoke: "webview" as const, command: "", endpoint: "https://vercel.com", runnable: true },
      { ...blank, id: "supabase", name: "Supabase", kind: "task" as const, invoke: "webview" as const, command: "", endpoint: "", runnable: true },
      { ...blank, id: "resend", name: "Resend", kind: "mail" as const, invoke: "webview" as const, command: "", endpoint: "", runnable: true },
      { ...blank, id: "imagine", name: "Your Imagination", kind: "task" as const, invoke: "http" as const, command: "", endpoint: "http://127.0.0.1:7860", runnable: true },
      { ...blank, id: "cursor", name: "Cursor", kind: "code" as const, invoke: "cli" as const, command: "cursor-agent", endpoint: "", runnable: true },
    ];
    const probe = { ...emptyProbe(), cursorKey: true, cursorAgentCli: true };
    for (const tool of tools) expect(connectionFor(tool, probe)).toBe("not-connected");
    const live = { ...emptyLive(), github: true, vercel: true, supabase: true, resend: true, imagination: true, cursor: true };
    for (const tool of tools) expect(connectionFor(tool, probe, live)).toBe("connected");
    expect(await probeBearer("https://api.github.com/user", "token", async () => new Response("{}", { status: 200 }))).toBe(true);
    expect(await probeBearer("https://api.github.com/user", "token", async () => new Response("no", { status: 401 }))).toBe(false);
    expect(await probeBearer("https://api.github.com/user", "token", async () => { throw new Error("down"); })).toBe(false);
    expect(await probeBearer("https://api.github.com/user", "  ", async () => new Response("{}", { status: 200 }))).toBe(false);
  });

  it("builds the Windows Hermes path from LOCALAPPDATA", () => {
    const readme = readFileSync(path.join(root, "README.md"), "utf8");
    const source = readFileSync(path.join(root, "src/hermes/paths.ts"), "utf8");
    expect(readme).not.toContain("C:\\Users\\chris\\AppData\\Local\\hermes");
    expect(readme).toContain("%LOCALAPPDATA%\\hermes");
    expect(source).not.toContain("Users\\chris");
    expect(defaultHermesBin({ LOCALAPPDATA: "D:\\Local" }, "win32", "C:\\Users\\chris")).toBe("D:\\Local\\hermes\\bin\\hermes.exe");
  });

  it("uses the fallback order after the route and reports that model", async () => {
    const coding = chooseModel("compile the tests", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, connected, "ollama");
    expect(coding.provider).toBe("claude");
    expect(coding.order).toEqual(["claude", "ollama"]);
    const desk = createDesk({ dataDir: mkdtempSync(path.join(tmpdir(), "settings-apply-")) });
    desk.updateSettings({
      routeTable: { ...DEFAULT_ROUTE_TABLE, quick: { provider: "nous", model: "nous" } },
    });
    const view = await desk.registry(emptyProbe(), emptyLive(), connected);
    expect(view.model).toBe("nous");
    expect(view.label).toBe("Nous");
    expect(view.model).not.toBe(DEFAULT_CLAUDE_MODEL);
    expect(activeModelText(view.label, view.model)).toBe("Nous (nous)");
  });

  it("passes Piper speed and a numeric speaker, and keeps Elevate OS off the Hermes pickers", () => {
    expect(piperArgs("model.onnx", "out.wav", "3", 1.25)).toEqual([
      "--model", "model.onnx",
      "--output_file", "out.wav",
      "--length_scale", "0.80",
      "--speaker", "3",
    ]);
    expect(piperArgs("model.onnx", "out.wav", "Lessac", 1)).toEqual(["--model", "model.onnx", "--output_file", "out.wav"]);
    expect(hermesProfileBots([{ slug: "my-bot" }, { slug: "mail" }]).map((bot) => bot.slug)).toEqual(["mail"]);
  });

  it("persists hidden bot ids and compact sidebar, and keeps honest update and language copy", () => {
    const hidden = patchSettings(defaultSettings(), { hidden: ["space", "front-desk"] });
    expect(hidden.hidden).toEqual(["space", "front-desk"]);
    expect(patchSettings(hidden, { hidden: ["front-desk"] }).hidden).toEqual(["front-desk"]);
    expect(patchSettings(hidden, { hidden: [] }).hidden).toEqual([]);
    const compact = patchSettings(defaultSettings(), { window: { ...defaultSettings().window, compact: true } });
    expect(compact.window.compact).toBe(true);
    const settings = readFileSync(path.join(root, "src/renderer/components/SettingsScreen.tsx"), "utf8");
    expect(settings).toContain("English is the only language in this build.");
    expect(settings).toContain("This is not a switch");
    expect(settings).toContain("There is no device list to manage.");
    expect(settings).not.toContain("Not built. Elevate OS does not import another assistant's memory.");
    expect(settings).not.toContain("Not built. Tool sites keep their own permissions.");
    const panel = readFileSync(path.join(root, "src/renderer/components/UpdatePanel.tsx"), "utf8");
    expect(panel).toContain("Check now looks for a GitHub Release");
    expect(panel).toContain("disabled={view.phase === \"checking\"}");
    const workflow = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
    expect(workflow).toContain("GitHub Release");
    expect(workflow).toContain("retention-days: 1");
  });

  it("does not offer a Hermes computer for Elevate OS and only opens a saved file", () => {
    const data = mkdtempSync(path.join(tmpdir(), "settings-files-"));
    const desk = createDesk({ dataDir: data });
    expect(desk.computer("my-bot").backend).toBe("local");
    expect(() => desk.saveComputer("my-bot", { mode: "container", image: "", cpus: 1, memoryMb: 512, sharedFolder: "" })).toThrow(/this computer/);
    const saved = desk.saveOutput("my-bot", "note.txt", "hello");
    expect(desk.openableFile("my-bot", saved.relativePath)).toMatch(/note\.txt$/);
    expect(() => desk.openableFile("my-bot", "../secret")).toThrow(/not on this computer/);
  });
});
