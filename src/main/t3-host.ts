import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { clearT3Token, readT3Token, writeT3Token } from "./credentials";
import { describeDesktopLaunch, findDesktopApp, type DesktopLaunch } from "../shared/desktop-app";
import {
  issueT3Token,
  probeT3,
  readT3Runtime,
  rememberT3Sessions,
  resolveT3Cli,
  revokeT3Sessions,
  runT3Job,
  type T3Spawn,
} from "../hermes/t3-client";
import type { T3Capabilities, T3Job, T3Status } from "../shared/t3";

function whereOutput(name: string, platform: string): string {
  const file = platform === "win32" ? "where.exe" : "which";
  const result = spawnSync(file, [name], { encoding: "utf8", windowsHide: true, shell: false });
  return typeof result.stdout === "string" ? result.stdout : "";
}

function spawnT3(launch: { file: string; args: string[]; verbatim: boolean }, stdin: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(launch.file, launch.args, {
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: launch.verbatim,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", () => reject(new Error("The T3 command was not found.")));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(stdin);
    child.stdin.end();
  });
}

function startDesktop(id: string): Promise<DesktopLaunch> {
  const file = findDesktopApp(id, existsSync, process.env);
  const plan = describeDesktopLaunch(id, file);
  if (!plan.opened || !plan.file) return Promise.resolve(plan);
  return new Promise((resolve) => {
    const child = spawn(plan.file, [], { detached: true, stdio: "ignore", windowsHide: false });
    child.on("error", () => resolve({ ...plan, opened: false, detail: "T3 Code could not be opened." }));
    child.once("spawn", () => { child.unref(); resolve(plan); });
  });
}

export function createT3Host(options: { dataDir: string; env?: NodeJS.ProcessEnv; spawnImpl?: T3Spawn; fetchImpl?: typeof fetch }) {
  const env = options.env ?? process.env;
  const platform = process.platform;
  const home = env.USERPROFILE || env.HOME || os.homedir();
  const cache: { capabilities?: { at: number; value: T3Capabilities } } = {};
  const spawnImpl = options.spawnImpl ?? spawnT3;
  rememberT3Sessions(options.dataDir);

  const deps = () => ({
    platform,
    env,
    home,
    dataDir: options.dataDir,
    fetchImpl: options.fetchImpl,
    cache,
    readRuntime: () => readT3Runtime(home),
    resolveCli: () => resolveT3Cli({ platform, env, exists: existsSync, where: (name) => whereOutput(name, platform) }),
    appInstalled: () => Boolean(findDesktopApp("t3", existsSync, env)),
    spawn: spawnImpl,
    readToken: () => readT3Token(),
    writeToken: (token: string) => writeT3Token(token),
    clearToken: () => clearT3Token(),
    startApp: async () => (await startDesktop("t3")).opened,
  });

  return {
    status(): Promise<T3Status> {
      return probeT3(deps());
    },
    async connect(): Promise<T3Status> {
      const current = deps();
      const cli = current.resolveCli?.() ?? "";
      if (!cli) return probeT3(current);
      const token = await issueT3Token(spawnImpl, cli, platform);
      await writeT3Token(token);
      return probeT3(deps());
    },
    async disconnect(): Promise<T3Status> {
      const current = deps();
      const cli = current.resolveCli?.() ?? "";
      if (cli) await revokeT3Sessions(spawnImpl, cli, platform).catch(() => undefined);
      await clearT3Token();
      cache.capabilities = undefined;
      return probeT3(deps());
    },
    open(): Promise<DesktopLaunch> {
      return startDesktop("t3");
    },
    run(job: T3Job): Promise<string> {
      return runT3Job(deps(), job);
    },
  };
}
