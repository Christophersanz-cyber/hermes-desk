// Seeds a throwaway data folder with the Hermes chat from the 0.15.4 bug report, then screenshots it.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = path.join(root, ".capture-0154");
const home = path.join(base, "hermes");
const data = path.join(base, "desk");
const shots = process.env.HERMES_DESK_SHOTS || path.join(base, "shots");
const image = process.env.IMAGE || path.join(root, "test", "fixtures", "robot.png");
const claude = process.env.VARIANT === "claude";
const live = process.env.VARIANT === "live";
const mock = path.join(root, "scripts", "mock-hermes.mjs");

function profile(slug, files) {
  for (const [name, content] of Object.entries(files)) {
    const dest = path.join(home, "profiles", slug, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
}
profile("default", { "SOUL.md": "You are Hermes.\n", "config.yaml": "model:\n  provider: openrouter\n  default: stepfun/step-3.7-flash:free\n", "profile.yaml": "description: Chief of staff\ntitle: Chief of staff\n" });
profile("mail", { "SOUL.md": "You file Outlook mail.\n", "config.yaml": "model:\n  provider: nous\n", "profile.yaml": "description: Files Outlook mail\ntitle: Mail\n" });
profile("text-message-manager", { "SOUL.md": "You send texts.\n", "config.yaml": "model:\n  provider: nous\n", "profile.yaml": "description: Texts\ntitle: Texts\n" });
profile("front-desk", { "SOUL.md": "Front desk.\n", "config.yaml": "model:\n  provider: nous\n", "profile.yaml": "description: Front desk\ntitle: Front desk\n" });

mkdirSync(path.join(data, "messages"), { recursive: true });
mkdirSync(path.join(data, "attachments", "default", "replies"), { recursive: true });
const attached = path.join(data, "attachments", "default", "replies", "test_image.png");
copyFileSync(image, attached);

writeFileSync(path.join(data, "settings.json"), JSON.stringify({
  schema: 3, theme: "dark", themeColors: "cortana", themeColorsChosen: true, themeColorsMigrated014: true, accent: "#116dd2",
  hermesBin: mock, hermesHome: home, lastProfile: "default", brain: "claude", useClaudeSubscription: true,
  modelDefault: { mode: "auto", provider: "claude", model: "claude-opus-5-5" },
  chatModels: { default: { mode: claude ? "manual" : "auto", provider: "claude", model: "claude-opus-5-5" } },
  bots: { default: { displayName: "Hermes", title: "Chief of staff", avatar: "H" }, mail: { displayName: "Mail", avatar: "M" }, "text-message-manager": { displayName: "Text Message Manager", avatar: "T" }, "front-desk": { displayName: "Front Desk", avatar: "F" } },
  window: { width: 1280, height: 840, maximized: false, rightOpen: true, leftOpen: true },
  drafts: {},
}, null, 2));

const row = (id, role, text, createdAt, extra = {}) => ({ id, role, text, createdAt, parentId: null, attachments: [], reactions: [], ...extra });
const liveRows = [
  row("l1", "tool", "T3 Code: Waiting for approval.", "2026-12-14T03:27:21.303Z", { step: { tool: "T3 Code", input: "", result: "x", state: "running" } }),
  row("l2", "tool", "GitHub: Running in Tasks.", "2026-12-14T03:27:44.491Z", { step: { tool: "GitHub", input: "", result: "x", state: "running" } }),
  row("l3", "tool", "Mail: Waiting for approval.", "2026-12-14T12:44:38.239Z", { step: { tool: "Mail", input: "", result: "x", state: "running" } }),
  row("l4", "user", "a couple of days ago you generated an image and stored it here: MEDIA:/home/mybot/.hermes/cache/scratch/test_image.png, where can I find it?", new Date(Date.now() - 60000).toISOString()),
  row("l5", "assistant", "The image is attached to this reply. To open it from disk, paste this path into File Explorer's address bar:\n\nC:\\Users\\chris\\AppData\\Roaming\\Elevate OS\\kept-media\\test_image.png", new Date().toISOString(), {
    parentId: "l4", model: "gpt-6.2-sol", modelReason: "This bot's model.",
    attachments: [{ name: "test_image.png", path: attached, bytes: 304909 }],
  }),
];
writeFileSync(path.join(data, "messages", "default.json"), JSON.stringify(live ? liveRows : [
  row("t1", "tool", "Mail: I located Greg’s **“SFWD connect w/Chris and Carlos”** invites in the filing logs, but the approval prompt timed out.", "2026-12-14T13:12:31.320Z", { step: { tool: "Mail", input: "", result: "x", state: "done" } }),
  row("t2", "tool", "Mail: Waiting for approval.", "2026-12-14T13:12:32.000Z", { step: { tool: "Mail", input: "", result: "x", state: "done" } }),
  row("a1", "assistant", "Yes, and I just checked that they're still in place.", "2026-12-14T13:24:12.631Z", { model: "Claude, your subscription", modelReason: "Selected for this chat." }),
  row("t3", "tool", "web_search", "2026-12-15T14:49:50.000Z"),
  row("t4", "tool", "read_file", "2026-12-15T14:49:51.000Z"),
  row("u1", "user", "a couple of days ago you generated an image and stored it here: MEDIA:/home/mybot/.hermes/cache/scratch/test_image.png", "2026-12-15T14:49:35.227Z"),
  row("a2", "assistant", "I found it. That is the gray robot mascot I made on Dec 12, and it is attached below. It had been cleared from the server's scratch folder, so I restored it from the saved copy.", "2026-12-15T14:49:56.491Z", {
    parentId: "u1",
    model: claude ? "Claude, your subscription" : "llama3.2:latest",
    modelReason: claude ? "Selected for this chat." : "Fallback: this bot's model (stepfun/step-3.7-flash:free) could not answer, so Hermes used llama3.2:latest.",
    attachments: [{ name: "test_image.png", path: attached, bytes: 304909 }],
  }),
], null, 2));
writeFileSync(path.join(data, "messages", "text-message-manager.json"), JSON.stringify([
  row("m1", "user", "text Adrian that I am running late", "2026-12-15T14:40:00.000Z"),
  row("m2", "assistant", "✓ **Text sent!** **To:** Adrian Sanz — *I'm running late*", "2026-12-15T14:41:00.000Z"),
], null, 2));
writeFileSync(path.join(data, "messages", "mail.json"), JSON.stringify([row("x1", "assistant", "Moved 3 emails at **9:30 AM ET**, and nothing new needs your eyes.", "2026-12-15T14:31:00.000Z")], null, 2));

mkdirSync(shots, { recursive: true });
const child = spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
  cwd: root,
  env: { ...process.env, HERMES_DESK_CAPTURE: "1", HERMES_DESK_CAPTURE_ONLY: "0154", HERMES_DESK_DATA: data, HERMES_DESK_SHOTS: shots, HERMES_DESK_FILE: claude ? "claude" : live ? "live" : "auto", HERMES_DESK_ACCOUNT: "Christopher", HERMES_HOME: home, HERMES_BIN: mock },
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
