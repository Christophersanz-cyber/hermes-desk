import type { ScreenStatus } from "../shared/types";
import { computerStatus, containerName, readComputer, type CommandRunner } from "./computer";

export const DESKTOP_IMAGE = "nousresearch/hermes-sandbox:desktop";
export const SCREEN_SOCKET = "/tmp/mybot-screen/rfb.sock";

export const PROBE_SHELL = [
  "xvnc=no",
  "python=no",
  "command -v Xvnc >/dev/null 2>&1 && xvnc=yes",
  "command -v python3 >/dev/null 2>&1 && python=yes",
  "echo xvnc=$xvnc",
  "echo python=$python",
].join("\n");

export const START_SHELL = [
  "command -v Xvnc >/dev/null 2>&1 || { echo no; exit 0; }",
  "mkdir -p /tmp/mybot-screen && chmod 700 /tmp/mybot-screen",
  "if [ ! -S /tmp/mybot-screen/rfb.sock ]; then",
  "Xvnc :95 -rfbunixpath /tmp/mybot-screen/rfb.sock -rfbunixmode 600 -SecurityTypes None -nolisten tcp -geometry 1280x720 -depth 24 >/tmp/mybot-screen/xvnc.log 2>&1 &",
  "sleep 0.5",
  "fi",
  "[ -S /tmp/mybot-screen/rfb.sock ] && echo yes || echo no",
].join("\n");

export const RELAY_PYTHON = [
  "import sys, socket, threading",
  "s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)",
  `s.connect(${JSON.stringify(SCREEN_SOCKET)})`,
  "def inbound():",
  "    while True:",
  "        data = sys.stdin.buffer.read(8192)",
  "        if not data:",
  "            break",
  "        s.sendall(data)",
  "threading.Thread(target=inbound, daemon=True).start()",
  "while True:",
  "    data = s.recv(8192)",
  "    if not data:",
  "        break",
  "    sys.stdout.buffer.write(data)",
  "    sys.stdout.buffer.flush()",
].join("\n");

export function screenShellsStayPrivate(): boolean {
  const text = `${PROBE_SHELL}\n${START_SHELL}\n${RELAY_PYTHON}`.replace(/mkdir -p/g, "mkdir");
  if (/(?:^|\s)-p(?:\s|$)|--publish|--network=host|-rfbport\s+[0-9]/.test(text)) return false;
  return text.includes("-nolisten tcp") && text.includes("-rfbunixpath") && text.includes(SCREEN_SOCKET);
}

function unavailable(detail: string): ScreenStatus {
  return { available: false, detail, endpoint: null };
}

export async function inspectScreen(slug: string, profileDir: string, run: CommandRunner): Promise<ScreenStatus> {
  const config = readComputer(profileDir, slug);
  if (config.mode !== "container") {
    return unavailable("This bot uses the laptop. Elevate OS does not open a remote desktop for it.");
  }
  const status = await computerStatus(slug, run);
  if (!status.installed) {
    return unavailable(`Docker is not installed, so the image cannot be inspected. The desktop image is ${DESKTOP_IMAGE}. Elevate OS does not publish a VNC port.`);
  }
  if (status.state !== "running") {
    return unavailable("Start the container, then Elevate OS checks the image for Xvnc. No port is published.");
  }
  const name = containerName(slug);
  const probe = await run("docker", ["exec", name, "sh", "-c", PROBE_SHELL], 15000);
  const text = `${probe.stdout}\n${probe.stderr}`;
  if (!text.includes("xvnc=yes") && !text.includes("xvnc=no")) {
    return unavailable("The image could not be inspected. Elevate OS does not publish a VNC port.");
  }
  if (!text.includes("xvnc=yes")) {
    return unavailable(`This image has no desktop. The screen needs ${DESKTOP_IMAGE}. Elevate OS does not publish a VNC port.`);
  }
  if (!text.includes("python=yes")) {
    return unavailable("This image has Xvnc but no Python to relay the screen. No port was published.");
  }
  return {
    available: true,
    detail: "This image has Xvnc on a private socket inside the container. Nothing is published to the network.",
    endpoint: null,
  };
}
