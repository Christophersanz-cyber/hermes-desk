# Brain fallback and the usage meter (0.10.0)

## Fallback

- When a brain hits its plan limit, is signed out, is not installed, or is offline, the chat moves to the next brain in Settings, Tools, Brain fallback. The default order is Claude, ChatGPT, Grok, Nous, Ollama.
- Only subscriptions (Claude Code, Codex, Grok Build, Nous Portal) and free local Ollama take over. A paid API key is never used as a fallback (`PAID_KEY_FALLBACK = false` in `src/shared/fallback.ts`, with no setting). The old same-vendor step from a subscription CLI to that vendor's API key was removed. An API key is used only when Use my subscription is off for that brain and you pick it yourself.
- CLI runs started as a fallback get an environment with `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `XAI_API_KEY`, and `GROK_API_KEY` removed.
- A Stop never falls back. An ordinary error (not a limit, sign-in, install, or network problem) does not fall back either.
- A brain that hit its limit rests until the reset time it reported (capped at 8 days). Without a reset time it rests 1 minute, doubling to 30 minutes.
- The chat shows a note: "Claude hit its 5-hour limit, resets 3:40 PM. Switched to ChatGPT."

### Who owns which path

- Main chat and orchestrator (Claude Code, Codex, Grok Build CLIs, Nous, Ollama): Elevate OS's `runWithFallback`.
- Hermes bot profiles (gateway): Hermes's own `fallback_providers`. Elevate OS writes that list into each profile's `config.yaml` (not the protected mail profile), keeps a backup under `.hermes-desk-backups`, removes any legacy `fallback_model`, and shows Hermes's `status.update` kind `fallback` notice in the chat. Entries come only from an allowlist: `anthropic` (only with an OAuth login in Hermes's credential pool), `openai-codex`, `xai-oauth`, `nous`, and `custom` at `http://127.0.0.1:11434/v1` for Ollama. Only section names and `auth_type` are read from Hermes `auth.json`; token values are never read out.

## Usage meter

- A ring in the composer (desktop) and the phone composer. Hover or tap shows each window's percent used and its reset time in your timezone.
- Claude: the `rate_limit_event` lines Claude Code prints in stream-json mode (undocumented; parsed defensively).
- ChatGPT: `codex app-server` `account/rateLimits/read` (at most every 5 minutes) and the newest Codex session log's `token_count.rate_limits`.
- Nous: Hermes `session.usage` `plan_gauge`.
- Grok: grey, because Grok Build does not share plan usage.
- Ollama: "local, no limit", or offline when it is not running.
- The laptop does all reading. The phone calls `GET /api/usage/meter?slug=` and `GET /api/fallback`.
