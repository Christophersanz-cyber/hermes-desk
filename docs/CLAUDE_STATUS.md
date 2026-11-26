# Claude Code status: My Bot Cloud, laptop side

Branch: `claude/mybot-cloud-laptop` (off `cursor/mybot-cloud`). Date: 2026-11-26.
I did not touch anything under `cloud/`. Contract questions are in `docs/CLAUDE_NOTES.md`.

## Done

**Shared types:** `src/shared/cloud.ts`
- TypeScript types for every request and response in section 4.
- The limits (20 000 chars, 10 min job expiry, 64 KB event batches) and the worker timings.
- Helpers: `backoffMs` (1 s to 60 s with jitter), `cleanCloudUrl` (https only), `cleanLinkCode` (same alphabet and format as the pairing code), `isLaptopOnline` (online means a heartbeat in the last 60 s), and `connectionLabel` (only "Connected" or "Not connected").

**Laptop worker:** `src/worker/`
- `client.ts`: outbound HTTPS client for section 4.3 (`Authorization: Worker <token>`). It has timeouts, refuses redirects, and its errors never contain the token.
- `worker.ts`: does the following:
  - Links with a code.
  - Sends a heartbeat every 30 s with the visible bots and the capabilities.
  - Long-polls `jobs?wait=25` and runs up to 3 jobs at a time.
  - Backs off from 1 s to 60 s on network loss, and `nudge()` retries right away on wake or unlock.
  - On a 401 it forgets the token, shows Not connected, and stops polling.
  - Unlink stops the loops and forgets the token on this laptop.
- `jobs.ts`: the job kinds.
  - `chat` runs through `desk.streamChat`. Hidden or unknown bots are refused.
  - `ollama_chat` streams from Ollama on 127.0.0.1:11434 only.
  - `imagination_render` runs through `runImagination` and the existing imagination host.
  - `file_read` only reads inside the allow-listed folders. Symlinks are resolved first, and at most 512 KB is sent.
  - An unknown kind finishes with `error`.
  - The optional `approval` kind is described in the notes.
- `events.ts`: sends events in batches every 250 ms, keeps each batch under 64 KB, and sends an empty ping every 3 s so a cancel is seen quickly. A cancel aborts the job, and a chat is stopped with `desk.stop`.
- `store.ts`: `cloud-worker.json` in the data folder. The token is sealed with the existing secret box (`electronCipher` / safeStorage) and is never written in plain text.
- `desktop.ts`: the Electron wiring. It adds IPC (`cloud:*`), nudges on `powerMonitor` resume and unlock, and stops on quit. The worker starts only after the laptop is linked.
- The worker opens no listening port and has no `console` calls. It does not use Tailscale, funnel, or serve, and it does not touch 3847, 8791, or 18791.

**Desktop hooks**
- `src/main/index.ts`: one import and one `startCloudWorker(...)` call.
- `src/main/preload.ts`: a separate `window.myBotCloud` bridge, so `DeskApi` is unchanged.
- `SettingsScreen.tsx`: a new **Cloud** section at the top of Settings, Mobile. It has the cloud address, the link code field, status (only "Connected" or "Not connected"), the last heartbeat, Unlink, and the shared folders (Add and Remove).

**Root config**
- `cloud/**` is excluded in eslint, vitest, and both tsconfigs, and `src/worker` is added to `tsconfig.main.json`.
- `package.json` is now 0.10.0.

**Android 1.1.0 (versionCode 3):** the same package and signing config, so it installs over 1.0.1.
- **Sign in** screen with the cloud address, email and password, Continue with Google, and Create account. There is a secondary link, "Pair with laptop over Tailscale", to the existing pairing screen.
- Supabase Auth goes through REST with OkHttp, so there is no new dependency:
  - password sign-in, sign-up, refresh, and logout
  - Google with PKCE (S256), returning to `app.mybot.android://auth-callback` (there is a new intent filter, and the activity is `singleTask`)
  - the Supabase URL and anon key come from `GET /api/config`
- The session is kept in the encrypted `SecureStore`. The device is registered with `POST /api/devices` and revoked on Sign out.
- The cloud is tried first. If the cloud cannot be reached and a pairing exists, the phone uses Tailscale (`chooseLink`). On a 401 the token is refreshed once. A refused refresh signs the phone out of the cloud, but network trouble does not.
- Bots that need the laptop show dimmed with **Laptop offline**. Messages to them wait in the offline queue. A resend uses the queued id as the `clientId`.
- Settings shows:
  - the active link ("Cloud" or "Laptop (Tailscale)")
  - the account email and laptop state
  - **Link my laptop** (shows the code)
  - Sign out
  - the Tailscale pairing controls
  - the cloud connectors (Connected / Not connected)
- Link labels are now only "Connected" or "Not connected". The banners still explain the reason, such as Tailscale off or cloud not reachable.

## Test results

- `npm run typecheck`: **pass**.
- `npm run lint`: **pass**.
- `npm test`: **193 passed, 3 failed** (196 tests in 33 files).
  - All 22 new tests pass: `test/cloud-worker.test.ts` has 19 and `test/cloud-settings.test.tsx` has 3. They use an in-memory fake cloud and no network.
  - The 3 failures are in tests I did not touch, and they look like setup problems on this laptop:
    - `desk.test.ts` and `imagination-mover.test.ts` fail with `EPERM` when the test creates a symlink, because Windows needs Developer Mode or admin rights for that.
    - `imagination.test.ts` fails because it shells out to `python3`, which is not on this laptop.
  - I did not run the suite on the base commit to confirm these failures were already there. They should pass on the Linux CI runner.
- `npm run build` (renderer and main): **pass**.
- **Android: not built or tested locally.** JDK 17 and an Android SDK are installed. But running `gradlew assembleDebug testDebugUnitTest` needed a permission approval that this non-interactive session could not get, so I did not run it.
  - I reviewed the Kotlin by hand, but it has **not been compiled**.
  - New JVM unit tests are in `android/app/src/test/.../CloudTest.kt`. They cover the PKCE example from RFC 7636, the Google URL, the callback parsing, the cloud-first choice, the https-only address, refresh timing, the two labels, and the 1.1.0 version.
  - CI (`package-android`) runs `./gradlew test assembleRelease` on every push, so the push of this branch will compile and test it. I could not check that run from here (`gh` also needed approval).

## Left to do

- **Android:** run `cd android && gradlew assembleDebug testDebugUnitTest`, or check the CI run for this branch, and fix any compile errors. Review screenshots before sharing an APK (milestone M4).
- **End-to-end checks (M3/M4)** once the Cursor cloud has the section 4.3 routes:
  - link a real laptop
  - check that `/api/session` shows `laptop.online=true` and flips to false within 60 s after quit
  - send a `chat` job from the phone and cancel it
  - run `netstat` to confirm there is no new listening port
- Contract items in `docs/CLAUDE_NOTES.md` that Cursor should confirm or adopt: `seq` meaning, empty ping batches, how a cancelled job finishes, the `approval` job kind, and laptop self-revoke.
- After M5, add the production cloud URL to `android/.../strings.xml` (`mybot_cloud_url`), and optionally as the desktop default.
- Optional: bump `APP_VERSION` in `src/shared/types.ts` (it says 0.9.4) and rename the Android CI artifact (`MyBot-1.0.0.apk`). Both files are outside my area.

## Needs Christopher

- **Supabase project and Google sign-in:** the Google OAuth client must be set up in Supabase Auth, and `app.mybot.android://auth-callback` must be added to the allowed redirect URLs. Cursor or Christopher does this on the cloud side.
- **The production cloud address** after deploy, so the phone and desktop can have it filled in.
- **API keys** (Anthropic, optional Nous and OpenAI) are cloud-side and need your yes before they are added, because they cost money. The laptop side needs no new keys.
- **On the laptop**, open My Bot, Settings, Mobile, Cloud. Type the cloud address and a link code from the phone (Settings, Link my laptop), then pick which folders the cloud may read. No folders are shared until you add them.
