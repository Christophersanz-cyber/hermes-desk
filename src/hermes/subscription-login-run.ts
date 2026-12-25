import { spawn } from "node:child_process";
import { extractLoginUrl, loginCliArgs, type SubscriptionLoginProvider, type SubscriptionLoginResult } from "../shared/subscription-login";
import { loginTerminalPlans } from "../shared/subscription-auth";
import { readSubscriptionAuth, spawnCli, whereCommandOutput } from "./subscription-cli";

type OpenExternal = (url: string) => Promise<void>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openTerminalFallback(provider: SubscriptionLoginProvider): Promise<boolean> {
  const command = provider === "chatgpt" ? "codex" : provider === "grok" ? "grok" : "claude";
  const whereOutput = process.platform === "win32" ? await whereCommandOutput(command) : "";
  for (const plan of loginTerminalPlans(command, process.platform, whereOutput)) {
    const opened = await new Promise<boolean>((resolve) => {
      const child = spawn(plan.file, plan.args, { shell: false, detached: true, stdio: "ignore", windowsHide: false });
      child.once("error", () => resolve(false));
      child.once("spawn", () => { child.unref(); resolve(true); });
    });
    if (opened) return true;
  }
  return false;
}

export async function runSubscriptionLogin(options: {
  provider: SubscriptionLoginProvider;
  openExternal: OpenExternal;
  onStatus?: (message: string) => void;
  timeoutMs?: number;
}): Promise<SubscriptionLoginResult> {
  const launch = loginCliArgs(options.provider);
  const timeoutMs = options.timeoutMs ?? 90_000;
  options.onStatus?.(options.provider === "claude" ? "Opening Claude sign-in…" : "Opening sign-in…");

  let collected = "";
  let openedUrl: string | null = null;
  const child = spawn(launch.file, launch.args, {
    shell: false,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const onChunk = (chunk: Buffer) => {
    collected += chunk.toString("utf8");
    const url = extractLoginUrl(collected);
    if (url && !openedUrl) {
      openedUrl = url;
      options.onStatus?.(options.provider === "claude" ? "Opening Claude sign-in…" : "Opening sign-in…");
      void options.openExternal(url);
    }
  };
  child.stdout?.on("data", onChunk);
  child.stderr?.on("data", onChunk);

  const started = Date.now();
  let missing = false;
  child.once("error", () => { missing = true; });

  while (Date.now() - started < timeoutMs) {
    if (missing) break;
    const auth = await readSubscriptionAuth(spawnCli);
    const state = options.provider === "chatgpt" ? auth.chatgpt : options.provider === "grok" ? auth.grok : auth.claude;
    if (state === "signed-in") {
      try { child.kill(); } catch { /* already exited */ }
      return { ok: true, signedIn: true, openedUrl, message: "Signed in" };
    }
    await sleep(1500);
  }

  try { child.kill(); } catch { /* already exited */ }

  if (!openedUrl) {
    const terminal = await openTerminalFallback(options.provider);
    if (!terminal) {
      return { ok: false, signedIn: false, openedUrl: null, message: "Claude sign-in could not start. Install the Claude CLI, then try Sign in again." };
    }
    options.onStatus?.("Finish Claude sign-in in the browser, then return here.");
  }

  const auth = await readSubscriptionAuth(spawnCli);
  const state = options.provider === "chatgpt" ? auth.chatgpt : options.provider === "grok" ? auth.grok : auth.claude;
  return {
    ok: true,
    signedIn: state === "signed-in",
    openedUrl,
    message: state === "signed-in" ? "Signed in" : "Finish sign-in in the browser. Elevate OS will re-check automatically.",
  };
}
