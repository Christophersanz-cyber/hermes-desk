export type AuthView = "signed-in" | "signed-out" | "missing";

export const WINDOWS_CLI_NAMES = ["claude", "codex", "grok", "cursor-agent"] as const;
export type WindowsCliName = (typeof WINDOWS_CLI_NAMES)[number];

export function isWindowsCli(name: string): name is WindowsCliName {
  return (WINDOWS_CLI_NAMES as readonly string[]).includes(name);
}

export function programBase(command: string): string {
  return command.replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat)$/i, "").toLowerCase();
}

export function programMissing(text: string, code: number | null): boolean {
  if (code === 9009) return true;
  return /is not recognized/i.test(text);
}

export function readAuthState(text: string, code: number | null, missing: boolean): AuthView {
  if (missing || programMissing(text, code)) return "missing";
  const body = text.toLowerCase();
  if (/"loggedin"\s*:\s*false/.test(body) || /"logged_in"\s*:\s*false/.test(body)) return "signed-out";
  if (/"loggedin"\s*:\s*true/.test(body) || /"logged_in"\s*:\s*true/.test(body)) return "signed-in";
  if (/not logged in|not signed in|logged out|authentication required/.test(body)) return "signed-out";
  if (/\blogged in\b|\bsigned in\b/.test(body)) return "signed-in";
  return code === 0 ? "signed-in" : "signed-out";
}

/**
 * What `claude auth status` / `codex login status` actually said.
 * A non-zero exit, a 401/403, or the substring "sign" is not a sign-out.
 */
export function authFromProbe(text: string, code: number | null, missing: boolean): AuthView | "unknown" {
  if (missing || programMissing(text, code)) return "missing";
  const body = text.toLowerCase();
  if (/"loggedin"\s*:\s*false/.test(body) || /"logged_in"\s*:\s*false/.test(body)) return "signed-out";
  if (/"loggedin"\s*:\s*true/.test(body) || /"logged_in"\s*:\s*true/.test(body)) return "signed-in";
  if (/not logged in|not signed in|logged out/.test(body)) return "signed-out";
  if (/\blogged in\b|\bsigned in\b/.test(body)) return "signed-in";
  if (code === 0) return "signed-in";
  return "unknown";
}

export function authStatusLabel(state: AuthView): string {
  if (state === "signed-in") return "Signed in";
  if (state === "missing") return "Not installed";
  return "Signed out";
}

export function quoteCmdArg(value: string): string {
  if (value.length === 0) return "\"\"";
  if (/[\s"&|<>^%]/.test(value)) return `"${value.replace(/"/g, "\"\"")}"`;
  return value;
}

export function windowsCmdFromWhere(name: WindowsCliName, whereOutput: string): string | null {
  const cmd = `${name}.cmd`.toLowerCase();
  const exe = `${name}.exe`.toLowerCase();
  const bat = `${name}.bat`.toLowerCase();
  let command: string | null = null;
  let executable: string | null = null;
  let batch: string | null = null;
  for (const raw of whereOutput.split(/\r?\n/)) {
    const line = raw.trim().replace(/^"+|"+$/g, "");
    const lower = line.toLowerCase();
    if (!line || lower.endsWith(".ps1") || lower.includes(".ps1")) continue;
    const base = lower.replace(/^.*[\\/]/, "");
    if (base === cmd && !command) command = line;
    else if (base === exe && !executable) executable = line;
    else if (base === bat && !batch) batch = line;
  }
  return command ?? executable ?? batch;
}

export function windowsSubscriptionLaunch(name: WindowsCliName, args: string[], whereOutput: string): { file: string; args: string[]; verbatim: boolean } {
  const found = windowsCmdFromWhere(name, whereOutput);
  const target = found ?? `${name}.cmd`;
  if (/\.exe$/i.test(target)) return { file: target, args, verbatim: false };
  const command = [target, ...args].map(quoteCmdArg).join(" ");
  return { file: "cmd.exe", args: ["/d", "/s", "/c", `"${command}"`], verbatim: true };
}

export function loginTerminalPlans(command: "claude" | "codex" | "grok", platform = "win32", whereOutput = ""): { file: string; args: string[] }[] {
  const title = command === "claude" ? "Claude sign in" : command === "grok" ? "Grok sign in" : "Codex sign in";
  const child = command === "claude" ? ["auth", "login"] : ["login"];
  if (platform === "win32") {
    const target = windowsCmdFromWhere(command, whereOutput) ?? `${command}.cmd`;
    const line = [target, ...child].map(quoteCmdArg).join(" ");
    return [
      { file: "wt.exe", args: ["-w", "0", "nt", "--", "cmd.exe", "/d", "/k", line] },
      { file: "cmd.exe", args: ["/d", "/c", "start", title, "cmd.exe", "/d", "/k", line] },
    ];
  }
  return [
    { file: "x-terminal-emulator", args: ["-T", title, "-e", command, ...child] },
    { file: "gnome-terminal", args: ["--title", title, "--", command, ...child] },
    { file: "xterm", args: ["-T", title, "-e", command, ...child] },
  ];
}
