#!/usr/bin/env node
/**
 * Times host probes and one-word Claude turns. Prints median and p90 only.
 * Run on the Windows machine (Elevation). Never prints prompts, replies, or keys.
 *
 *   node scripts/bench-turn.mjs
 *   node scripts/bench-turn.mjs --warm
 */
import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";

const RUNS = 5;
const NAMES = ["claude", "codex", "grok", "cursor-agent", "docker", "tailscale"];

function percentile(samples, p) {
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function report(label, samples) {
  if (!samples.length) {
    console.log(`${label}: not measured`);
    return;
  }
  const median = Math.round(percentile(samples, 50));
  const p90 = Math.round(percentile(samples, 90));
  console.log(`${label} n=${samples.length} median=${median}ms p90=${p90}ms`);
}

function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, { shell: false, windowsHide: true, stdio: "ignore" });
    } catch {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, timeoutMs);
    child.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

async function probeOnce() {
  const locator = process.platform === "win32" ? "where.exe" : "which";
  const started = performance.now();
  const jobs = NAMES.map((name) => run(locator, [name], 4_000));
  if (process.platform === "win32") {
    jobs.push(run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "exit 0"], 8_000));
    jobs.push(run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "exit 0"], 8_000));
  }
  jobs.push(fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(400) }).then(() => true, () => false));
  await Promise.all(jobs);
  return performance.now() - started;
}

async function timed(runs, fn) {
  const samples = [];
  for (let i = 0; i < runs; i += 1) samples.push(await fn());
  return samples;
}

async function commandExists(command) {
  const locator = process.platform === "win32" ? "where.exe" : "which";
  return run(locator, [command], 4_000);
}

function claudeCommand() {
  return process.platform === "win32" ? "claude.cmd" : "claude";
}

async function claudeOnce(partial) {
  const command = claudeCommand();
  const args = ["-p", "--output-format", "json"];
  if (partial) args.push("--include-partial-messages");
  args.push("ok");
  const started = performance.now();
  const ok = await run(command, args, 60_000);
  if (!ok) return null;
  return performance.now() - started;
}

async function main() {
  const cold = await timed(RUNS, () => probeOnce());
  report("probe cold", cold);
  let memo = null;
  await probeOnce().then((value) => { memo = value; });
  const warm = await timed(RUNS, async () => {
    const started = performance.now();
    if (memo == null) memo = await probeOnce();
    return performance.now() - started;
  });
  report("probe warm", warm);
  if (process.platform !== "win32") console.log("credential reads: not measured (not Windows)");

  const claude = claudeCommand();
  const present = await commandExists(claude);
  if (!present) {
    report("claude cold", []);
    report("claude partial", []);
    if (process.argv.includes("--warm")) console.log("claude warm: not measured");
    return;
  }
  const plain = (await timed(RUNS, () => claudeOnce(false))).filter((sample) => sample != null);
  const partial = (await timed(RUNS, () => claudeOnce(true))).filter((sample) => sample != null);
  report("claude cold", plain);
  report("claude partial", partial);
  if (process.argv.includes("--warm")) {
    const warm = await warmTurns(claude);
    if (!warm) console.log("claude warm: not measured");
    else report("claude warm", warm);
  }
}

async function warmTurns(command) {
  const child = spawn(command, [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
  ], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let buf = "";
  let waiting = null;
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim().startsWith("{") || !waiting) continue;
      try {
        const row = JSON.parse(line);
        if (row.type === "result") {
          const done = waiting;
          waiting = null;
          done(true);
        }
      } catch {
        /* A partial line is held until the next chunk. */
      }
    }
  });
  const turn = () => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 20_000);
    waiting = (ok) => {
      clearTimeout(timer);
      resolve(ok);
    };
    const line = `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: "ok" }] } })}\n`;
    child.stdin.write(line);
  });
  const samples = [];
  try {
    for (let i = 0; i < RUNS; i += 1) {
      const started = performance.now();
      const ok = await turn();
      if (!ok) return null;
      samples.push(performance.now() - started);
    }
    return samples;
  } catch {
    return null;
  } finally {
    child.kill();
  }
}

await main();
