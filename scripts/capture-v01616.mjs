import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.env.HERMES_DESK_SHOTS || "/opt/cursor/artifacts";
const mock = path.join(root, "scripts", "mock-hermes.mjs");
chmodSync(mock, 0o755);

const fixtures = path.join(root, ".capture-v01616-files");
mkdirSync(fixtures, { recursive: true });
writeFileSync(path.join(fixtures, "Harborlight_1065.txt"), [
  "Form 1065 U.S. Return of Partnership Income",
  "Name of partnership: Harborlight Manufacturing LLC",
  "Principal business: Light manufacturing",
  "City: Portland, OR",
  "Gross receipts 4200000",
  "Ordinary business income 510000",
  "",
].join("\n"));
writeFileSync(path.join(fixtures, "Elena_Voss_K-1.txt"), [
  "Schedule K-1 (Form 1065)",
  "Partnership: Harborlight Manufacturing LLC",
  "Partner's name: Elena Voss",
  "Partner's identifying number: 000-00-0000",
  "Ownership percentage: 60%",
  "Role: Partner",
  "Mailing address: 100 Harbor Way, Portland, OR 97201",
  "Email: elena.voss@harborlight.example",
  "",
].join("\n"));
writeFileSync(path.join(fixtures, "Harborlight_PL.txt"), [
  "Harborlight Manufacturing LLC",
  "Profit and Loss",
  "Revenue 4200000",
  "COGS 2100000",
  "Net income 480000",
  "",
].join("\n"));

function profile(home, slug, files) {
  for (const [name, content] of Object.entries(files)) {
    const dest = path.join(home, "profiles", slug, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
}

function seed(theme) {
  const base = path.join(root, `.capture-v01616-${theme}`);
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
    theme,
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

function run(theme) {
  const { home, data } = seed(theme);
  mkdirSync(shots, { recursive: true });
  const files = [
    path.join(fixtures, "Harborlight_1065.txt"),
    path.join(fixtures, "Elena_Voss_K-1.txt"),
    path.join(fixtures, "Harborlight_PL.txt"),
  ].join(path.delimiter);
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
      cwd: root,
      env: {
        ...process.env,
        HERMES_DESK_CAPTURE: "1",
        HERMES_DESK_CAPTURE_ONLY: "v01616",
        HERMES_DESK_HALO_SHOT_THEME: theme,
        HERMES_DESK_ELEVATION_DEMO: "1",
        HERMES_DESK_DEAL_CAPTURE_FILES: files,
        HERMES_DESK_DATA: data,
        HERMES_DESK_SHOTS: shots,
        HERMES_DESK_ACCOUNT: "Advisor",
        HERMES_HOME: home,
        HERMES_BIN: mock,
      },
      stdio: "inherit",
    });
    child.on("exit", (code) => (code ? reject(new Error(`capture ${theme} exited ${code}`)) : resolve()));

  });
}

const themes = process.env.HERMES_DESK_CAPTURE_THEME ? [process.env.HERMES_DESK_CAPTURE_THEME] : ["dark", "light"];
for (const theme of themes) {
  await run(theme);
  for (const name of [`deal-builder-${theme}.png`, `deal-builder-summary-${theme}.png`, `engagements-archived-${theme}.png`, `engagement-delete-${theme}.png`]) {
    if (!existsSync(path.join(shots, name))) throw new Error(`Missing screenshot ${name}`);
  }
}
