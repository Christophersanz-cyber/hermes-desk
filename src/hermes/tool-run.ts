import { spawn } from "node:child_process";
import { endpointAllowed } from "../shared/registry";
import { redact } from "./redact";

export function cliInvocation(command: string, model: string, text: string): { file: string; args: string[]; input: string } {
  const base = command.replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
  const task = text.slice(0, 8000);
  if (base === "claude") {
    const args = ["-p", "--output-format", "text"];
    if (model) args.push("--model", model);
    return { file: command, args, input: task };
  }
  if (base === "codex") return { file: command, args: ["exec", task], input: "" };
  if (base === "cursor-agent") return { file: command, args: ["-p", task], input: "" };
  return { file: command, args: [task], input: "" };
}

export function runCommand(command: string, model: string, text: string, signal?: AbortSignal): Promise<string> {
  const call = cliInvocation(command, model, text);
  return new Promise((resolve, reject) => {
    const child = spawn(call.file, call.args, { shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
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
    child.on("error", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      reject(new Error("That program is not installed."));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      if (signal?.aborted) {
        reject(new Error("Cancelled."));
        return;
      }
      const output = redact(stdout.trim() || stderr.trim());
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
