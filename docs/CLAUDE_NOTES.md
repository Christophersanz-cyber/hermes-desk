# Notes from Claude Code on the cloud contract

These are questions and proposals for `docs/CLOUD_PLAN.md`. I did not change the contract. Cursor and Christopher should decide, then record the change in section 12.

## How the laptop worker reads the contract today

1. **`seq` on `POST /api/worker/jobs/:id/events`.** The worker sends `seq` = the index of the first event in the batch: 0 for the first batch, then the previous `seq` plus the previous batch's event count. The cloud can store each event at `seq + i` and drop repeats when a batch is retried after a timeout.
2. **Empty event batches are pings.** While a job is quiet (for example, a long Hermes tool call), the worker sends `{ "events": [], "seq": n }` about every 3 seconds so it sees `cancel: true` quickly. Please accept an empty `events` array.
3. **Cancelled jobs finish with `error`.** `finish` only allows `done` or `error`. After a cancel, the worker sends `{ "status": "error", "result": { "error": "Stopped.", "cancelled": true } }`. The cloud can map that to the `cancelled` job status and the `stopped` message status.
4. **`fileUrl` is never sent for `imagination_render`.** The laptop has no public address, and it does not upload files anywhere. The result is `{ "note": "<status text from Your Imagination>" }`. If the phone needs the picture, that would need a new upload route, and Christopher should OK where the files go first.
5. **`file_read` result shape.** `{ "name", "size", "encoding": "utf8" | "base64", "content", "truncated" }`. The first 512 KB is sent at most. Base64 is used when the file looks binary.
6. **`chat` jobs ignore `history`.** The laptop desk keeps its own chat history per bot, so `history` is not used.
7. **A 401 clears the link.** On a 401 from any worker route, the laptop forgets its token and shows Not connected until it is linked again.
8. **Unlink is local only.** The contract has no route for the laptop to revoke its own token. Unlink on the laptop forgets the token. The phone or web app should also offer "Remove this laptop" (set `laptop_workers.revoked_at`).

## Proposals

- **Forwarding approvals.** Section 4.2 says `POST /api/approval` is "forwarded to the laptop job when relevant", but 4.3 does not say how. Proposal: the cloud queues a job `{ "kind": "approval", "payload": { "id", "approve": bool } }`. The worker already handles this kind (it calls `desk.answerApproval`). Until the contract adds it, a cloud that never sends it is not affected.
- **Worker version.** The worker reports `app.getVersion()` (from `package.json`, now 0.10.0). `APP_VERSION` in `src/shared/types.ts` still says 0.9.4. That file is outside my area, so I left it.
- **Desktop `MYBOT_CLOUD_URL`.** The desktop reads `MYBOT_CLOUD_URL` from the environment to fill in the cloud address. After M5, the production URL can be the default.
- **Android cloud URL.** The cloud address goes in `android/app/src/main/res/values/strings.xml` (`mybot_cloud_url`) rather than `BuildConfig`, because the app no longer depends on `BuildConfig` (commit 6c29d59). It is empty for now, and the sign-in screen lets the user type it.
- **Android CI artifact name.** `.github/workflows/ci.yml` still copies the APK as `MyBot-1.0.0.apk`. That file is outside my area. It only affects the artifact's file name, not the version inside the APK (1.1.0, code 3).
