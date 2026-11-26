export type AuthView = "signed-in" | "signed-out" | "missing";

export function readAuthState(text: string, code: number | null, missing: boolean): AuthView {
  if (missing) return "missing";
  const body = text.toLowerCase();
  if (/"loggedin"\s*:\s*false/.test(body) || /"logged_in"\s*:\s*false/.test(body)) return "signed-out";
  if (/"loggedin"\s*:\s*true/.test(body) || /"logged_in"\s*:\s*true/.test(body)) return "signed-in";
  if (/not logged in|not signed in|logged out|authentication required/.test(body)) return "signed-out";
  if (/\blogged in\b|\bsigned in\b/.test(body)) return "signed-in";
  return code === 0 ? "signed-in" : "signed-out";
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

export function windowsCmdFromWhere(name: "claude" | "codex", whereOutput: string): string | null {
  const want = `${name}.cmd`.toLowerCase();
  for (const raw of whereOutput.split(/\r?\n/)) {
    const line = raw.trim().replace(/^"+|"+$/g, "");
    const lower = line.toLowerCase();
    if (!line || lower.endsWith(".ps1") || lower.includes(".ps1")) continue;
    if (lower.endsWith(want)) return line;
  }
  return null;
}

export function windowsSubscriptionLaunch(name: "claude" | "codex", args: string[], whereOutput: string): { file: string; args: string[]; verbatim: true } {
  const found = windowsCmdFromWhere(name, whereOutput);
  const target = found ?? `${name}.cmd`;
  const command = [target, ...args].map(quoteCmdArg).join(" ");
  return { file: "cmd.exe", args: ["/d", "/s", "/c", `"${command}"`], verbatim: true };
}

export function loginTerminalPlans(command: "claude" | "codex", platform = "win32", whereOutput = ""): { file: string; args: string[] }[] {
  const title = command === "claude" ? "Claude sign in" : "Codex sign in";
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
