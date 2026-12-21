import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = path.join(root, ".capture-v0162");
const home = path.join(base, "hermes");
const data = path.join(base, "desk");
const shots = process.env.HERMES_DESK_SHOTS || "/opt/cursor/artifacts";
const mock = path.join(root, "scripts", "mock-hermes.mjs");
chmodSync(mock, 0o755);

mkdirSync(path.join(data, "messages"), { recursive: true });
writeFileSync(path.join(data, "messages", "my-bot.json"), "[]");
writeFileSync(path.join(data, "tasks.json"), JSON.stringify({
  tasks: [{
    id: "capture-task-1",
    title: "events today 2026-12-14",
    tool: "gcalendar",
    status: "done",
    logs: [
      "Calendar brief",
      "• Lender follow-up — Meridian Capital @ 2026-12-14 14:00",
      "• QoE workbook review @ 2026-12-14 16:30",
      "Open https://calendar.google.com/calendar/u/0/r/day/2026/12/14",
    ],
    createdAt: "2026-12-14T13:00:00.000Z",
    finishedAt: "2026-12-14T13:02:00.000Z",
  }],
}, null, 2));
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
  window: {
    width: 1440,
    height: 900,
    maximized: false,
    rightOpen: true,
    leftOpen: true,
    leftRailWidth: 280,
    rightRailWidth: 360,
    rightRailOrder: ["calendar", "tasks", "mail", "notifications"],
  },
}, null, 2));

mkdirSync(shots, { recursive: true });
spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
  cwd: root,
  env: {
    ...process.env,
    HERMES_DESK_CAPTURE: "1",
    HERMES_DESK_CAPTURE_ONLY: "v0162",
    HERMES_DESK_ELEVATION_DEMO: "1",
    HERMES_ELEVATION_DEMO: "1",
    HERMES_DESK_DATA: data,
    HERMES_DESK_SHOTS: shots,
    HERMES_DESK_ACCOUNT: "Christopher",
    HERMES_HOME: home,
    HERMES_BIN: mock,
  },
  stdio: "inherit",
}).on("exit", (code) => process.exit(code ?? 1));