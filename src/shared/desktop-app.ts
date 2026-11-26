export type DesktopLaunch = {
  id: string;
  name: string;
  file: string;
  opened: boolean;
  detail: string;
};

type AppEnv = { LOCALAPPDATA?: string };

const APPS: Record<string, { name: string; parts: string[][] }> = {
  cursor: {
    name: "Cursor",
    parts: [
      ["Programs", "cursor", "Cursor.exe"],
      ["Programs", "Cursor", "Cursor.exe"],
    ],
  },
  claude: {
    name: "Claude",
    parts: [
      ["Programs", "claude", "Claude.exe"],
      ["AnthropicClaude", "claude.exe"],
    ],
  },
  chatgpt: {
    name: "ChatGPT",
    parts: [["Programs", "ChatGPT", "ChatGPT.exe"]],
  },
};

const DESKTOP_TILES = new Set<string>();

export function tileOpensDesktop(id: string): boolean {
  return DESKTOP_TILES.has(id);
}

export function desktopAppCandidates(id: string, env: AppEnv = {}): string[] {
  const spec = APPS[id];
  const local = (env.LOCALAPPDATA || "").replace(/[\\/]+$/, "");
  if (!spec || !local) return [];
  return spec.parts.map((parts) => [local, ...parts].join("\\"));
}

export function findDesktopApp(id: string, exists: (file: string) => boolean, env: AppEnv = {}): string {
  return desktopAppCandidates(id, env).find((file) => exists(file)) ?? "";
}

export function describeDesktopLaunch(id: string, file: string): DesktopLaunch {
  const name = APPS[id]?.name ?? "That app";
  if (!file) {
    return {
      id,
      name,
      file: "",
      opened: false,
      detail: id === "cursor"
        ? "Cursor is not installed in the usual folder. Opening the Cursor page instead."
        : `${name} is not installed on this computer.`,
    };
  }
  return { id, name, file, opened: true, detail: `Opening ${name}.` };
}
