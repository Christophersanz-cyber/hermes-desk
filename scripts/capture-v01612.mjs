import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = path.join(root, ".capture-v01612");
const home = path.join(base, "hermes");
const data = path.join(base, "desk");
const shots = process.env.HERMES_DESK_SHOTS || "/opt/cursor/artifacts";
const mock = path.join(root, "scripts", "mock-hermes.mjs");
chmodSync(mock, 0o755);

function profile(slug, files) {
  for (const [name, content] of Object.entries(files)) {
    const dest = path.join(home, "profiles", slug, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
}

profile("my-bot", {
  "SOUL.md": "You are the Elevate OS assistant on this capture VM.\n",
  "config.yaml": "model:\n  provider: claude\n",
  "profile.yaml": "description: Orchestrator\ntitle: Orchestrator\n",
});

mkdirSync(path.join(data, "messages"), { recursive: true });
writeFileSync(path.join(data, "messages", "my-bot.json"), JSON.stringify([
  { id: "u1", role: "user", text: "What is on the desk today?", createdAt: "2026-12-22T12:00:00.000Z", parentId: null, attachments: [], reactions: [] },
  { id: "a1", role: "assistant", text: "Demo data only.", createdAt: "2026-12-22T12:00:05.000Z", parentId: "u1", attachments: [], reactions: [] },
], null, 2));

const note = path.join(base, "FAKE-deal-note.md");
const sheet = path.join(base, "FAKE-t12.csv");
writeFileSync(note, "# FAKE deal note\nExample HVAC only. Not a real client file.\n");
writeFileSync(sheet, "period,revenue\nFY24,100\n");

function writeSettings(theme) {
  writeFileSync(path.join(data, "settings.json"), JSON.stringify({
    schema: 3,
    theme,
    themeColors: "cortana",
    themeColorsChosen: true,
    accent: "#3da5ff",
    hermesBin: mock,
    hermesHome: home,
    lastProfile: "my-bot",
    brain: "claude",
    elevationWorkspaceEnabled: true,
    bots: {
      "my-bot": { displayName: "Elevate OS", title: "Orchestrator", avatar: "" },
    },
    tools: { hidden: [], order: [], specs: {} },
    window: { width: 1440, height: 900, x: 40, y: 40, maximized: false, rightOpen: true, leftOpen: true },
    drafts: {},
  }, null, 2));
}

mkdirSync(shots, { recursive: true });

function runCapture(theme) {
  writeSettings(theme);
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
      cwd: root,
      env: {
        ...process.env,
        HERMES_DESK_CAPTURE: "1",
        HERMES_DESK_CAPTURE_ONLY: "v01612",
        HERMES_DESK_ELEVATION_DEMO: "1",
        HERMES_DESK_HALO_DEMO_MS: "3500",
        HERMES_DESK_HALO_SHOT_THEME: theme,
        HERMES_DESK_HALO_NOTE: note,
        HERMES_DESK_HALO_SHEET: sheet,
        HERMES_DESK_DATA: data,
        HERMES_DESK_SHOTS: shots,
        HERMES_DESK_ACCOUNT: "Demo User",
        HERMES_HOME: home,
        HERMES_BIN: mock,
      },
      stdio: "inherit",
    });
    child.on("exit", (code) => (code ? reject(new Error(`capture exited ${code}`)) : resolve()));
  });
}

await runCapture("dark");
await runCapture("light");
