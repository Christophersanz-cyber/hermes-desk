import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = path.join(root, ".capture-v0169");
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
profile("space", {
  "SOUL.md": "Sample bot.\n",
  "config.yaml": "model:\n  provider: claude\n",
  "profile.yaml": "description: Chat\ntitle: Chat\n",
});

mkdirSync(path.join(data, "messages"), { recursive: true });
writeFileSync(path.join(data, "messages", "my-bot.json"), JSON.stringify([
  { id: "u1", role: "user", text: "What is on the desk today?", createdAt: "2026-12-22T12:00:00.000Z", parentId: null, attachments: [], reactions: [] },
  { id: "a1", role: "assistant", text: "Demo data only. Elevation HFC has sample engagements ready in the workspace.", createdAt: "2026-12-22T12:00:05.000Z", parentId: "u1", attachments: [], reactions: [] },
], null, 2));
writeFileSync(path.join(data, "messages", "space.json"), "[]");
writeFileSync(path.join(data, "settings.json"), JSON.stringify({
  schema: 3,
  theme: "dark",
  themeColors: "cortana",
  themeColorsChosen: true,
  accent: "#3da5ff",
  hermesBin: mock,
  hermesHome: home,
  lastProfile: "my-bot",
  brain: "claude",
  elevationWorkspaceEnabled: true,
  elevation: {
    supabaseUrl: "https://rqlvfntrijwxxhufzffi.supabase.co",
    supabaseAnonKey: "demo-anon-key",
    localWorkingFolder: "C:\\Elevation HFC\\Deals",
    haloEngine: "default",
  },
  bots: {
    "my-bot": { displayName: "My Bot", title: "Orchestrator", avatar: "M" },
    space: { displayName: "Space", title: "Chat", avatar: "S" },
  },
  tools: { hidden: [], order: [], specs: {} },
  window: { width: 1440, height: 900, x: 40, y: 40, maximized: false, rightOpen: true, leftOpen: true },
  drafts: {},
}, null, 2));

mkdirSync(shots, { recursive: true });
const child = spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
  cwd: root,
  env: {
    ...process.env,
    HERMES_DESK_CAPTURE: "1",
    HERMES_DESK_CAPTURE_ONLY: "v0169",
    HERMES_DESK_ELEVATION_DEMO: "1",
    HERMES_DESK_DATA: data,
    HERMES_DESK_SHOTS: shots,
    HERMES_DESK_ACCOUNT: "Demo User",
    HERMES_HOME: home,
    HERMES_BIN: mock,
  },
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
