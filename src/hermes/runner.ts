import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { assertHermesArgs } from "./guard.js";
import { redact } from "./redact.js";

export type RunResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export type Runner = {
  run(args: string[], timeoutMs: number): Promise<RunResult>;
};

const KEEP_ENV = [
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "USERPROFILE",
  "HOME",
  "HOMEDRIVE",
  "HOMEPATH",
  "LOCALAPPDATA",
  "APPDATA",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "USERNAME",
  "USER",
  "LOGNAME",
  "SystemRoot",
];

export function childEnv(hermesHome: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { HERMES_HOME: hermesHome };
  for (const key of KEEP_ENV) {
    if (base[key]) env[key] = base[key];
  }
  return env;
}

export function createProcessRunner(bin: string, hermesHome: string): Runner {
  return {
    run(args, timeoutMs) {
      assertHermesArgs(args);
      if (!bin || !existsSync(bin)) {
        return Promise.resolve({
          code: 127,
          stdout: "",
          stderr: "Hermes was not found at the path in Settings.",
        });
      }
      return new Promise((resolve) => {
        const child = spawn(bin, args, {
          windowsHide: true,
          shell: false,
          env: childEnv(hermesHome),
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        const take = (into: "out" | "err", chunk: Buffer) => {
          const next = chunk.toString("utf8");
          if (into === "out") {
            if (stdout.length < 1_000_000) stdout += next;
          } else if (stderr.length < 200_000) stderr += next;
        };
        child.stdout.on("data", (chunk) => take("out", chunk));
        child.stderr.on("data", (chunk) => take("err", chunk));
        const timer = setTimeout(() => {
          child.kill();
          resolve({ code: 124, stdout, stderr: `${stderr}\nHermes took too long.`.trim() });
        }, timeoutMs);
        child.on("error", (error) => {
          clearTimeout(timer);
          resolve({ code: 127, stdout, stderr: redact(error.message) });
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          resolve({ code: code ?? 1, stdout, stderr });
        });
      });
    },
  };
}
