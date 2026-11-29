# My Bot

Version 0.10.1. The product is My Bot. The git repository stays `hermes-desk`. It is a Windows desktop app for Christopher's Hermes profiles. The side rail tool bots are Cursor, Claude, ChatGPT, Grok, and Your Imagination. Supabase, Vercel, Resend, Tailscale, and Nous open from Settings, in the Dashboards section, in the same signed-in view as before. Clicking the Cursor tile opens https://cursor.com/agents in the middle pane. Open Cursor app stays on the tile menu. Cloud agents stay on that menu and in Settings. A Cursor API key is stored in Windows Credential Manager. Settings, Connectors shows that key as Connected or Not connected after a check against api.cursor.com. With that key, My Bot and every Hermes bot can list cloud agents, read a conversation, watch an agent until it finishes, send a follow-up, launch an agent on a repository, and stop one, using the Cursor v0 agents API. An outgoing email stays in an editable draft until Send or Discard. A question in chat can be answered by clicking an option. Long steps post progress in the chat. Settings, Permissions holds allow and ask rules that are checked before a risky tool runs. Settings, Memory stores facts that every Hermes bot and My Bot see, and those facts can be edited there. A bot can write a page or save a file from chat. Those show in Library, and a page opens in the app. The add menu can start a group chat, and each member answers in that chat. Export setup saves a bot's name, title, description, picture, persona, provider, and model, and it does not save keys. Import creates a new profile from that file. Settings, Usage lists completed turns by provider and by bot from a local log. Token counts appear only when a reply included them. Merging that pull request waits for Approve. If `cursor-agent` is installed, it can also run on this computer. My Bot sits at the top of the rail and routes work to the tools on this computer. Claude Code, Codex, and Grok Build run coding tasks. In the main chat, Claude uses the signed-in Claude Code CLI, ChatGPT uses the signed-in Codex CLI, and Grok uses the signed-in grok CLI (Grok Build) when Use my subscription is on. A reply names the route that answered, such as Claude, your subscription, Claude, API key, or Grok, your subscription. Settings, Tools has a Sign in button beside each toggle. It opens a terminal for claude.cmd auth login, codex.cmd login, or grok.cmd login and shows Signed in, Signed out, or Not installed. On Windows those calls use the .cmd shim from where.exe, through cmd.exe, and do not run the PowerShell shim. A missing Claude or Codex CLI, a signed-out CLI, or a plan limit moves the chat to the next brain in Settings, Tools, Brain fallback (default Claude, ChatGPT, Grok, Nous, Ollama). Only subscriptions and free local brains take over. A paid API key is never used as a fallback; it is used only when you turn Use my subscription off for that brain and pick it. The chat shows a note such as Claude hit its 5-hour limit, resets 3:40 PM. Switched to ChatGPT. A brain that hit its limit rests until its reset time. Hermes bot profiles get the same order in their config.yaml fallback_providers, with paid providers left out. While a bot works, a line under the chat shows what it is doing right now, such as Searching mail…, Reading config.yaml…, or Running: npm test…, with a light sweep across the text. The line comes only from steps the brain reports: Hermes tool events, Claude Code tool calls, and Codex commands, file edits, tool calls, and reasoning headlines. When a brain reports no step, the line says Thinking…. Secrets and environment values are removed from the line. The phone shows the same line, including for a chat started on this computer. The composer has a small usage ring. Hovering it, or tapping it on the phone, shows each plan window's percent used and its reset time. Grok shows grey because Grok Build does not share plan usage. Ollama shows local, no limit. A missing grok CLI is reported as Grok Build is not installed. My Bot does not call xAI without that CLI. The Grok site tile on the rail stays grok.com. Opening My Bot again while the same version is already running brings that window forward. ChatGPT chat stays in its signed-in view. Gmail, Google Calendar, Google Drive, Outlook, Outlook Calendar, OneDrive, GitHub, Vercel, Supabase, and Resend are on Settings, Connectors. Connect signs in and calls that service. They are not on the side rail. The rail keeps chat, code, and task bots, including Your Imagination at 127.0.0.1 port 7860. A connected service stays available to My Bot and the other bots. The composer has a model picker. Auto stays on this computer when a request is private. Each bot has a Private switch that is off until you turn it on. Sending, deploying, deleting, and spending wait for Approve. Service keys are encrypted with the operating system. Settings can add My Bot to Claude Desktop without removing other MCP entries. A phone can reach the same Hermes connection through Tailscale while this computer is on. The My Bot Android app (android/) pairs once over that private address and keeps the connection after drops. The companion listens on a fixed port, 18791. Hermes Agent remains the brain for Hermes profiles. My Bot does not call the xAI HTTP API. Grok in the model picker uses the grok CLI. The round button next to Share is notifications. Opening it, or reading the reply, clears the blue dot, and that stays cleared after a restart. Mark all read is in that panel. Settings, General chooses a bell, a mic, or the My Bot logo for the button. The logo is the default Electron atom, the same mark as the system tray. The window and taskbar keep the My Bot H. A bot's container screen is checked for Xvnc inside the image and shown in the app only when that private socket is there. No VNC port is published. The wave button runs a live voice loop on this computer, and Edge is not used for that loop. A routine can run when a message in that chat contains a phrase, and it can be edited or deleted in the app. A vault entry is encrypted on this computer, with Windows DPAPI on Windows, and the value is never shown in chat. Slack, Teams, and email channels stay Not connected until a sign-in is accepted.

## Install on Windows

1. Download `MyBot-0.10.1-win-x64-setup.exe` from a GitHub release, or `MyBot-0.10.1-win-x64-portable.exe` from the pull request's Windows artifact.
2. The setup file installs for the current user in `%LOCALAPPDATA%\Programs\My Bot` (`MyBot.exe`) and adds Start Menu and Desktop shortcuts named My Bot. Silent `/S` used to reuse the old `%LOCALAPPDATA%\Programs\hermes-desk` path from the same app id; the installer now forces My Bot, copies `MyBot.exe` there if the files landed in hermes-desk, then junctions hermes-desk to My Bot. Extra copies under the profile (including `%USERPROFILE%\My Bot .6`) that still contain `MyBot.exe` or `hermes-desk.exe` are removed, and shortcuts that pointed at those folders are rewritten to `MyBot.exe`. The git clone `C:\Project\hermes-desk` is left alone. Do not launch `release\win-unpacked\MyBot.exe` after a setup install.
3. Double-click it. The first launch creates `%APPDATA%\My Bot\` for window state, drafts, pictures, and this desk's chat history. Portable and installed builds share that folder.
4. If a Hermes gateway is already running, My Bot attaches to it. If it is not, My Bot starts it. It will not start a second gateway.

The portable exe is one file. It does not run `hermes update`. It does not change the `mail` profile's persona, model, or cron jobs. Memory entries and skill files on that profile can be edited in the app.

## How it finds Hermes

On Windows the first launch looks here:

- Program: `%LOCALAPPDATA%\hermes\bin\hermes.exe`
- Home: `%LOCALAPPDATA%\hermes`
- Profiles: `%LOCALAPPDATA%\hermes\profiles\`

`HERMES_BIN` and `HERMES_HOME` override those paths for that launch. Settings can store a different path after that. The desk reads profiles from disk, then uses the Hermes CLI for jobs, model changes, and new profiles.

Chat attaches to the gateway that is already running. Status uses `gateway status` and does not request a ticket.

When `gateway attach` finds nothing listening, the desk runs `hermes gateway status` and, if the gateway is down, `hermes gateway start` once. That only starts the Hermes service already installed on this computer (`hermes gateway install`); it never runs a second gateway. The desk never passes `--start`, `--recover`, `gateway ensure`, `gateway run`, or `hermes update`. If the gateway still does not come up, the chat says the gateway is not running and how to start it.

The websocket speaks `hermes-gateway-v1` on `127.0.0.1` only. The ticket stays in the main process. The window never receives it.

## Ports

Living Office keeps `127.0.0.1:3847` and its companion on `127.0.0.1:8791`. My Bot binds no port of its own unless Settings, Mobile is on. Then the phone companion listens on `127.0.0.1:18791` (the next free port if that one is taken; never 3847 or 8791) and, when Tailscale Serve is off, on this computer's Tailscale address. It answers only loopback and tailnet clients, and every API call needs a paired device token. The gateway socket stays in the main process, on the loopback address Hermes already returned. The renderer dev server, when you are working on the app, uses `127.0.0.1:5180`. The installed app does not.

## Mail profile

`mail` can be opened, read, and pinned. Its persona, description, model, and cron jobs stay view-only. Memory and skill files on that profile can be edited in the app. Disable, rename, and remove stay off for mail so the filing skill is not taken out from under its job. After a filing pass that actually moved mail, Mail chat gets a short plain-language recap such as "Moved 5 emails to Pending from Acme, Contoso, and Dana." That recap is written straight onto the thread from the live CSV under `%USERPROFILE%\Scripts\hermes-mail\logs\run-*.csv`, or from a short cron output summary. Empty, `[SILENT]`, dry-run, skill dumps, PowerShell, and timeout transcripts stay quiet: no chat line and no notification. My Bot does not run `hermes cron edit`; changing the job's `--deliver` target is still a laptop Hermes command. Removing a skill on any other profile moves the folder to `.hermes-desk-trash` inside that profile. It is not deleted.

## Skills

Each bot's Skills tab lists `profiles/<name>/skills/**/SKILL.md`. You can edit `SKILL.md` and helper files, with a markdown preview. Save checks the `name` and `description` frontmatter, writes the file by replace, and keeps the previous text under `.hermes-desk-backups`. Enable and disable go through that profile's `config.yaml` `skills.disabled` list, which is how Hermes itself turns a skill off. The `hermes-agent` skill stays enabled.

## Visual tokens

Colors, type sizes, sidebar and details-pane widths, radii, and motion live in `src/renderer/theme.css`. Component layout in `src/renderer/styles.css` only references those variables, so a side-by-side pass can change the look in one file.

## Develop

```bash
npm install
npm test
npm run lint
npm run build
npm run dist:win
```

`dist:win` writes `release/MyBot-0.10.1-win-x64-setup.exe` and `release/MyBot-0.10.1-win-x64-portable.exe`. The setup build is the one that can install a newer release. A read-only GitHub token, stored in Windows Credential Manager as "My Bot GitHub updates", is what a private release needs.

Each Hermes bot has Memory and Skills in the right pane and in Settings. Memory reads that profile’s `memories/MEMORY.md` and `USER.md`. A change saves a timestamped copy beside the file and edits one entry. Skills lists `skills/`, with search, a markdown preview, and enable or disable. Remove moves the skill folder to `.trash` in the Hermes home. Mail memory and skill files can be edited; mail jobs, persona, and model stay locked. Settings, Memory (shared facts) is sent with every Hermes bot turn, including Mail. Tool bots do not have these pages.

Your name is in `%APPDATA%\My Bot\profile.json`. A profile or bot picture is a 256 pixel PNG or WebP in `%APPDATA%\My Bot\avatars`, and the profile stores that path. Settings, General, Edit profile changes the sidebar and the You bubble. A bot's name and picture stay in My Bot's own appearance store. They are not written into the Hermes mail profile.

Ollama is a tool page on this computer. It opens from Settings, Tools, and from the model picker. It is not on the side rail. It lists local models, can pull one by name, and can run a short test. Choosing Ollama for a Hermes bot is optional, one bot at a time, and points only at `http://127.0.0.1:11434/v1`. The usual providers stay Nous, then ChatGPT.

Mobile is off until Settings, Mobile is turned on. The phone and the laptop both need Tailscale. My Bot publishes the companion with `tailscale serve` and does not use funnel. Scan the pairing code, then install the page as an app. Paired phones are listed there and can be revoked. Device tokens are stored as hashes in `%APPDATA%\My Bot\mobile.json`.

To add a tool, open the + menu or the Add tool row and enter a name and an https address. My Bot fetches the site icon, or you can choose an image. The tool list is stored in `%APPDATA%\My Bot\tools.json`. Right-click a tool to edit it, move it, clear its login, or hide it. Built-in tools come back from Settings, Tools, Restore defaults.

## What this version does not do

- Update check asks GitHub for a release of this repository. If none is visible, Settings says the check is not available.
- It does not show token counts unless `hermes usage --json` returns them. Missing numbers stay missing.
- Stop ends this desk's stream. It does not stop the gateway, and a turn already accepted there can still finish.
- Voice input uses the system speech recognizer when Windows provides one. Otherwise the mic button says it is unavailable.
- Chat history in the desk is the history of this app. Older Hermes sessions are not copied in.
