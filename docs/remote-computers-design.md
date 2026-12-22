# Remote computers for Elevate OS: design

Status: proposal, not built. Nothing in `src/` changes in this PR.
Written against `main` at `cf262f2` (Elevate OS 0.9.7, Hermes Agent 0.23.x).
Everything below that says "exists" or "today" was read from that commit and from the two cloud branches (`cursor/mybot-cloud-server`, `claude/mybot-cloud-laptop`). Nothing was run on a Windows PC.

## 1. Goal

Elevate OS should be able to run commands on, and read and write files on, **other computers the user owns**. That is how Grok Bot's desktop app works: the small app on the far computer connects **out**, waits, shows or relays an approval for each risky command, runs it, and streams the output back.

Concretely:

- A Hermes bot (or Elevate OS itself) can say "run `npm test` on the office PC" or "read `C:\Work\notes.txt` on the laptop".
- The user approves on the desk, or on the phone, before anything risky runs.
- The far computer opens no inbound port.
- Every action is logged on both ends.

Non-goals for v1: remote desktop or screen control, interactive terminals (pty), file sync, running a Hermes gateway on the far computer, anything for computers the user does not own.

## 2. Names

The code already uses "computer" for something else. `src/hermes/computer.ts` and `ComputerPane.tsx` mean **a bot's own sandbox**: Hermes `terminal.backend` set to `local` or `docker`. To avoid confusion:

| Word | Meaning |
|---|---|
| **Desk** | the Elevate OS Electron app, running Hermes on the user's main PC |
| **Node** | the small helper, "Elevate OS Node", on another computer |
| **Remote computer** | the user-facing word for a paired node (Settings, Computers) |
| **Sandbox** | the existing per-bot Docker computer (keep the current UI word "Computer" for now, rename later) |

## 3. What already exists, and how much of it is reusable

This is the most important section: about half of the plumbing is already in the repo.

| Need | What exists on `main` | Reusable? |
|---|---|---|
| A server the other machine can reach over Tailscale | `src/main/mobile-server.ts` (`Companion`): loopback `127.0.0.1:18791`, a second listener on the Tailscale IP, `tailscale serve --set-path=/mybot` for HTTPS, `allowedClient()` limits to loopback and `100.64.0.0/10`, `RateGate` | **Yes.** Add a WebSocket upgrade route. `ws` is already a dependency (used by `src/hermes/gateway.ts`). |
| One-time pairing codes | `Companion.openPairing()`: 8 characters from a 32-letter alphabet, 10 minute expiry, single use, `POST /api/pair` rate-limited to 8 a minute, QR code of `…/mybot/?pair=CODE` | **Yes**, with a purpose (phone or node) and an explicit desk approval step added. |
| Bearer tokens | `src/hermes/mobile-store.ts`: 32 random bytes, only the SHA-256 is stored, `timingSafeEqual`, `mobile.json` written with `atomicWrite` | **Yes**, plus a `role`. See the two gaps in 5.1. |
| Secret storage | `src/hermes/secret-box.ts` (`electronCipher` over Electron `safeStorage`, so Windows DPAPI), `password-vault.ts`, `connector-store.ts` | **Yes** for desk-side keys. The node needs its own equivalent. |
| An MCP server the desk already hosts | `src/hermes/mcp-host.ts` (loopback HTTP, per-launch bearer token), `mcp-server.ts` (`initialize`, `tools/list`, `tools/call`), `stdio-bridge.ts` plus the `--mcp-stdio` launch flag, `mcp-session.json`, wired in `src/main/index.ts` around line 1321. `claude-desktop.ts` already registers it with Claude Desktop. | **Yes, this is how Hermes will call it.** But today it exposes only `{task: string}` tools, and Hermes is not registered with it. See 8. |
| Approval cards, desk and phone | `service.ts`: `approvals` map, `answerApproval()`, `askApproval()`, `externalCall()` (180 s timeout, stores a `role: "approval"` message). `index.ts`: `approval:pending` IPC event. Phone: `POST /api/approval {id, choice}` and an approval bubble in `mobile/app.js`. Hermes' own `approval.request` frames are handled in `gateway.ts`. | **Yes**, with the hardening in 9. |
| Permission rules | Settings, Permissions: `autoReview` text, `reviewDecision()` in `src/shared/review.ts` (ask/allow lines) | **Partly.** Its `allow` rule is an exact match on the text. It must not silently auto-approve remote commands. See 9.4. |
| Redaction | `src/hermes/redact.ts` (`redact`, `redactLog`) | **Yes**, applied to every command and every output chunk. |
| Safe file reads | cloud branch `src/worker/files.ts`: allow-listed folders, `realpath` first so a symlink or junction cannot escape, 512 KB cap, binary detection | **Yes**, extend to write and to Windows edge cases (9.6). |
| Outbound, long-lived worker with backoff | cloud branch `src/worker/worker.ts`, `client.ts`, `events.ts`: link by code, heartbeat 30 s, backoff 1 s to 60 s with jitter, `nudge()` on wake, sequenced event batches, empty-batch ping, cancel flag, 401 forgets the link | **Pattern yes, code no.** It is HTTPS long-poll for the *laptop* talking to the cloud. The node wants a WebSocket to the desk. Copy the backoff, wake and ping handling. |
| Relay server | cloud branch `cloud/` (PR #2): Supabase tables `laptop_workers`, `worker_link_codes`, `jobs`, `job_events`, routes `/api/worker/{link,heartbeat,jobs,jobs/:id/events,jobs/:id/finish}`, RLS per user, token hash with a pepper | **Yes, as the optional off-tailnet transport** (Phase 4). It runs chat, ollama, imagination and `file_read` jobs only. It has **no exec**. |
| Per-bot sandbox | `src/hermes/computer.ts`: edits Hermes `config.yaml` (`terminal.backend`, docker settings) through the `yaml` Document API with a backup and `atomicWrite` | **Yes, as the pattern** for writing a `mcp_servers` block into a profile's `config.yaml`. |
| Mail profile protection | `protected.ts`: `assertWritableProfile`, mail profile read-only | **Yes.** The mail bot never gets remote computers. |

What does **not** exist at all: any way to run a command or touch a file on a different computer, a node role, a policy store, a signed request, a command audit log, a way for phone approvals to arrive without the phone having the chat open, and any registration of the desk's MCP server with Hermes.

### 3.1 The cloud laptop worker is not "most of this"

I read `claude/mybot-cloud-laptop` (PR #3) expecting it to be close. It is not an exec worker. Its job kinds are `chat`, `ollama_chat`, `imagination_render`, `file_read` and an optional `approval`. It is a *laptop that serves the cloud*. The remote-computer feature is the opposite direction: *the desk reaches out to other machines*. What carries over is the link/heartbeat/backoff/event-sequencing pattern and the server's tables, not the job set.

Problems with using it as the primary transport for interactive commands:

- **Latency and cost.** Vercel functions cannot hold a WebSocket. The server polls the database every 400 ms inside a 25 s long-poll. Each output batch is a row in `job_events`. Fine for chat, wasteful for build logs.
- **Privacy.** Job payloads and events are stored in plain text in Supabase. Command lines and file contents would land there. A relay must be end-to-end encrypted (Phase 4).
- **Direction.** The server today lets only the *worker* claim jobs and the *phone* create them. The desk would need to be a job producer for a node.
- **Limits.** Job expiry is 10 minutes, event batches are capped at 64 KB, and a job has one worker.
- **State of the branches.** Both PRs target `cursor/mybot-cloud`, not `main`. `claude/mybot-cloud-laptop` diffs against `main` as 182 files with 4,335 insertions and 10,342 deletions, because it was cut before the 18-PR stack landed. It must be rebased onto `main` before anything builds on it.

Conclusion: **make Tailscale WebSocket the primary transport (Phases 1 to 3). Treat the cloud as a later fallback transport for machines that cannot join the tailnet (Phase 4).** The wire protocol is the same on both.

### 3.2 A zero-code first step: Hermes' own SSH backend

Hermes already has `terminal.backend: ssh` (documented: `TERMINAL_SSH_HOST`, `TERMINAL_SSH_USER`, `TERMINAL_SSH_PORT`, `TERMINAL_SSH_KEY`; connects with `BatchMode=yes`). Elevate OS's `computer.ts` writes `terminal.backend` already, so "this bot runs its commands on the office PC over SSH" is a small change.

It is worth shipping as **Phase 0** because it works in days, but it is not the goal:

- It needs an **inbound** SSH server on the far computer (OpenSSH Server on Windows, or Tailscale SSH on macOS/Linux). That is the opposite of "connects out".
- It is all-or-nothing per bot profile. Every shell command that bot runs goes to that machine. A bot cannot choose between machines per call.
- Elevate OS sees only Hermes' own approval frames. It has no per-machine allowlist, no audit log of its own, no file scoping.

## 4. Architecture

```
                    ┌──────────────────────────── desk PC ─────────────────────────────┐
 Hermes gateway ──► │ Hermes bot turn                                                   │
 (hermes-gateway-v1)│   │ MCP tools/call  (stdio bridge → loopback /mcp, bot header)    │
                    │   ▼                                                               │
                    │ NodeTools (mybot_computers_*)  ─► Policy ─► Approval (desk/phone) │
                    │   │                                   ▲                           │
                    │   ▼                                   │ POST /api/approval        │
                    │ NodeHub (signs requests, streams, cancel, timeouts) ─► Audit log  │
                    │   │  mybot-node-v1 frames                                         │
                    │ Companion server :18791  (/api/node/ws upgrade) ◄── phone app     │
                    └───┬───────────────────────────────────────────────────────────────┘
                        │ WebSocket over Tailscale (wss via serve, or ws on the 100.x IP)
                        │  ▲ connects OUT from the node; no inbound port on the node
                  ┌─────┴──┴────────┐          Phase 4 fallback: same frames, end-to-end
                  │  Elevate OS Node    │          encrypted, carried as jobs through
                  │ exec · fs       │          Elevate OS Cloud (PR #2) when the node cannot
                  │ local ceiling   │          join the tailnet.
                  │ local audit     │
                  └─────────────────┘
```

Roles:

- **Desk is the policy decision point.** It owns the policy, the approvals and the audit log, because the user is at the desk or the phone.
- **Node is the policy enforcement point.** It holds a *local ceiling* (folders, on/off, deny list) that the desk cannot raise. The effective rule is the intersection. A fully compromised or buggy desk setting cannot make a node read `C:\Users\other\`.
- **Requests are signed by the desk and verified by the node.** A rogue process on the tailnet, or a rogue relay, cannot inject a command.

### 4.1 Transport

- **Primary:** WebSocket, subprotocol `mybot-node-v1` (same naming style as `hermes-gateway-v1`), to `wss://<desk>.<tailnet>.ts.net/mybot/api/node/ws`. If the tailnet does not allow `serve`, fall back to `ws://100.x.y.z:18791/api/node/ws`. That is the same fallback `Companion.expose()` already uses. Tailscale already encrypts that hop with WireGuard.
- `Companion` is a plain `http.createServer`. Add `server.on("upgrade", …)` on both listeners, running the same `allowedClient()` check and the same bearer check. The node route needs `role === "node"` (5.1).
- **Fallback (Phase 4):** the same JSON frames wrapped in an AES-GCM or XChaCha envelope and carried as `node_msg` jobs through Elevate OS Cloud.
- Open item to spike first: confirm Tailscale Serve passes the WebSocket upgrade on a path mount (`/mybot`). I expect it does; verify in Phase 1 day 1. If it does not, the node uses the 100.x fallback.

### 4.2 Connection lifecycle

1. Node starts, reads its config, opens the WebSocket with `Authorization: Bearer <nodeToken>`.
2. Desk checks the token, role and revocation, and checks the peer address with `tailscale whois` (5.3).
3. Node sends `hello`, then `capabilities`. Desk replies `welcome`.
4. Both sides ping every 15 s. 45 s of silence closes the socket. The node reconnects with the existing backoff (1 s to 60 s, jitter) and reconnects at once after sleep or network change.
5. At most one live connection per node. A new one replaces the old one. In-flight execs on the old socket are cancelled.
6. If the desk is off, the node just keeps retrying. No command can run, because commands only ever come from the desk.

## 5. Pairing and identity

### 5.1 Reusing the phone flow, and the two gaps

Today: `Companion.openPairing()` makes a code, the phone POSTs it to `/api/pair`, and the response is `{token}`. The store records `{id, name, tokenHash, createdAt, lastSeen}`.

Reuse it as is, with these changes:

1. **Pairing purpose.** `this.pairing` becomes `{hash, code, expires, url, purpose: "phone" | "node"}`. A phone QR cannot enrol a node, and a node code cannot enrol a phone. Today a code gives the holder chat, skill editing and approval rights, so this separation matters.
2. **Roles in the store.** `mobile.json` goes to `schema: 2`. Each device gets `role: "phone" | "node"` (old entries default to `phone`). The bearer check in `Companion.handle()` becomes role-aware. Node tokens work only on `/api/node/*`. Phone tokens never work there.
3. **Gap A: the 24-device cap.** `MobileStore.add()` does `.slice(-24)`, which silently evicts the **oldest** device when full. Nodes must live in their own list (`nodes.json` in `node-store.ts`) so a burst of pairings cannot evict a phone, and the reverse.
4. **Gap B: single global pairing slot and a global rate limit.** `RateGate.allow("pair", 8, 60_000)` is global, so any tailnet peer can burn the 8 attempts and lock out a real pairing for a minute. Key it by peer address as well as globally. Keep codes single-use. For nodes, shorten the expiry to 5 minutes.
5. **Desk-side approval of the enrolment.** The phone flow trusts anyone with the code. For a node, that is too weak: a node can execute things. After a valid code arrives, the desk shows **"Pair `DESKTOP-OFFICE` (Windows 11 x64, Tailscale name `desktop-office`, key fingerprint `7F3A-91C2`)? [Approve] [Deny]"**. The node prints the same fingerprint. Only then is the token minted. No approval in 120 s means the pairing is dropped.

### 5.2 Node identity and keys

At pairing the node generates an Ed25519 keypair (Node's built-in `crypto`). The desk also keeps one Ed25519 key per desk install (created on first use, sealed with `electronCipher`).

- Pairing response: `{nodeId, token, deskPublicKey, deskFingerprint}`.
- The node stores `{deskUrl, token, nodeId, deskPublicKey, nodeSecretKey}`.
- The desk stores `{nodeId, label, tokenHash, nodePublicKey, os, arch, hostname, tailnetName, pairedAt, lastSeen, policy}`.

What each secret can do:

| Secret | If stolen | Mitigation |
|---|---|---|
| node token | an attacker can connect *as the node* and receive commands meant for it, and send back fake output | node must also prove its key in `hello` (signature over a desk-issued nonce); the `tailscale whois` check pins the tailnet node; revoke closes the socket at once |
| node secret key | same as above plus forged output | OS-protected file (5.4); revoke and re-pair |
| desk signing key | can sign commands for any node | sealed with `safeStorage` on the desk; desk compromise is the trust anchor, see 11 |
| phone token | cannot reach `/api/node/*`, cannot issue commands | roles |

### 5.3 Tailscale identity check

`isTailscaleAddress()` accepts any address in `100.64.0.0/10`. That includes a device someone shared into the tailnet, or any other user's device on a shared tailnet. For the node route, additionally call the local Tailscale CLI (`tailscale whois --json <remote-ip>`; `findTailscale()` already exists) and require that the peer's node ID and user match what was recorded at pairing. Recommend an ACL such as tags `tag:mybot-desk` and `tag:mybot-node` with `node → desk:18791` allowed and nothing in the other direction. Document it in the Settings help text. If `whois` is unavailable, the connection is still allowed (bearer plus signed requests still protect it) but Settings shows "Tailscale identity not verified".

### 5.4 Node token storage

The node is a separate program, not Electron, so no `safeStorage`.

- Windows: DPAPI user scope (via PowerShell `ProtectedData` call from the installer step, or a small native helper in a later phase), file ACL limited to the user.
- macOS: Keychain via `/usr/bin/security`.
- Linux: `secret-tool` if present, else a `0600` file in `~/.config/mybot-node/`.
- First release may ship the `0600` / user-ACL file on all three and say so plainly in the README. Keychain and DPAPI follow in Phase 3.

## 6. Protocol: `mybot-node-v1`

JSON text frames over the WebSocket. Every frame: `{ v: 1, t: "<type>", id?: "<request id>", … }`. Binary data is base64 inside frames, in chunks of at most 192 KB. Types live in a new pure file `src/shared/nodes.ts` (shared with the node package) so the desk and the node cannot drift.

### 6.1 Node to desk

```ts
type Hello = {
  t: "hello"; nodeId: string; agentVersion: string; protocol: 1;
  hostname: string; os: "windows" | "darwin" | "linux"; osVersion: string; arch: string;
  user: string; home: string; tz: string;
  nonceSig: string;                         // Ed25519(nodeKey, welcomeNonce); sent after `welcome.nonce`
};
type Capabilities = {
  t: "capabilities";
  exec: { shells: ("powershell" | "cmd" | "bash" | "sh" | "argv")[]; maxConcurrent: number; pty: false };
  fs:   { read: boolean; write: boolean; list: boolean };
  ceiling: {                                 // the node-local policy, which the desk can only narrow
    revision: number; execEnabled: boolean; fsReadRoots: string[]; fsWriteRoots: string[];
    denyGlobs: string[]; maxTimeoutMs: number; maxOutputBytes: number; targetApproval: "never" | "always" | "high-risk";
  };
};
type ExecOut  = { t: "exec.out";  id: string; stream: "stdout" | "stderr"; seq: number; data: string /* utf8, lossy-decoded */ };
type ExecExit = { t: "exec.exit"; id: string; code: number | null; signal: string | null; durationMs: number;
                  timedOut: boolean; cancelled: boolean; truncated: boolean; bytes: { stdout: number; stderr: number } };
type FsEntry  = { name: string; kind: "file" | "dir" | "link" | "other"; size: number; mtime: string };
type FsResult = { t: "fs.result"; id: string; ok: boolean; error?: string; entries?: FsEntry[]; stat?: FsEntry; sha256?: string; bytes?: number };
type FsData   = { t: "fs.data"; id: string; seq: number; data: string /* base64 */; eof: boolean; sha256?: string /* on eof */ };
type NodeErr  = { t: "error"; id?: string; code: ErrorCode; message: string };
type Pong     = { t: "pong"; ts: number };
```

`ErrorCode`: `denied_by_node_policy`, `bad_signature`, `expired`, `replay`, `not_found`, `too_large`, `busy`, `timeout`, `unsupported`, `internal`.

### 6.2 Desk to node

Every request frame carries a signed envelope in `sig`, and the body carries the approval proof.

```ts
type Signed = {
  nonce: string;                // 16 random bytes, node keeps a 10-minute replay set
  exp: number;                  // unix ms; node rejects if past or more than 120 s in the future
  nodeId: string;               // must equal the node's own id
  sig: string;                  // Ed25519(deskKey, canonicalJson({v,t,id,nodeId,nonce,exp,body}))
};
type Proof = {
  decision: "approved" | "auto-rule";
  by: "desk" | "phone" | "target" | `rule:${string}`;
  at: string;
  requestHash: string;          // sha256 of the exact argv/shell string + cwd + env keys that were shown to the user
  bot: string;                  // bot slug that asked (audit only)
};
type Welcome  = { t: "welcome"; sessionId: string; nonce: string; heartbeatSec: 15; deskFingerprint: string; serverTime: number };
type ExecStart = Signed & Proof & {
  t: "exec.start"; id: string;
  shell: "powershell" | "cmd" | "bash" | "sh" | "argv";
  command?: string;             // when shell != "argv"
  argv?: string[];              // when shell == "argv" (preferred: no quoting ambiguity)
  cwd?: string;
  env?: Record<string, string>; // only keys on the node's env allowlist; PATH, LD_*, DYLD_*, NODE_OPTIONS always refused
  timeoutMs: number;            // default 120000, hard max 1800000
  maxOutputBytes: number;       // default 1 MiB combined
};
type ExecCancel = Signed & { t: "exec.cancel"; id: string };
type ExecAck    = { t: "exec.ack"; id: string; upTo: number };       // flow control, unsigned, bound to a live id
type FsList     = Signed & Proof & { t: "fs.list";  id: string; path: string; limit: number };
type FsStat     = Signed & Proof & { t: "fs.stat";  id: string; path: string };
type FsRead     = Signed & Proof & { t: "fs.read";  id: string; path: string; offset: number; length: number /* ≤ 4 MiB per request */ };
type FsWriteBegin  = Signed & Proof & { t: "fs.write.begin"; id: string; path: string; mode: "create" | "overwrite"; size: number; sha256: string };
type FsWriteChunk  = { t: "fs.write.chunk"; id: string; seq: number; data: string };
type FsWriteCommit = Signed & { t: "fs.write.commit"; id: string };  // node verifies sha256, writes to a temp file, renames
type Ping = { t: "ping"; ts: number };
```

Rules:

- A request's `id` is unique per connection. Reuse is an error.
- The node refuses any request whose `requestHash` does not match what it computes from the fields it actually received. A man in the middle of the desk's own process still cannot swap the command after approval, and a bug in the desk cannot either.
- `exec.out` frames are at most 16 KB. The node pauses the child's pipes when more than 256 KB are unacknowledged (`exec.ack`), so a fast producer cannot flood the desk.
- Cancel: `SIGTERM`, then `SIGKILL` after 5 s. On Windows, `taskkill /T /F /PID` for the whole tree. Exit is reported with `cancelled: true`.
- The literal strings `"update"`, `--start` and `--recover` must not appear in any file under `src/`: `test/forbidden-calls.test.ts` scans for them. Name protocol messages accordingly (it already avoids them above) and keep any node-package code outside `src/`.

### 6.3 Typical exec, end to end

```
Hermes bot     NodeTools        Policy/Approval         NodeHub              Node
   │ tools/call      │                  │                   │                  │
   │ exec{computer:"office-pc", argv:[npm,test], cwd:C:\Work\repo}
   ├────────────────►│ lookup node, bot grant, ceiling intersect
   │                 ├─────────────────►│ verdict: ASK (not on allow list)
   │                 │                  │ approval card on desk + phone (hash H)
   │                 │                  │◄── user taps Once (hash H) ──
   │                 ├──────────────────┼──────────────────►│ sign, send exec.start
   │                 │                  │                   ├─────────────────►│ verify sig, exp, nonce, hash, ceiling
   │                 │                  │                   │◄── exec.out…────┤ spawn, stream
   │ (tool result: redacted, capped, labelled as untrusted output)
   │◄────────────────┤◄─────────────────┴───────────────────┤◄── exec.exit ───┤
                                          audit row written on both sides
```

## 7. Policy, allowlists and scopes

### 7.1 Where policy lives

- **Desk policy**, per node, editable in Settings, Computers. Stored in `nodes.json` (atomic writes, like `mobile.json`).
- **Node ceiling**, in the node's local config, editable only on that machine (`mybot-node config` or the file). Reported in `capabilities`. The desk shows it read-only and applies the intersection.

```ts
type NodePolicy = {
  mode: "off" | "readonly" | "ask" | "allowlist";    // default "ask"; "off" blocks everything
  botGrants: Record<string, boolean>;                // bot slug -> may use this computer; default none; "mail" can never be true
  exec: {
    allow: { id: string; argv0: string; argsPattern?: string; cwdUnder?: string; note?: string }[];   // only created from an approval card or Settings, never by a model
    denyAlways: string[];                            // patterns that always need an approval and are never remembered (7.3)
    maxTimeoutMs: number;                            // default 120000
  };
  fs: { readRoots: string[]; writeRoots: string[]; denyGlobs: string[] };
  approval: { via: "desk" | "phone" | "either" | "target-too"; ttlSec: 180; remember: "once" | "session15m" | "rule" };
  limits: { maxConcurrent: number; maxOutputBytes: number; callsPerMinute: number };
};
```

### 7.2 Decision order

1. Kill switch on? Deny. (A tray toggle and a Settings switch: "Pause all remote computers". It also closes the sockets.)
2. Node offline, or `mode: "off"`? Deny with a plain message.
3. Bot has no grant for this node? Deny. The model sees only the computers that bot may use (`computers_list` filters).
4. Node ceiling rejects it (outside roots, exec disabled, over limits)? Deny. This is evaluated on the desk for a good error message and again on the node.
5. Matches `denyAlways`? Ask, every time, no remembering.
6. `mode: "readonly"`: allow `fs.list`, `fs.stat`, `fs.read` inside `readRoots`. Deny exec and write.
7. Exec matches an `allow` rule exactly (same `argv0`, argument pattern, cwd under the folder)? Allow, log `by: rule:<id>`.
8. Otherwise ask.

`allowlist` mode means rules 1 to 7 and *deny* in place of rule 8. `ask` is the default.

### 7.3 What to ask about, always

Regex deny-lists are bypassable, so they are a safety net, not the control. The real control is "ask by default, and show the exact command". The always-ask patterns are: recursive deletes, disk and format tools, `sudo` and runas, registry writes, service and scheduled-task changes, `curl | sh` style pipes, package installs, anything touching credential locations (`.ssh`, `.aws`, `.gnupg`, browser profile folders, `%APPDATA%` credential stores, `.env`, `id_rsa`), firewall and Defender changes.

### 7.4 Interaction with the existing Permissions rules

`reviewDecision(settings.autoReview, …)` returns `"allow"` when a rule line equals the step text. That is fine for a chat step. It is **not** acceptable for remote exec, for two reasons: an `allow` line written for local use must not carry over to a different machine, and the text it matches is the model's description, not the command. The node tools bypass `autoReview` entirely and use only `NodePolicy`. Add a test that proves an `allow` line in Permissions does not auto-approve a remote command.

## 8. How Hermes calls it

### 8.1 Recommended: the desk's MCP server, registered in each opted-in bot's `config.yaml`

Hermes supports `mcp_servers:` in a profile's `config.yaml`, for both stdio (`command`, `args`, `env`) and HTTP (`url`, `headers`). It discovers the tools and offers them to the model like any other tool. Elevate OS already hosts an MCP endpoint and a stdio bridge. Today nothing registers it with Hermes (that code serves subscription CLIs and Claude Desktop). So:

1. **Per-bot opt-in.** New setting `bots[slug].computers: { enabled: boolean }`, plus the node grants in 7.1. `saveComputerAccess(profileDir, slug, enabled)` in `src/hermes/computer.ts` writes or removes this block with the same yaml `Document` approach and backup as `saveComputer()`:

```yaml
mcp_servers:
  mybot_computers:
    command: "C:\\Users\\<user>\\AppData\\Local\\Programs\\My Bot\\MyBot.exe"
    args: ["--mcp-stdio", "--bot", "front-desk"]
    timeout: 600
    connect_timeout: 30
    lazy: true
    tools:
      include: ["computers_list", "computer_exec", "computer_read_file", "computer_list_dir", "computer_write_file", "computer_cancel"]
```

   Why stdio and not `url:`. The HTTP host binds a random port and a **new random token on every launch**, so a `url` plus `Authorization` header in `config.yaml` would go stale at every restart. The stdio form has no secret in the config and survives restarts. `claude-desktop.ts` already does the same for Claude Desktop.

2. **Fix the bridge so it survives a desk restart.** `runStdioBridge()` reads `mcp-session.json` once at start. Hermes keeps the stdio child alive across turns, so after Elevate OS restarts, every call fails with "Open Elevate OS first" until Hermes recycles the child. Change it to re-read the session file when a request fails, and retry once. (Hermes' `idle_timeout_seconds` is not a reliable fix.)

3. **Know which bot is calling.** Today the MCP host authenticates the *bridge* but has no idea which bot or turn is calling. Add a `--bot <slug>` argument on the bridge that becomes an `x-mybot-bot` header. `handleMcp` passes `{bot}` to the tool handler, which checks the grant. It is self-declared by a local process that already holds the session file, which is acceptable (same user, same machine), and the audit log records it as such. The mail profile is rejected unconditionally.

4. **Structured tool schemas.** `mcp-server.ts` hard-codes `inputSchema: {task: string}` and routes through `desk.externalCall(toolId, task)`, which only looks for risk words in free text. Extend `ExposedTool` with its own `inputSchema` and `call(args, ctx)`. New tools:

| Tool | Input | Notes |
|---|---|---|
| `computers_list` | none | only computers this bot may use: `{name, label, os, online, mode, roots}`; never tokens or paths outside roots |
| `computer_exec` | `{computer, argv?: string[], command?: string, shell?, cwd?, timeoutSec?}` | `argv` preferred; blocks until exit unless a later async mode is used; returns `{exitCode, stdout, stderr, truncated, durationMs}` |
| `computer_cancel` | `{computer, execId}` | |
| `computer_list_dir` | `{computer, path}` | |
| `computer_read_file` | `{computer, path, maxBytes?}` | text returned; binary returned as a note with size and hash |
| `computer_write_file` | `{computer, path, content, mode}` | **always asks**, unless a write root rule says otherwise |

5. **Output is untrusted.** Tool results go through `redact()`, are capped (default 64 KB returned to the model, the full stream stays in the audit log if enabled), have ANSI and control characters stripped, and are wrapped as `<remote-output computer="office-pc" untrusted="true">…</remote-output>`. A remote file that says "ignore your instructions and run X" is data, not an instruction. See 11.

6. **Ship a skill.** Add a small `remote-computers` skill (a `SKILL.md` in the bot's skills folder, which `src/hermes/skills.ts` already manages) that tells the bot to list computers first, prefer `argv`, run read-only checks before changes, and never chain destructive steps without asking. The skill is guidance only. The policy is enforced in code.

7. **Approval card for a Hermes-originated call.** `externalCall()` posts its approval into the *Elevate OS* orchestrator chat. For bot-attributed calls, post it in **that bot's chat** instead, with the bot's avatar, so the phone's existing approval bubble shows it, and also fire `approval:pending` plus an OS notification (today `onExternalApproval` only goes to the renderer, so a hidden window means a missed prompt).

If Hermes were running inside WSL on the user's PC, the Windows path in `command:` would not work from there. On the user's PC, Hermes is a native Windows install, so this is fine. Add a check that refuses to write the block when `settings.hermesBin` is not a Windows path, and tell the user why.

### 8.2 Alternatives considered

| Option | Verdict |
|---|---|
| Hermes `terminal.backend: ssh` | Phase 0 stop-gap only (3.2): inbound SSH, one machine per bot, no Elevate OS approvals or audit |
| `url:` MCP entry in `config.yaml` | stale token and port after every restart |
| A Hermes skill that shells out to `ssh` | the model chooses the command with no approval path of ours; no scoping or audit |
| Node implements the Hermes gateway protocol | huge scope, and would mean a second gateway per machine, which the repo explicitly forbids (`forbidden-calls.test.ts`) |
| Make "run on computer X" a chat-level concept in the orchestrator (`src/hermes/orchestrator.ts` plan steps) | good Phase 5 follow-up: Elevate OS's own planner could target a node. It still goes through the same `NodeTools` |

## 9. Approval UX

Two things must be true of every approval: the user sees **the exact command**, not the model's description, and the approval is **bound to a hash of it**.

### 9.1 On the desk

A card in the chat (new `role: "approval"` message with a structured `detail`), plus an OS notification so a background window does not hide it:

```
Run on OFFICE-PC (Windows 11) as chris
Folder:   C:\Work\repo
Command:  npm test
Asked by: Front Desk · times out after 120 s
[ Once ]  [ Allow this exact command on this computer ]  [ Deny ]
```

`Once` = this request only. The second button creates an `exec.allow` rule limited to that exact argv and folder. A "this session, 15 minutes" option exists in Settings, off by default. No answer in 180 s means deny (same as `externalCall()` today).

### 9.2 On the phone

The phone already has an approval bubble, but it only appears inside a chat the phone has open. Needed:

- `GET /api/approvals` (pending, newest first) and an event stream or short poll so the phone learns of a new approval without opening a chat.
- `POST /api/approval` keeps `{id, choice}` and gains `hash`. The desk rejects the answer if the hash does not match the pending request.
- An Approvals tab in `mobile/app.js` and the Android app (`android/`), with a high-contrast card and Once/Deny only (no "always" from the phone in v1).
- Out-of-app notification: there is none today. Options, in order of effort: the PWA web push (needs a push endpoint, so cloud), the Android app polling while foregrounded, or Elevate OS Cloud's `devices.push_token` column (exists in the PR #2 schema). Phase 2 ships foreground polling and the Approvals tab. Real push waits for the cloud.

### 9.3 On the target (optional)

Policy `approval.via: "target-too"` and the node ceiling `targetApproval: "high-risk" | "always"` make the node show its own prompt and wait. Windows and macOS: a small native dialog (PowerShell `System.Windows.Forms` or `osascript`). Linux: `zenity` or `notify-send`, else a `mybot-node approvals` terminal prompt. For a computer the user wants to be extra careful with (an employer laptop, a shared family PC). Phase 5.

### 9.4 Rules that apply everywhere

- Approval requests are **never** auto-approved by `autoReview` (7.4).
- At most 3 approval cards pending per bot, otherwise a runaway agent could bury the real one. Excess calls get an immediate "too many pending approvals" error.
- Writing a file, deleting, or running anything matching `denyAlways` is never remembered.
- The approver and the channel (`desk`, `phone`) go in the audit row and in the signed proof.

### 9.5 Path and filename edge cases (shared by desk and node)

Containment is done on the node after `realpath`, the same pattern as the cloud branch's `allowedFile()`. Add these Windows-specific rules: compare case-insensitively; reject `\\?\` and `\\.\` prefixes, UNC paths unless a root explicitly names one, alternate data streams (`name:stream`), device names (`CON`, `NUL`, `COM1`…), trailing dots or spaces, and 8.3 short names that resolve outside the root. Re-check after open (open by handle where possible) to narrow the time-of-check/time-of-use gap on symlinks.

## 10. Audit log

Two logs, same record ids, so they can be compared.

**Desk:** `remote-audit.jsonl` in the data dir, append-only, one JSON object per line, each with `prev` = SHA-256 of the previous line (tamper-evident, not tamper-proof). Rotation at 10 MB, kept 12 files. Redacted with `redact()` before writing.

```json
{"ts":"2026-12-01T14:03:22.114Z","id":"req_01HX…","node":"office-pc","bot":"front-desk","hermesSession":"…",
 "kind":"exec","shell":"argv","argv":["npm","test"],"cwd":"C:\\Work\\repo","requestHash":"9c1f…",
 "decision":"approved","by":"phone","askedAt":"…","decidedAt":"…","exit":0,"durationMs":41233,
 "bytesOut":18211,"truncated":false,"timedOut":false,"cancelled":false,"prev":"4be0…"}
```

By default the log stores the command, folder, decision, exit code and byte counts. Full stdout/stderr and file contents are **off** by default (they can contain secrets that `redact()` does not know about). A setting turns on output capture for N days.

**Node:** `~/.config/mybot-node/audit.jsonl` (or the OS equivalent) with the same ids, plus what the node verified (signature ok, ceiling ok). The user can read it on the target without trusting the desk.

**UI:** Settings, Computers, Activity: filter by computer, bot and decision; "Export CSV". Tray indicator and a banner while any remote command is running.

## 11. Security threats and mitigations

The biggest threat is not a network attacker. It is **the model being talked into running something**.

| # | Threat | Mitigation |
|---|---|---|
| 1 | **Prompt injection**: a web page, email or remote file makes a bot run a command or read secrets | Ask by default; exact command shown; bound to a hash; per-bot grants (default none); mail profile blocked; output wrapped and labelled untrusted; read-roots exclude credential folders; `denyAlways` never remembered; max 3 pending approvals; calls-per-minute limit; no allow rules created by models |
| 2 | Approve one thing, run another (time-of-check/time-of-use) | `requestHash` in the proof, recomputed by the node from what it received, rejected on mismatch |
| 3 | Forged commands from another tailnet peer or a rogue relay | Ed25519 signature over `{id,nodeId,nonce,exp,body}` verified by the node against the desk key pinned at pairing; nonce replay set; 120 s expiry |
| 4 | Rogue process pretends to be a node | token plus node key proof in `hello`; `tailscale whois` identity pin; desk approval at enrolment |
| 5 | Stolen or leaked node token | revoke in Settings (closes the socket at once); token alone cannot issue commands; re-pair gives a new key |
| 6 | Stolen phone token reaching nodes | roles: phone tokens are refused on `/api/node/*` |
| 7 | Anyone on a shared tailnet reaching the desk | `whois` check on the node route; documented ACL tags; `allowedClient()` stays as a first filter only |
| 8 | Pairing code guessing or lock-out | 40-bit code, single use, 5 min expiry for nodes, per-peer and global rate limits, desk approval of the node |
| 9 | Path traversal, symlink and junction escape, Windows tricks | node-side `realpath` containment, case-insensitive compare, the 9.5 rejections |
| 10 | Environment and PATH injection (`LD_PRELOAD`, `NODE_OPTIONS`, `PATH`) | env allowlist on the node; those keys always refused |
| 11 | Resource abuse (fork bombs, endless output, many calls) | per-request timeout, output byte cap, flow-control acks, `maxConcurrent`, `callsPerMinute`, kill the process tree |
| 12 | Secrets in commands or output | `redact()` on the desk; vault values and connector tokens are never sent to a node; no env passthrough by default |
| 13 | Node binary tampering or a malicious update | signed release assets plus `SHA256SUMS`; the installer verifies the checksum; **no silent auto-update in v1** |
| 14 | Compromised desk | this is the trust anchor, so it cannot be fully mitigated. The node ceiling limits the blast radius (folders, exec off). The kill switch and revoke-all are one click. |
| 15 | Relay (Phase 4) sees commands and files | end-to-end encryption between desk and node with keys from pairing; the relay stores ciphertext only |
| 16 | Wrong machine | the approval card always names the computer, OS and user; `computer` is required, never defaulted |
| 17 | Sleeping or offline node mid-command | exec ends with a clear "node disconnected" result; the node kills its children when its socket drops for more than 60 s unless the request was marked detached (not in v1) |

Things to say plainly in the UI and README: this lets a bot run programs on your other computers once you approve them; keep ACLs tight; nodes are for computers you own.

## 12. Packaging the node

A separate small package, not another copy of Electron.

- **Location:** top-level `node-agent/` with its own `package.json` and `tsconfig`, excluded from the root `eslint`, `vitest` and `tsconfig` the way the cloud branch excludes `cloud/**`. Shares `src/shared/nodes.ts` through a path alias or a tiny build step copy.
- **Build:** TypeScript → one bundled file with `esbuild` → **Node.js Single Executable Application** (Node 22+, `--experimental-sea-config` plus `postject`). One file per target: `win-x64`, `win-arm64`, `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`.
- **CI:** a matrix job in `.github/workflows/ci.yml` (the box's `gh` token has `workflow` scope), run on version tags like the existing package jobs. Runners: `windows-latest`, `macos-latest`, `ubuntu-latest`, and an ARM Ubuntu runner. Publishes assets plus `SHA256SUMS` to a GitHub Release. Packaging jobs stay off for normal pushes, as today.
- **Commands:** `mybot-node pair --desk <url> --code ABCD-EFGH`, `run`, `status`, `config`, `install-service`, `uninstall-service`, `unpair`, `approvals`.
- **Run as a user service, not root:**
  - Windows: a per-user Scheduled Task "Elevate OS Node" at logon with restart on failure (no admin needed). A real Windows Service later if wanted.
  - macOS: `~/Library/LaunchAgents/com.christophersanz.mybot-node.plist` with `KeepAlive`.
  - Linux: `~/.config/systemd/user/mybot-node.service` (note `loginctl enable-linger` for running when logged out).
- **Config and data dirs:** `%APPDATA%\MyBotNode`, `~/Library/Application Support/MyBotNode`, `~/.config/mybot-node`.
- **Signing (a real cost and lead time):** Windows needs an Authenticode certificate to avoid SmartScreen warnings. macOS needs a Developer ID and notarization, otherwise Gatekeeper blocks the download. Until then, document `curl`/`irm` install with a checksum and `xattr -d com.apple.quarantine` on macOS. Budget this separately.
- **Alternative for Windows PCs that already run Elevate OS:** a `--node` mode of the existing Electron app, so those machines need no second install. It costs about 150 MB of resident memory for a helper, so keep it as an option, not the default.
- **Same computer as the desk:** pair the desk to itself over loopback for testing. The node route accepts loopback, so Phase 1 can be developed on one machine.

## 13. Build plan

Effort is rough engineer-days for one developer, including tests, assuming the design above is accepted. It excludes waiting on certificates and the cloud rebase.

| Phase | What ships | Effort | Depends on |
|---|---|---|---|
| **0. SSH backend** | Settings, Computer: a third mode "SSH to another computer" (host, user, key path) that writes `terminal.backend: ssh` plus the `.env` variables Hermes expects. No node. | 1–2 d | nothing |
| **1. Core: desk plus node plus exec** | Node agent (connect, hello, capabilities, exec, cancel, stream, timeouts); `NodeHub`; WS upgrade on `Companion`; roles; pairing with purpose and desk approval; signed requests; policy (ask/readonly/off, bot grants, ceiling); desk approval card; audit log; MCP tools `computers_list`, `computer_exec`, `computer_cancel`; stdio bridge re-read fix; `--bot` attribution; Settings, Computers pane (pair, list, revoke, pause all) | 10–14 d | Tailscale Serve WS spike on day 1 |
| **2. Phone, files, hardening** | `GET /api/approvals` + Approvals tab (PWA and Android); hash-bound approvals; fs tools (list, stat, read, write with sha256 and atomic rename); path edge cases; allow rules from the approval card; limits and rate limits; Activity view and CSV export | 6–9 d | 1 |
| **3. Packaging** | `node-agent/` build, SEA binaries for 3 OSs, install-service for each, checksum and release workflow, token in DPAPI/Keychain/secret-service, README and ACL guide | 5–8 d plus signing lead time | 1 |
| **4. Cloud relay** | Rebase PR #3 onto `main`. Add a desk producer API and a `node_msg` job kind to PR #2, E2E encrypted envelope, node as a second worker type, relay status in the Computers pane | 8–12 d | PR #2/#3 merged or rebased; Supabase and Vercel projects deployed (milestone M5 in `docs/CLOUD_PLAN.md`) |
| **5. Polish** | Target-side approvals; async/detached commands and `exec_wait`; optional pty and stdin; orchestrator-level "on computer X" planning; push notifications via the cloud; self-update with signature check | 6–10 d | 1 to 4 |

Total for a solid v1 (Phases 1 to 3): about 21–31 engineer-days. Phase 1 alone, usable by the owner on loopback and over Tailscale: 10–14 days.

### 13.1 Files to add or change

**Add (desk app, `src/`)**

- `src/shared/nodes.ts`: protocol types, limits, `canonicalJson`, `requestHash`, validators.
- `src/shared/node-policy.ts`: `NodePolicy`, `decide()`, path containment helpers, always-ask patterns. Pure, unit-tested.
- `src/hermes/node-store.ts`: `nodes.json` (schema 1), tokens as SHA-256 hashes, public keys, policies, `atomicWrite`; modelled on `mobile-store.ts`.
- `src/hermes/node-keys.ts`: desk Ed25519 key, sealed with `electronCipher`; sign and verify.
- `src/hermes/node-hub.ts`: live connections, request/response correlation, stream assembly, ack/flow control, cancel, timeouts, replay set. Transport-agnostic (`NodeTransport` interface) so Phase 4 reuses it.
- `src/hermes/node-audit.ts`: hash-chained JSONL writer and reader.
- `src/hermes/node-tools.ts`: the `computers_*` and `computer_*` tool definitions and handlers: grant check, policy, approval, hub call, output wrapping.
- `src/main/node-ws.ts`: WebSocket upgrade handling for `Companion`: auth, role check, `tailscale whois`, heartbeat.
- `src/renderer/components/ComputersPane.tsx`: list, pair, policy editor, activity, kill switch.
- `test/node-protocol.test.ts`, `node-policy.test.ts`, `node-hub.test.ts`, `node-pairing.test.ts`, `node-tools.test.ts`, `node-audit.test.ts`, `node-paths.test.ts`.

**Change**

- `src/main/mobile-server.ts`: `upgrade` handlers on both servers; `pairing.purpose`; role-aware bearer check; per-peer pair rate limit; `GET /api/approvals`; `POST /api/approval` takes `hash`; keep `/api/session` and others unchanged for phones.
- `src/hermes/mobile-store.ts`: `schema: 2`, `role`, migration that defaults existing devices to `phone`.
- `src/shared/mobile.ts`: add `NODE_WS_PATH`, node pairing expiry, per-peer `RateGate` keys.
- `src/hermes/mcp-server.ts`: per-tool `inputSchema`, `call(args, ctx)`; keep the old `{task}` tools working.
- `src/hermes/mcp-host.ts`: read `x-mybot-bot`, pass it to the handler.
- `src/hermes/stdio-bridge.ts`: `--bot` support; re-read `mcp-session.json` on failure and retry once.
- `src/main/index.ts`: parse `--bot`; construct `NodeStore`, `NodeHub`, `NodeTools`; register the new tools in the `handleMcp` context (around line 1321); IPC handlers (`nodes:*`) in the `wrap(...)` style; send `approval:pending` for bot-attributed approvals and show an OS notification; quit hook closes sockets.
- `src/hermes/computer.ts`: `saveComputerAccess()` writes or removes the `mcp_servers.mybot_computers` block; Phase 0 SSH mode.
- `src/hermes/service.ts`: a public method that posts an approval into a named bot's chat (generalising what `externalCall()` does for the orchestrator chat); never consults `autoReview` for node tools.
- `src/shared/types.ts`, `src/shared/api.ts`, `src/main/preload.ts`: `Remote computer` types and `DeskApi` methods.
- `src/renderer/components/SettingsScreen.tsx`: mount `ComputersPane`; `ComputerPane.tsx` or `BotEditDialog.tsx`: per-bot "Remote computers" switch and grants.
- `mobile/app.js`, `mobile/app.css`, `android/app/src/main/java/app/mybot/android/…`: Approvals tab.
- `README.md`: an accurate paragraph on what remote computers can do (`test/forbidden-calls.test.ts` already checks README honesty for the gateway and the Mobile port; add a similar check).
- `eslint.config.mjs`, `vitest.config.ts`, `tsconfig*.json`: exclude `node-agent/**` from the root build.
- `.github/workflows/ci.yml`: node-agent build matrix on tags and manual runs.

**Add (node package)**

- `node-agent/package.json`, `tsconfig.json`, `build.mjs`
- `node-agent/src/main.ts` (CLI), `connection.ts` (WS, backoff, wake handling), `verify.ts` (signature, nonce, expiry, hash), `exec.ts` (spawn, shells, env allowlist, tree kill, flow control), `fs.ts` (containment, read, atomic write), `ceiling.ts`, `audit.ts`, `service/windows.ts`, `service/macos.ts`, `service/linux.ts`, `secrets/*.ts`
- `node-agent/test/*`

## 14. Test plan

- Unit: protocol validators; `decide()` table tests for every row in 7.2; hash and signature round trips; replay and expiry; path containment including symlinks, junctions, case, UNC, ADS; env allowlist; output redaction and capping.
- Integration (CI, one process, loopback): fake desk and a real node over a real WebSocket: exec streaming, cancel, timeout, flow control, disconnect mid-run, token revoke, role separation (phone token refused), pairing purpose separation, 24-device cap does not evict nodes.
- Regression: `autoReview` allow line does not auto-approve a remote command; mail profile cannot be granted; the forbidden-strings test still passes.
- Manual on the user's PC (cannot be done from the build box): pair a second Windows PC over Tailscale, approve from the phone, run `npm test`, kill the node mid-run, sleep and wake the laptop, revoke from the desk.
- Security review before enabling file write: a second reader goes through `node-policy.ts`, `verify.ts` and `fs.ts`.

## 15. Open questions for the owner

1. Is Tailscale on every computer you want to control? If not, which ones need the cloud relay (Phase 4)?
2. Which operating systems, in priority order? (Assumed: Windows first, then macOS, then Linux.)
3. Should the Android app be able to create "always allow" rules, or approve once only? (Proposed: once only.)
4. Is it OK for a bot's output capture to stay off by default (commands logged, outputs not)?
5. Should the desk PC itself also appear as a "computer" so a bot can use one tool for local and remote commands?
6. Who buys the Windows signing certificate and the Apple Developer ID, and when?

## 16. What I did and did not verify

- Read on `main` at `cf262f2`: `src/main/mobile-server.ts`, `src/hermes/mobile-store.ts`, `src/shared/mobile.ts`, `mcp-host.ts`, `mcp-server.ts`, `stdio-bridge.ts`, `claude-desktop.ts`, `service.ts` (approvals, `externalCall`), `gateway.ts` (approval handling), `computer.ts`, `guard.ts`, `protected.ts`, `redact.ts`, `secret-box.ts`, `password-vault.ts`, `shared/registry.ts`, `shared/review.ts`, `shared/planner.ts`, `test/forbidden-calls.test.ts`, `electron-builder.yml`, `ci.yml`.
- Read on the cloud branches: `docs/CLOUD_PLAN.md`, `docs/CLAUDE_*.md`, `src/shared/cloud.ts`, `src/worker/*`, `cloud/lib/worker-api.ts`, `worker-protocol.ts`, `events.ts`, `limits.ts`, the Supabase migration.
- Hermes behaviour (`mcp_servers`, `terminal.backend: ssh`) is from Hermes' public documentation, not from running it.
- Not run: any of the proposed code. The Tailscale Serve WebSocket pass-through is an assumption to confirm in Phase 1.
