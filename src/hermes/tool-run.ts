import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { claudeAccessArgs, codexAccessArgs, grokAccessArgs, DEFAULT_BRAIN_ACCESS, extraReadRoots, type BrainAccessLevel } from "../shared/brain-access";
import { canonicalClaudeModel } from "../shared/brain";
import { endpointAllowed } from "../shared/registry";
import { claudeMcpConfig, codexMcpLaunch, usableMcpServers, type SessionMcpServer } from "../shared/session-mcp";
import { isWindowsCli, programBase, programMissing, windowsSubscriptionLaunch } from "../shared/subscription-auth";
import { brainReadDirs, brainWorkdir, whereCommandOutput } from "./subscription-cli";
import { redact } from "./redact";

export function planToolSpawn(command: string, args: string[], whereOutput: string, platform = process.platform): { file: string; args: string[]; verbatim: boolean } {
  const base = programBase(command);
  if (platform === "win32" && isWindowsCli(base)) return windowsSubscriptionLaunch(base, args, whereOutput);
  return { file: command, args, verbatim: false };
}

export function cliInvocation(command: string, model: string, text: string, mcpFile = "", access: BrainAccessLevel = DEFAULT_BRAIN_ACCESS): { file: string; args: string[]; input: string } {
  const base = programBase(command);
  const task = text.slice(0, 8000);
  const config = mcpFile && !mcpFile.includes("\0") ? ["--mcp-config", mcpFile] : [];
  if (base === "claude") {
    const args = ["-p", "--output-format", "text", ...config];
    const modelId = canonicalClaudeModel(model);
    if (modelId) args.push("--model", modelId);
    args.push(...claudeAccessArgs(access, brainReadDirs(extraReadRoots(process.env))));
    return { file: command, args, input: task };
  }
  if (base === "codex") return { file: command, args: ["exec", ...codexAccessArgs(access, brainReadDirs(extraReadRoots(process.env))), task], input: "" };
  if (base === "grok") {
    return { file: command, args: ["--no-auto-update", "--no-alt-screen", ...grokAccessArgs(access), "--output-format", "json", "-p", task], input: "" };
  }
  if (base === "cursor-agent") return { file: command, args: [...config, "-p", task], input: "" };
  return { file: command, args: [task], input: "" };
}

export async function runCommand(command: string, model: string, text: string, signal?: AbortSignal, servers: SessionMcpServer[] = [], access: BrainAccessLevel = DEFAULT_BRAIN_ACCESS): Promise<string> {
  const base = programBase(command);
  const usable = usableMcpServers(servers);
  const codex = base === "codex" ? codexMcpLaunch(usable) : { args: [], env: {} };
  const dir = usable.length && base !== "codex" ? mkdtempSync(path.join(tmpdir(), "mybot-mcp-")) : "";
  const mcpFile = dir ? path.join(dir, "mcp.json") : "";
  if (mcpFile) writeFileSync(mcpFile, claudeMcpConfig(servers), { mode: 0o600 });
  const call = cliInvocation(command, model, text, mcpFile, access);
  if (base === "codex" && codex.args.length) {
    call.args = ["exec", ...codexAccessArgs(access, brainReadDirs(extraReadRoots(process.env))), ...codex.args, text.slice(0, 8000)];
  }
  const whereOutput = process.platform === "win32" && isWindowsCli(base) ? await whereCommandOutput(base) : "";
  const launch = planToolSpawn(command, call.args, whereOutput, process.platform);
  return new Promise((resolve, reject) => {
    const cwd = brainWorkdir();
    const child = spawn(launch.file, launch.args, {
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: launch.verbatim,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...codex.env },
      ...(cwd ? { cwd } : {}),
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("That tool took too long."));
    }, 120_000);
    const stop = () => {
      child.kill();
    };
    signal?.addEventListener("abort", stop);
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < 200_000) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 40_000) stderr += chunk.toString("utf8");
    });
    const cleanup = () => {
      if (dir) rmSync(dir, { recursive: true, force: true });
    };
    child.on("error", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      cleanup();
      reject(new Error("That program is not installed."));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      cleanup();
      if (signal?.aborted) {
        reject(new Error("Cancelled."));
        return;
      }
      const output = redact(stdout.trim() || stderr.trim());
      if (programMissing(`${stdout}\n${stderr}`, code)) {
        reject(new Error("That program is not installed."));
        return;
      }
      if (code && !output) {
        reject(new Error("That program did not finish."));
        return;
      }
      resolve(output || "The program finished without any text.");
    });
    if (call.input) child.stdin.write(call.input);
    child.stdin.end();
  });
}

export async function postTool(endpoint: string, invoke: "http" | "mcp", input: string, signal?: AbortSignal): Promise<string> {
  if (!endpointAllowed(endpoint)) throw new Error("That address is not allowed.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  const body = invoke === "mcp"
    ? { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "run", arguments: { input: input.slice(0, 8000) } } }
    : { input: input.slice(0, 8000) };
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await response.text();
    if (!response.ok) throw new Error("The tool did not accept the request.");
    return redact(raw).slice(0, 4000) || "The tool returned an empty body.";
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
