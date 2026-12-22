import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] === "missing" ? "v0168-missing" : "v0168";
const base = path.join(root, mode === "v0168-missing" ? ".capture-v0168-missing" : ".capture-v0168");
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
  "SOUL.md": "You are Elevate OS on this capture VM.\n",
  "config.yaml": "model:\n  provider: claude\n",
  "profile.yaml": "description: Orchestrator\ntitle: Orchestrator\n",
});
profile("space", {
  "SOUL.md": "Sample bot.\n",
  "config.yaml": "model:\n  provider: claude\n",
  "profile.yaml": "description: Chat\ntitle: Chat\n",
});

mkdirSync(path.join(data, "messages"), { recursive: true });
writeFileSync(path.join(data, "messages", "space.json"), "[]");
writeFileSync(path.join(data, "settings.json"), JSON.stringify({
  schema: 3,
  theme: "dark",
  themeColors: "cortana",
  themeColorsChosen: true,
  accent: "#3da5ff",
  hermesBin: mock,
  hermesHome: home,
  lastProfile: "space",
  brain: "claude",
  elevationWorkspaceEnabled: true,
  elevation: {
    supabaseUrl: "https://rqlvfntrijwxxhufzffi.supabase.co",
    supabaseAnonKey: "demo-anon-key",
    localWorkingFolder: "C:\\Elevation HFC\\Deals",
    haloEngine: "default",
  },
  bots: {
    "my-bot": { displayName: "Elevate OS", title: "Orchestrator", avatar: "M" },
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
    HERMES_DESK_CAPTURE_ONLY: mode,
    HERMES_DESK_ELEVATION_DEMO: "1",
    HERMES_DESK_ELEVATION_MISSING_LIBRARY: mode === "v0168-missing" ? "1" : "",
    HERMES_DESK_DATA: data,
    HERMES_DESK_SHOTS: shots,
    HERMES_DESK_ACCOUNT: "Christopher",
    HERMES_HOME: home,
    HERMES_BIN: mock,
  },
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
