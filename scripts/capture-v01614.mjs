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

function seed(theme) {
  const base = path.join(root, `.capture-v01614-${theme}`);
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
  const now = new Date().toISOString();
  writeFileSync(path.join(data, "messages", "space.json"), JSON.stringify([
    { id: "u1", role: "user", text: "Summarize the sample pipeline.", createdAt: now, parentId: null, attachments: [], reactions: [] },
    { id: "a1", role: "assistant", text: "Three sample deals are in diligence. No client names are stored in this capture.", createdAt: now, parentId: "u1", attachments: [], reactions: [] },
  ], null, 2));
  writeFileSync(path.join(data, "pages.json"), JSON.stringify({
    pages: [{
      id: "page-desk-snapshot",
      slug: "space",
      title: "Desk snapshot",
      body: "Sample figures only.",
      createdAt: now,
      updatedAt: now,
      document: {
        title: "Desk snapshot",
        sections: [
          { type: "stat", label: "Open deals", value: "3", hint: "Sample count, updated just now" },
          { type: "markdown", body: "These figures are invented for the contrast capture." },
        ],
      },
    }],
  }, null, 2));
  writeFileSync(path.join(data, "library.json"), JSON.stringify({
    entries: [{
      id: "lib-desk-snapshot",
      slug: "space",
      name: "Desk snapshot",
      kind: "page",
      createdAt: now,
      pageId: "page-desk-snapshot",
      relativePath: "",
    }],
  }, null, 2));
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
    bots: {
      "my-bot": { displayName: "Elevate OS", title: "Orchestrator", avatar: "M" },
      space: { displayName: "Space", title: "Chat", avatar: "S" },
    },
    tools: { hidden: [], order: [], specs: {} },
    window: { width: 1440, height: 900, x: 40, y: 40, maximized: false, rightOpen: true, leftOpen: true },
    drafts: {},
  }, null, 2));
  return { home, data };
}

function run(theme, demo, shotSet) {
  const { home, data } = seed(theme);
  mkdirSync(shots, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
      cwd: root,
      env: {
        ...process.env,
        HERMES_DESK_CAPTURE: "1",
        HERMES_DESK_CAPTURE_ONLY: "v01614",
        HERMES_DESK_HALO_SHOT_THEME: theme,
        HERMES_DESK_SHOT_SET: shotSet,
        HERMES_DESK_ELEVATION_DEMO: demo ? "1" : "",
        HERMES_DESK_DATA: data,
        HERMES_DESK_SHOTS: shots,
        HERMES_DESK_ACCOUNT: "Advisor",
        HERMES_HOME: home,
        HERMES_BIN: mock,
      },
      stdio: "inherit",
    });
    child.on("exit", (code) => (code ? reject(new Error(`capture ${theme} ${shotSet} exited ${code}`)) : resolve()));
  });
}

for (const theme of ["dark", "light"]) {
  await run(theme, false, "signin");
  await run(theme, true, "status");
}
