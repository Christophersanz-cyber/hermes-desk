import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compositeToolShot } from "./composite-png.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const home = path.join(root, ".capture", "hermes");
const data = path.join(root, ".capture", "desk");
const shots = process.env.HERMES_DESK_SHOTS || path.join(root, ".capture", "shots");
const mock = path.join(root, "scripts", "mock-hermes.mjs");
chmodSync(mock, 0o755);

function profile(slug, files) {
  const dir = path.join(home, "profiles", slug);
  for (const [name, content] of Object.entries(files)) {
    const dest = path.join(dir, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
}

mkdirSync(data, { recursive: true });
profile("default", {
  "SOUL.md": "You are Hermes, the primary profile.\n",
  "config.yaml": "model:\n  provider: nous\n  default: nous-primary\n",
  "profile.yaml": "description: Primary Hermes profile\n",
});
profile("front-desk", {
  "SOUL.md": "You are the front desk. Draft replies. Do not send them.\n",
  "config.yaml": "model:\n  provider: nous\n  default: nous-primary\nskills:\n  disabled: []\n",
  "profile.yaml": "description: Drafts replies for platforms already connected to Hermes.\ntitle: Front desk\n",
  "skills/desk-notes/SKILL.md": "---\nname: desk-notes\ndescription: Notes the front desk can read before it drafts a reply.\n---\n\n# Desk notes\n\nRead the note, then draft. Do not send.\n\n```\nchannel: draft only\n```\n",
  "skills/desk-notes/references/notes.md": "# Sample note\n\nA helper file next to the skill.\n",
});
profile("mail", {
  "SOUL.md": "You file Outlook mail. Do not change this profile from Hermes Desk.\n",
  "config.yaml": "model:\n  provider: nous\n",
  "profile.yaml": "description: Files the Outlook mailboxes.\ntitle: Mail room\n",
  "skills/outlook-filing/SKILL.md": "---\nname: outlook-filing\ndescription: Files Outlook mail on this computer.\n---\n\n# Outlook filing\n\nThis skill is read-only in Hermes Desk.\n",
});

writeFileSync(path.join(data, "settings.json"), JSON.stringify({
  schema: 1,
  theme: "dark",
  accent: "#116dd2",
  hermesBin: mock,
  hermesHome: home,
  pinned: ["front-desk"],
  sections: [{ id: "office", name: "Office", profiles: ["front-desk", "mail"] }],
  bots: {
    "front-desk": { displayName: "Front desk", title: "Drafts replies", avatar: "✉" },
    mail: { displayName: "Mail", title: "Outlook filing", avatar: "✎" },
    default: { displayName: "Hermes", title: "Primary", avatar: "✦" },
  },
  window: { width: 1536, height: 960, x: 40, y: 40, maximized: false, rightOpen: true },
  drafts: {},
}, null, 2));

mkdirSync(path.join(data, "messages"), { recursive: true });
writeFileSync(path.join(data, "messages", "front-desk.json"), JSON.stringify([
  {
    id: "user-1",
    role: "user",
    text: "What should you do with a reply?",
    createdAt: "2026-11-23T15:04:00.000Z",
    parentId: null,
    attachments: [],
    reactions: [],
  },
  {
    id: "assistant-1",
    role: "assistant",
    text: "Draft it and wait.\n\n```\nchannel: draft only\n```\n\nI do not send from this chat.",
    createdAt: "2026-11-23T15:04:12.000Z",
    parentId: "user-1",
    attachments: [],
    reactions: ["✔"],
  },
], null, 2));

mkdirSync(shots, { recursive: true });
const child = spawn(path.join(root, "node_modules", ".bin", "electron"), ["--no-sandbox", "."], {
  cwd: root,
  env: {
    ...process.env,
    HERMES_DESK_CAPTURE: "1",
    HERMES_DESK_DATA: data,
    HERMES_DESK_SHOTS: shots,
    HERMES_DESK_ACCOUNT: "Christopher",
    HERMES_HOME: home,
    HERMES_BIN: mock,
  },
  stdio: "inherit",
});
child.on("exit", (code) => {
  if ((code ?? 1) === 0 && existsSync(path.join(shots, "tool-layer.png"))) compositeToolShot(shots);
  process.exit(code ?? 1);
});
