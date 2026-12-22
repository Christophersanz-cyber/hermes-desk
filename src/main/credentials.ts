import { spawn } from "node:child_process";
import { invalidateHostModels } from "../hermes/model-cache";
import { CREDENTIAL_TARGET } from "../shared/updates";

const PRESENCE_TTL_MS = 30_000;

type Presence = { at: number; present: boolean };
const presenceCache = new Map<string, Presence>();
const presenceFlight = new Map<string, Promise<{ present: boolean; key: string }>>();

export function invalidateKeyPresence(): void {
  presenceCache.clear();
  presenceFlight.clear();
}

/**
 * Read-through cache of whether a Credential Manager target has a secret.
 * The secret itself is returned only to the caller that just read it, and is not stored.
 */
export async function cachedKeyPresence(
  target: string,
  read: () => Promise<string | null>,
  now: () => number = Date.now,
): Promise<{ present: boolean; key: string }> {
  const hit = presenceCache.get(target);
  if (hit && now() - hit.at < PRESENCE_TTL_MS) return { present: hit.present, key: "" };
  const pending = presenceFlight.get(target);
  if (pending) return pending;
  const run = (async () => {
    const key = (await read())?.trim() || "";
    presenceCache.set(target, { at: now(), present: key.length > 0 });
    return { present: key.length > 0, key };
  })();
  presenceFlight.set(target, run);
  try {
    return await run;
  } finally {
    if (presenceFlight.get(target) === run) presenceFlight.delete(target);
  }
}

function wroteKey(): void {
  invalidateKeyPresence();
  invalidateHostModels();
}

const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$action = $args[0]",
  "$target = $args[1]",
  "$secret = [Console]::In.ReadToEnd()",
  "Add-Type -TypeDefinition @'",
  "using System;",
  "using System.Runtime.InteropServices;",
  "public class MyBotCred {",
  "  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]",
  "  public class CREDENTIAL {",
  "    public uint Flags;",
  "    public uint Type;",
  "    public string TargetName;",
  "    public string Comment;",
  "    public long LastWritten;",
  "    public uint CredentialBlobSize;",
  "    public IntPtr CredentialBlob;",
  "    public uint Persist;",
  "    public uint AttributeCount;",
  "    public IntPtr Attributes;",
  "    public string TargetAlias;",
  "    public string UserName;",
  "  }",
  "  [DllImport(\"advapi32\", CharSet=CharSet.Unicode, SetLastError=true)]",
  "  public static extern bool CredWrite(CREDENTIAL credential, uint flags);",
  "  [DllImport(\"advapi32\", CharSet=CharSet.Unicode, SetLastError=true)]",
  "  public static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);",
  "  [DllImport(\"advapi32\", SetLastError=true)]",
  "  public static extern bool CredFree(IntPtr credential);",
  "  [DllImport(\"advapi32\", CharSet=CharSet.Unicode, SetLastError=true)]",
  "  public static extern bool CredDelete(string target, uint type, uint flags);",
  "}",
  "'@",
  "if ($action -eq 'write') {",
  "  $bytes = [Text.Encoding]::UTF8.GetBytes($secret)",
  "  $blob = [Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)",
  "  [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $blob, $bytes.Length)",
  "  $cred = New-Object MyBotCred+CREDENTIAL",
  "  $cred.Type = 1",
  "  $cred.TargetName = $target",
  "  $cred.CredentialBlobSize = [uint32]$bytes.Length",
  "  $cred.CredentialBlob = $blob",
  "  $cred.Persist = 2",
  "  $cred.UserName = 'My Bot'",
  "  $ok = [MyBotCred]::CredWrite($cred, 0)",
  "  [Runtime.InteropServices.Marshal]::FreeHGlobal($blob)",
  "  if (-not $ok) { throw 'Could not store the token.' }",
  "  exit 0",
  "}",
  "if ($action -eq 'delete') {",
  "  [MyBotCred]::CredDelete($target, 1, 0) | Out-Null",
  "  exit 0",
  "}",
  "$ptr = [IntPtr]::Zero",
  "$ok = [MyBotCred]::CredRead($target, 1, 0, [ref]$ptr)",
  "if (-not $ok -or $ptr -eq [IntPtr]::Zero) { exit 0 }",
  "$cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][MyBotCred+CREDENTIAL])",
  "$size = [int]$cred.CredentialBlobSize",
  "if ($size -gt 0) {",
  "  $bytes = New-Object byte[] $size",
  "  [Runtime.InteropServices.Marshal]::Copy($cred.CredentialBlob, $bytes, 0, $size)",
  "  [Console]::Out.Write([Text.Encoding]::UTF8.GetString($bytes))",
  "}",
  "[MyBotCred]::CredFree($ptr) | Out-Null",
  "exit 0",
].join("\n");

export function powershellArgs(action: "read" | "write" | "delete", target: string): string[] {
  const script = SCRIPT
    .replace("$action = $args[0]", `$action = '${action}'`)
    .replace("$target = $args[1]", `$target = '${target.replace(/'/g, "''")}'`);
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded];
}

type Launch = (command: string, args: string[], stdin: string) => Promise<{ code: number; stdout: string; stderr: string }>;

export async function exchangeCredential(action: "read" | "write" | "delete", target: string, secret: string, launch: Launch): Promise<string | null> {
  const args = powershellArgs(action, target);
  if (secret && args.some((arg) => arg.includes(secret))) throw new Error("The token must stay off the command line.");
  const result = await launch("powershell.exe", args, action === "write" ? secret : "");
  if (secret && (result.stderr.includes(secret) || result.stdout.includes(secret) && action === "write")) {
    throw new Error(action === "write" ? "Elevate OS could not store the GitHub token." : "Elevate OS could not read the GitHub token.");
  }
  if (result.code !== 0) throw new Error(action === "write" ? "Elevate OS could not store the GitHub token." : "Elevate OS could not read the GitHub token.");
  const value = result.stdout.trim();
  return value || null;
}

export function launchPowerShell(command: string, args: string[], stdin: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", () => reject(new Error("Elevate OS could not open Credential Manager.")));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(stdin);
    child.stdin.end();
  });
}

export async function readUpdateToken(envToken: string | undefined): Promise<string | null> {
  if (process.platform === "win32") {
    try {
      const saved = await exchangeCredential("read", CREDENTIAL_TARGET, "", launchPowerShell);
      if (saved) return saved;
    } catch {
      // A missing Credential Manager entry falls through to the environment.
    }
  }
  const fromEnv = envToken?.trim();
  return fromEnv || null;
}

export async function writeUpdateToken(secret: string): Promise<void> {
  if (process.platform !== "win32") throw new Error("GitHub tokens are stored in Windows Credential Manager.");
  await exchangeCredential("write", CREDENTIAL_TARGET, secret, launchPowerShell);
}

export const ANTHROPIC_TARGET = "My Bot Anthropic";

export async function readAnthropicKey(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  try {
    return await exchangeCredential("read", ANTHROPIC_TARGET, "", launchPowerShell);
  } catch {
    return null;
  }
}

export async function writeAnthropicKey(secret: string): Promise<void> {
  if (process.platform !== "win32") throw new Error("The Anthropic key is stored in Windows Credential Manager.");
  await exchangeCredential("write", ANTHROPIC_TARGET, secret, launchPowerShell);
  wroteKey();
}

export async function clearAnthropicKey(): Promise<void> {
  if (process.platform !== "win32") return;
  await exchangeCredential("delete", ANTHROPIC_TARGET, "", launchPowerShell);
  wroteKey();
}

export const CURSOR_TARGET = "My Bot Cursor";

export async function readCursorKey(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  try {
    return await exchangeCredential("read", CURSOR_TARGET, "", launchPowerShell);
  } catch {
    return null;
  }
}

export async function writeCursorKey(secret: string): Promise<void> {
  if (process.platform !== "win32") throw new Error("The Cursor key is stored in Windows Credential Manager.");
  await exchangeCredential("write", CURSOR_TARGET, secret, launchPowerShell);
}

export async function clearCursorKey(): Promise<void> {
  if (process.platform !== "win32") return;
  await exchangeCredential("delete", CURSOR_TARGET, "", launchPowerShell);
}

export const T3_TARGET = "My Bot T3 Code";

export async function readT3Token(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  try {
    return await exchangeCredential("read", T3_TARGET, "", launchPowerShell);
  } catch {
    return null;
  }
}

export async function writeT3Token(secret: string): Promise<void> {
  if (process.platform !== "win32") throw new Error("The T3 token is stored in Windows Credential Manager.");
  await exchangeCredential("write", T3_TARGET, secret, launchPowerShell);
}

export async function clearT3Token(): Promise<void> {
  if (process.platform !== "win32") return;
  await exchangeCredential("delete", T3_TARGET, "", launchPowerShell);
}

export const OPENAI_TARGET = "My Bot OpenAI";

export async function readOpenAIKey(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  try {
    return await exchangeCredential("read", OPENAI_TARGET, "", launchPowerShell);
  } catch {
    return null;
  }
}

export async function writeOpenAIKey(secret: string): Promise<void> {
  if (process.platform !== "win32") throw new Error("The OpenAI key is stored in Windows Credential Manager.");
  await exchangeCredential("write", OPENAI_TARGET, secret, launchPowerShell);
  wroteKey();
}

export async function clearOpenAIKey(): Promise<void> {
  if (process.platform !== "win32") return;
  await exchangeCredential("delete", OPENAI_TARGET, "", launchPowerShell);
  wroteKey();
}
