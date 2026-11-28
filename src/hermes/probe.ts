import type { CommandRunner } from "./computer";
import { ollamaModels } from "./ollama";
import type { HostProbe } from "../shared/registry";

async function exists(run: CommandRunner, file: string): Promise<boolean> {
  const locator = process.platform === "win32" ? "where.exe" : "which";
  try {
    const result = await run(locator, [file], 4000);
    return result.code === 0 && result.stdout.trim().length > 0;
  } catch {
    return false;
  }
}

export async function probeHost(run: CommandRunner, hermes: boolean): Promise<HostProbe> {
  const [claudeCli, codexCli, grokCli, cursorAgentCli, dockerCli, tailscaleCli, ollama] = await Promise.all([
    exists(run, "claude"),
    exists(run, "codex"),
    exists(run, "grok"),
    exists(run, "cursor-agent"),
    exists(run, "docker"),
    exists(run, "tailscale"),
    ollamaModels().then((item) => item.installed).catch(() => false),
  ]);
  return { claudeCli, codexCli, grokCli, cursorAgentCli, dockerCli, tailscaleCli, ollama, hermes, anthropicKey: false, cursorKey: false };
}
