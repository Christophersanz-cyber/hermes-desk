import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.env.HERMES_DESK_SHOTS || "/opt/cursor/artifacts";
const mock = path.join(root, "scripts", "mock-hermes.mjs");
chmodSync(mock, 0o755);

function profile(home, slug, files) {
  for (const [name, content] of Object.entries(files)) {
    const dest = path.join(home, "profiles", slug, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
}

function seed() {
  const base = path.join(root, ".capture-v01638");
  const home = path.join(base, "hermes");
  const data = path.join(base, "desk");
  profile(home, "my-bot", {
    "SOUL.md": "You are Elevate OS on this capture VM.\n",
    "config.yaml": "model:\n  provider: claude\n",
    "profile.yaml": "description: Orchestrator\ntitle: Orchestrator\n",
  });
  profile(home, "space", {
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
    themeColorsMigrated014: true,
    accent: "#116dd2",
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
    window: { width: 1440, height: 980, x: 40, y: 40, maximized: false, rightOpen: true, leftOpen: true },
    drafts: {},
  }, null, 2));
  return { home, data };
}

const { home, data } = seed();
mkdirSync(shots, { recursive: true });
const child = spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
  cwd: root,
  env: {
    ...process.env,
    HERMES_DESK_CAPTURE: "1",
    HERMES_DESK_CAPTURE_ONLY: "v01638",
    HERMES_DESK_ELEVATION_DEMO: "1",
    HERMES_DESK_DATA: data,
    HERMES_DESK_SHOTS: shots,
    HERMES_DESK_ACCOUNT: "Advisor",
    HERMES_HOME: home,
    HERMES_BIN: mock,
  },
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
