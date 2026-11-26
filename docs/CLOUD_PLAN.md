# My Bot Cloud: plan

Status: approved by Christopher on 2026-11-26 (build it; Cursor and Claude Code work on it together).
Base branch: `cursor/mybot-cloud` (cut from `cursor/hermes-desk-1cf1`, which holds the app; `main` is only the initial commit).

## 1. Goal

The My Bot phone app (Android, `app.mybot.android`) signs in to a cloud account and chats with Christopher's bots **without the laptop being on**.
The laptop becomes optional: when it is on, it dials out to the cloud and adds the laptop-only abilities (Ollama, ComfyUI, Your Imagination renders, local files, Hermes profiles). When it is off, the phone shows **Laptop offline** for those features and everything else keeps working.

The existing Tailscale pairing (companion server on port 18791) stays as a second, optional way to connect. Cloud is tried first.

## 2. Architecture

```
 Phone app (Android)  ──HTTPS──►  mybot-cloud (Vercel, Next.js, cloud/)  ──►  Claude API (brain)
        │  Supabase Auth (email+password, Google)        │                    fallback: Nous → ChatGPT → Ollama*
        │                                                ▼
        │                                     Supabase Postgres (RLS per user)
        │                                                ▲
        └── optional Tailscale pairing ──► laptop        │  HTTPS long-poll, OUTBOUND only
                                           laptop worker ┘  (in the Electron desktop app)
```
`*` Ollama in the cloud chain only works when the laptop worker is online (it runs the request locally).

- **Hosting:** new Vercel project `mybot-cloud` under Christopher's Vercel account (team to confirm; Elevation's team is `elevation5`), Git-linked to `Christophersanz-cyber/hermes-desk`, **Root Directory = `cloud/`**, Next.js App Router, Node runtime (Fluid compute) for streaming routes. Hobby (free) plan to start.
- **Database/Auth:** a **new Supabase project `mybot-cloud`** on the free tier (do not reuse the Elevation project `cwvkceumvkzszurnwiqj`). Migrations are additive only (no DROP, no destructive ALTER). If the Supabase org has no free project slot left, stop and ask Christopher (a paid project is spend).
- **Brain:** Claude via the Anthropic Messages API, model from env (`BRAIN_MODEL`, default Claude Opus 5.5 model id). Fallback order Claude → Nous → ChatGPT → Ollama (via laptop). **Never xAI.** A provider is only used if its key is set; otherwise it is skipped and shown as Not connected.
- **Laptop link:** the laptop worker makes **outbound** HTTPS calls only (long-poll). No inbound ports, no Tailscale funnel, no public exposure of the laptop. Vercel functions cannot hold websockets, so long-poll (≤25 s per request) is the transport; Supabase Realtime is optional later for the phone's live updates.
- **Secrets:** only in Vercel env vars, Supabase, and the laptop's existing secret store (`src/hermes/secret-box.ts`). Never committed, never logged, never printed.

## 3. Data model (Supabase, schema `public`, all tables RLS-enabled)

All tables: `id uuid pk default gen_random_uuid()`, `created_at timestamptz default now()`.
RLS: every policy is `user_id = auth.uid()` (for `profiles`, `id = auth.uid()`). **No grants to `anon`.** `authenticated` gets select/insert/update on own rows; deletes only where noted. Server-side worker routes use the service role inside Vercel functions only.

| table | columns (besides id, created_at) | notes |
|---|---|---|
| `profiles` | `id uuid pk references auth.users`, `display_name text`, `updated_at` | created by trigger on signup |
| `bots` | `user_id`, `slug text`, `display_name`, `title`, `avatar_url`, `system_prompt text`, `model text null`, `needs_laptop bool default false`, `pinned bool`, `protected bool`, `source text check in ('cloud','laptop')`, `updated_at` | unique (`user_id`,`slug`). Laptop bots are mirrored by the worker. |
| `chats` | `user_id`, `bot_id`, `title`, `updated_at` | one default chat per bot to start |
| `messages` | `user_id`, `chat_id`, `role text check in ('user','assistant','system','tool')`, `text`, `status text check in ('pending','streaming','done','error','stopped')`, `provider text null`, `model text null`, `tokens_in int`, `tokens_out int`, `job_id uuid null`, `client_id text null` | `client_id` makes phone resends idempotent (unique per user) |
| `devices` | `user_id`, `kind text check in ('android','web')`, `label`, `last_seen_at`, `push_token text null` | revoke = set `revoked_at` |
| `laptop_workers` | `user_id`, `label`, `token_hash text`, `capabilities jsonb`, `version text`, `last_seen_at`, `revoked_at` | worker token stored **hashed** (sha256); online = `last_seen_at` < 60 s ago |
| `worker_link_codes` | `user_id`, `code_hash`, `expires_at`, `used_at` | 8-char code, 10-min expiry, single use |
| `jobs` | `user_id`, `worker_id null`, `kind text`, `payload jsonb`, `status text check in ('queued','claimed','running','done','error','cancelled','expired')`, `result jsonb`, `claimed_at`, `finished_at`, `expires_at` | laptop work queue |
| `job_events` | `user_id`, `job_id`, `seq int`, `event jsonb` | streamed output from the laptop, same shape as `ChatEvent` |
| `usage_log` | `user_id`, `provider`, `model`, `tokens_in`, `tokens_out`, `est_cost_usd numeric` | for the spend view |

## 4. Shared API contract (both sides MUST follow; changes go through this file)

Base URL: `https://<mybot-cloud domain>` (env `MYBOT_CLOUD_URL` on clients). JSON, UTF-8. Errors: `{ "error": "plain sentence for the user" }` with a 4xx/5xx status. All times ISO 8601 UTC.

### 4.1 Auth
- Phone/web sign in with **Supabase Auth** directly (public anon key + URL are safe to ship; RLS protects data):
  - email/password: Supabase `signInWithPassword` / `signUp`.
  - Google: Supabase OAuth with PKCE. Android redirect: `app.mybot.android://auth-callback`. Web redirect: `/auth/callback`.
- Every cloud API call from phone/web: `Authorization: Bearer <supabase access_token>`. Refresh with the Supabase refresh token. The server verifies the JWT with Supabase.
- `GET /api/config` (no auth) → `{ "supabaseUrl", "supabaseAnonKey", "googleEnabled": bool, "version" }` so the phone does not hard-code project values.

### 4.2 Phone / web endpoints (user JWT)
These mirror the existing companion server (`src/main/mobile-server.ts`) so the Android client can share models.
- `GET /api/session` → `{ "version", "accountName", "laptop": { "online": bool, "label": string|null, "lastSeenAt": string|null } }`
- `GET /api/bots` → `{ "bots": [ { "slug", "displayName", "title", "avatar", "pinned", "protected", "unread", "needsLaptop", "available": bool } ] }` (`available=false` when `needsLaptop` and laptop offline)
- `GET /api/messages?slug=` → `{ "messages": [ { "id", "role", "text", "createdAt", "status", "approvalState": null, "attachments": [] } ] }`
- `POST /api/chat` body `{ "slug", "text", "clientId" }` → **SSE** (`text/event-stream`), events exactly the desktop `ChatEvent` union:
  `status{text,notice?}`, `delta{text}`, `approval{id,text}`, `tool{name}`, `step{tool,input,result,state}`, `done{text}`, `error{text}`. Format: `event: <type>\ndata: <json>\n\n`.
  If the bot needs the laptop and it is offline: single `error` event with text `Laptop offline`.
- `POST /api/stop` body `{ "slug" }` → `{ "ok": true }`
- `POST /api/approval` body `{ "id", "approve": bool }` → `{ "ok": true }` (forwarded to the laptop job when relevant)
- `GET /api/connectors` → `{ "connectors": [ { "id", "name", "state": "Connected" | "Not connected" } ] }` — only these two labels, ever.
- `POST /api/devices` body `{ "kind": "android", "label" }` → `{ "id" }`; `DELETE /api/devices/:id` revokes (own device only).
- `POST /api/laptop/link-code` → `{ "code": "ABCD-EFGH", "expiresAt" }` (shown in web UI and phone Settings; used by the laptop once).

### 4.3 Laptop worker endpoints (worker token, `Authorization: Worker <token>`)
- `POST /api/worker/link` (no auth) body `{ "code", "label", "version", "capabilities": ["ollama","comfyui","imagination","files","hermes"] }` → `{ "workerId", "token" }`. Code alphabet/format = `PAIRING_ALPHABET` / `formatPairingCode` in `src/shared/mobile.ts`. Rate limit 8/min.
- `POST /api/worker/heartbeat` body `{ "version", "capabilities", "bots": [ {slug, displayName, title, pinned, protected} ] }` → `{ "ok": true }` every 30 s. Updates `last_seen_at` and mirrors laptop bots (`source='laptop'`, `needs_laptop=true`).
- `GET /api/worker/jobs?wait=25` → long-poll; `200 { "job": { "id", "kind", "payload" } }` or `204` on timeout. Claiming is atomic (`update ... where status='queued' returning`).
- `POST /api/worker/jobs/:id/events` body `{ "events": [ChatEvent, ...], "seq": n }` → `{ "ok": true, "cancel": bool }` (`cancel=true` tells the worker to stop).
- `POST /api/worker/jobs/:id/finish` body `{ "status": "done"|"error", "result": {...} }`.
- Job kinds v1: `chat` (`{slug, text, history?}` → run through local desk `streamChat`), `ollama_chat` (`{model, messages}`), `imagination_render` (`{prompt, options}` → result `{ "fileUrl"? , "note" }`), `file_read` (`{path}` limited to allow-listed folders the user picked in desktop Settings). Unknown kind → finish with `error`.
- Revoked or unknown token → `401`; worker then shows **Not connected** and stops polling until relinked.

### 4.4 Limits
- Message text ≤ 20 000 chars (same as companion). Job expiry 10 min. Event batches ≤ 64 KB.

## 5. Phone app login flow (Android)

1. First launch: **Sign in** screen (email + password, **Continue with Google**, Create account). Secondary link: "Pair with laptop over Tailscale" → existing pairing screen.
2. After sign-in: store Supabase session in `SecureStore` (encrypted prefs); register device (`POST /api/devices`).
3. Connection order: **cloud first**; if the cloud is unreachable and a Tailscale pairing exists, use the companion server at 18791; show which link is active in Settings ("Cloud" / "Laptop (Tailscale)").
4. Bots with `available=false` are shown dimmed with the label **Laptop offline**.
5. Settings: account email, Sign out, "Link my laptop" (shows a link code), existing pairing controls, connector list (Connected / Not connected).
6. Offline message queue (existing) keeps working for both links; resend uses `clientId` for idempotency.

## 6. Laptop worker (desktop app)

- New module `src/worker/` (main process), started by `src/main/index.ts` only when the user has linked the laptop.
- Desktop Settings gets a **Cloud** section: cloud URL, "Link with code" field, status **Connected / Not connected**, last heartbeat, Unlink, and the allow-listed folders for `file_read`.
- Token kept in the existing secret store (`src/hermes/secret-box.ts`); never logged.
- Loop: heartbeat 30 s; long-poll jobs; run with existing code (`desk.streamChat`, `src/hermes/ollama.ts`, `imagination-client.ts`); stream events back in batches (≤ 250 ms); honor `cancel`.
- Backoff on network loss (1 s → 60 s with jitter); resumes automatically on wake/reconnect.
- Must not touch Hermes ports 3847/8791, never start a second Hermes gateway, never run `hermes update`, never read or modify the mail profile or Outlook Assistant's files, and the mail profile stays read-only (`protected`).

## 7. Work split and file ownership (to avoid conflicts)

| Owner | Branch | Owns (may edit) | Must not edit |
|---|---|---|---|
| **Cursor cloud agent** | `cursor/mybot-cloud-server` (off `cursor/mybot-cloud`) | everything under `cloud/` (Next.js app, API routes, web UI, Supabase migrations in `cloud/supabase/migrations/`, `cloud/vercel.json`, `cloud/package.json`, `cloud/README.md`, tests under `cloud/`) | anything outside `cloud/` |
| **Claude Code (laptop)** | `claude/mybot-cloud-laptop` (off `cursor/mybot-cloud`) | `src/worker/**` (new), the minimal hook in `src/main/index.ts` + `src/main/preload.ts`, Cloud section in `src/renderer/components/SettingsScreen.tsx`, `src/shared/cloud.ts` (new: TS types of §4), `android/**`, root `package.json` version bump, root lint/test/tsconfig ignores for `cloud/**`, tests under `test/` | anything under `cloud/` |
| Shared | `cursor/mybot-cloud` | `docs/CLOUD_PLAN.md` (this contract). A change needs a note in §10 and both sides updated. | |

- `cloud/` is self-contained (own `package.json`, lockfile, tsconfig, eslint). The root build never compiles `cloud/`; Claude Code adds `cloud/**` to root eslint/vitest/tsconfig excludes.
- Integration: each side opens a PR into `cursor/mybot-cloud`; no merges to `main` until Christopher OKs a release. No force-push, no `reset --hard`, no deletions of existing files.

## 8. Versions

- Cloud: `cloud/package.json` starts at `0.1.0`, bump on each deploy.
- Desktop: `0.9.6` → `0.10.0` when the worker ships.
- Android: `1.0.1` (code 2) → `1.1.0` (versionCode 3) for sign-in; keep the same signing key so it installs over 1.0.1 and keeps the pairing.

## 9. Cost estimate (ESTIMATES, not quotes)

| Item | Plan | Est. monthly |
|---|---|---|
| Vercel | Hobby (free), personal use | $0 |
| Supabase | Free tier (500 MB DB, 50k MAU; pauses after ~7 days idle — the worker heartbeat keeps it active) | $0 |
| Claude API (Opus-class) | pay per token. **Estimate**, assuming Opus-class pricing of about $5 per million input tokens and $25 per million output tokens: a typical message with ~4k tokens of context in and ~600 tokens out ≈ **$0.035**; a long-context message (~20k in / 1k out) ≈ **$0.125**. | 30 messages/day ≈ **$30–$60/mo**; 100/day ≈ **$100–$200/mo**. Prompt caching can cut input cost a lot. |
| Fallbacks (Nous, OpenAI) | only billed if their keys are added and used | $0 unless used |
| Google sign-in | Google Cloud OAuth client | $0 |

Check current Anthropic pricing for the exact model before adding a key. **Adding a paid API key, upgrading Vercel/Supabase, or creating a paid project needs Christopher's yes first.** Until a key is added, the cloud brain shows **Not connected** and the chat route returns a plain error; development uses mocked providers in tests.

A monthly spend cap: set `BRAIN_MONTHLY_CAP_USD` (default 25); the server stops calling paid providers once `usage_log` estimates reach the cap and tells the user.

## 10. Milestones and acceptance checks

**M1 — Cloud skeleton (Cursor).** Next.js app in `cloud/`, `/api/config`, Supabase migration for §3 with RLS, sign-in page (email + Google) with high-contrast UI.
- ✅ `cd cloud && npm ci && npm run lint && npm test && npm run build` pass.
- ✅ A SQL test shows user A cannot read user B's rows; `anon` has no table privileges.

**M2 — Cloud chat (Cursor).** `/api/bots`, `/api/messages`, `/api/chat` SSE with provider chain (Claude → Nous → ChatGPT → Ollama-via-laptop), `/api/stop`, `/api/connectors`, usage log + cap.
- ✅ Unit tests with mocked providers cover fallback order and that xAI is never selectable.
- ✅ With a real key (after Christopher's yes), a web chat streams a reply.

**M3 — Worker endpoints (Cursor) + laptop worker (Claude Code).** §4.3 implemented on both sides.
- ✅ Laptop links with a code, heartbeats; `/api/session` shows `laptop.online=true`; closing the desktop app flips it to `false` within 60 s.
- ✅ A `chat` job for a laptop bot streams back to the phone; `cancel` stops it.
- ✅ No new listening ports on the laptop (`netstat` shows only existing ones); no funnel.

**M4 — Android sign-in (Claude Code).** §5 flow, version 1.1.0.
- ✅ Fresh install: sign in with email, see cloud bots, chat with laptop off.
- ✅ Laptop-only bots show **Laptop offline** when the laptop is off.
- ✅ Existing Tailscale pairing still works; installing over 1.0.1 keeps it.
- ✅ Screenshots reviewed before the APK is shared.

**M5 — Deploy (Cursor, with parent).** Vercel project `mybot-cloud` linked to `cloud/`, env vars set, Supabase migrations applied, production URL smoke-tested. Desktop 0.10.0 and Android 1.1.0 released.

## 11. Env vars (names only; values never committed)

`cloud/`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `BRAIN_MODEL`, `NOUS_API_KEY` (optional), `OPENAI_API_KEY` (optional), `BRAIN_MONTHLY_CAP_USD`, `WORKER_TOKEN_PEPPER`.
Desktop: `MYBOT_CLOUD_URL` default baked in after M5; worker token in secret store.
Android: cloud URL in `BuildConfig`/resources; Supabase URL + anon key fetched from `/api/config`.

## 12. Contract change log
- 2026-11-26: initial version.
