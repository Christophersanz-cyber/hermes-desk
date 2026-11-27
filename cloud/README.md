# My Bot cloud

Phone and web chat for My Bot, plus the outbound laptop worker API. This folder is a self-contained Next.js app. The desktop app and the Android app live outside it.

The shared contract is `docs/CLOUD_PLAN.md`. Root Directory on Vercel is `cloud/`.

## Commands

```bash
cd cloud
npm ci
npm run lint
npm test
npm run build
```

`npm test` uses mocked providers. It does not call Anthropic, Nous, OpenAI, Supabase, or Vercel.

Do not create the Supabase or Vercel projects, and do not add paid API keys, until Christopher says yes.

## Env var names

Set these in the host, never in git:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ANTHROPIC_API_KEY`
- `BRAIN_MODEL`
- `NOUS_API_KEY`
- `OPENAI_API_KEY`
- `BRAIN_MONTHLY_CAP_USD`
- `WORKER_TOKEN_PEPPER`

`BRAIN_MODEL` defaults to the Claude Opus 5.5 model id `claude-opus-5-5` when unset. `BRAIN_MONTHLY_CAP_USD` defaults to 25. A provider with no key is skipped and shown as Not connected. xAI is not a provider.

`WORKER_TOKEN_PEPPER` is mixed into the worker token hash. Changing it unlinks laptops. The token itself is stored only as a sha256 hash.

Google sign-in uses Supabase Auth. Enable the Google provider in the Supabase project and allow the redirects `/auth/callback` and `app.mybot.android://auth-callback`. No extra env var is required. `/api/config` reports `googleEnabled` when the public Supabase URL and anon key are set.

## Database

Migrations live in `supabase/migrations/` and are additive. Every table has row level security. Authenticated policies are `user_id = auth.uid()` (`id = auth.uid()` on `profiles`). `anon` has no table privileges. `usage_log` is select-only for signed-in users so a client cannot clear the spend cap; the API writes it with the service role.

Apply the migrations to the new `mybot-cloud` Supabase project when that project is created. Do not point this app at any other Supabase project.

## Worker events

`POST /api/worker/jobs/:id/events` takes `seq` as the 0-based index of the first event in the batch. The first batch uses `0`. The next batch uses that seq plus the number of events. `{ "events": [], "seq": n }` is a ping and is accepted. A repeated batch with the same seq is ignored. The response is `{ "ok": true, "cancel": false, "approval": null }`. `approval` is still returned when the signed-in user has answered, and the cloud also queues an `approval` job `{ "id", "approve" }` for the laptop to claim.

A finish of `{ "status": "error", "result": { "error": "Stopped.", "cancelled": true } }` is stored as a cancelled job, and the chat message is `stopped`.

`POST /api/laptop/revoke` is for the signed-in phone or web user. It sets `revoked_at` on that user's laptops. The laptop worker does not call it. The next worker request is then unauthorized.

`ollama_chat` job payloads use `{ "model", "messages": [{ "role", "content" }] }`. `chat` job payloads use `{ "slug", "text", "history": [{ "role", "text" }] }`.
