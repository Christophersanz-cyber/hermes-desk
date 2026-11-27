import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { CommandResult, CommandRunner } from "../src/hermes/computer";
import { DESKTOP_IMAGE, inspectScreen, RELAY_PYTHON, screenShellsStayPrivate, START_SHELL } from "../src/hermes/screen";
import { openScreenBridge, screenClientOrigin, screenRelayCommand, type ScreenBridge } from "../src/main/screen-bridge";

function profile(config: string) {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-screen-"));
  const dir = path.join(root, "research");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "config.yaml"), config);
  writeFileSync(path.join(dir, "SOUL.md"), "persona\n");
  return dir;
}

function docker(script: (args: string[]) => CommandResult): CommandRunner {
  return async (_file, args) => script(args);
}

describe("computer screen", () => {
  it("does not publish a port and uses a private socket", () => {
    expect(screenShellsStayPrivate()).toBe(true);
    expect(START_SHELL).toContain("-nolisten tcp");
    expect(START_SHELL).not.toContain("--publish");
  });

  it("says when Docker cannot inspect the image", async () => {
    const dir = profile("terminal:\n  backend: docker\n");
    const report = await inspectScreen("research", dir, docker(() => ({ code: 1, stdout: "", stderr: "missing" })));
    expect(report.available).toBe(false);
    expect(report.endpoint).toBeNull();
    expect(report.detail).toContain(DESKTOP_IMAGE);
    expect(report.detail).toContain("does not publish a VNC port");
  });

  it("says when the running image has no desktop", async () => {
    const dir = profile("terminal:\n  backend: docker\n");
    const report = await inspectScreen("research", dir, docker((args) => {
      if (args[0] === "version") return { code: 0, stdout: "27\n", stderr: "" };
      if (args[0] === "inspect") return { code: 0, stdout: "running\n", stderr: "" };
      if (args[0] === "exec") return { code: 0, stdout: "xvnc=no\npython=yes\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    }));
    expect(report.available).toBe(false);
    expect(report.detail).toContain("no desktop");
    expect(report.detail).toContain(DESKTOP_IMAGE);
  });

  it("reports a private screen when the image has Xvnc", async () => {
    const dir = profile("terminal:\n  backend: docker\n");
    const report = await inspectScreen("research", dir, docker((args) => {
      if (args[0] === "version") return { code: 0, stdout: "27\n", stderr: "" };
      if (args[0] === "inspect") return { code: 0, stdout: "running\n", stderr: "" };
      if (args[0] === "ps") return { code: 0, stdout: "1MB\n", stderr: "" };
      if (args[0] === "exec") return { code: 0, stdout: "xvnc=yes\npython=yes\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    }));
    expect(report.available).toBe(true);
    expect(report.endpoint).toBeNull();
    expect(report.detail).toContain("private socket");
    expect(report.detail).toContain("Nothing is published");
  });

  it("does not offer a remote desktop for the laptop", async () => {
    const dir = profile("model:\n  provider: nous\n");
    const report = await inspectScreen("research", dir, docker(() => ({ code: 0, stdout: "", stderr: "" })));
    expect(report.available).toBe(false);
    expect(report.detail).toContain("laptop");
  });
});

function holdRelay(): ChildProcess {
  return spawn(process.execPath, ["-e", "process.stdin.resume(); setInterval(() => {}, 1000);"], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
}

function opened(url: string, origin?: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const ws = new WebSocket(url, origin ? { origin, handshakeTimeout: 1500 } : { handshakeTimeout: 1500 });
    const timer = setTimeout(() => {
      ws.terminate();
      done(false);
    }, 2000);
    ws.once("open", () => {
      ws.once("close", () => {
        clearTimeout(timer);
        done(true);
      });
      ws.close();
    });
    ws.once("unexpected-response", () => {
      clearTimeout(timer);
      ws.terminate();
      done(false);
    });
    ws.once("error", () => {
      clearTimeout(timer);
      ws.terminate();
      done(false);
    });
  });
}

async function portClosed(port: number): Promise<boolean> {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const refused = await new Promise<boolean>((resolve) => {
      const socket = net.connect({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.end();
        resolve(false);
      });
      socket.once("error", () => resolve(true));
    });
    if (refused) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

describe("screen socket", () => {
  const bridges: ScreenBridge[] = [];

  afterEach(() => {
    for (const bridge of bridges) bridge.close();
    bridges.length = 0;
  });

  it("rejects a client that does not present the session token", async () => {
    const bridge = await openScreenBridge("mybot-research", { relay: holdRelay(), origin: "file://" });
    const other = await openScreenBridge("mybot-research", { relay: holdRelay(), origin: "file://" });
    bridges.push(bridge, other);
    const port = new URL(bridge.url).port;
    const token = new URL(bridge.url).pathname.split("/")[2] ?? "";
    const otherToken = new URL(other.url).pathname.split("/")[2] ?? "";
    expect(bridge.url).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/s\/[A-Za-z0-9_-]{20,}$/);
    expect(token).not.toBe(otherToken);
    expect(await opened(`ws://127.0.0.1:${port}/`, "file://")).toBe(false);
    expect(await opened(`ws://127.0.0.1:${port}/s/not-the-session-token`, "file://")).toBe(false);
    expect(await opened(`ws://127.0.0.1:${port}/s/${otherToken}`, "file://")).toBe(false);
    expect(await opened(bridge.url)).toBe(false);
    expect(await opened(bridge.url, "http://127.0.0.1:8080")).toBe(false);
    expect(await opened(bridge.url, "http://localhost:8080")).toBe(false);
    expect(await opened(bridge.url, "file://")).toBe(true);
    expect(await opened(bridge.url, "null")).toBe(true);
  });

  it("accepts the renderer origin and closes the socket when the relay exits", async () => {
    const child = holdRelay();
    const bridge = await openScreenBridge("mybot-research", { relay: child, origin: "http://127.0.0.1:5180" });
    bridges.push(bridge);
    const port = Number(new URL(bridge.url).port);
    expect(await opened(bridge.url, "http://127.0.0.1:5180")).toBe(true);
    expect(await opened(bridge.url, "http://127.0.0.1:9")).toBe(false);
    expect(await opened(bridge.url, "http://localhost:5180")).toBe(false);
    expect(await opened(bridge.url, "null")).toBe(false);
    expect(await opened(bridge.url, "file://")).toBe(true);
    child.kill();
    await new Promise((resolve) => child.once("exit", resolve));
    expect(await portClosed(port)).toBe(true);
    expect(await opened(bridge.url, "http://127.0.0.1:5180")).toBe(false);
  });

  it("relays through docker exec on the private socket", () => {
    const command = screenRelayCommand("mybot-research");
    expect(command.file).toBe("docker");
    expect(command.args.slice(0, 2)).toEqual(["exec", "-i"]);
    expect(command.args.join("\n")).toContain(RELAY_PYTHON);
    expect(`${command.file} ${command.args.join(" ")}`).not.toMatch(/--publish|(?:^|\s)-p(?:\s|$)|5900|6080/);
    expect(screenClientOrigin("file:///tmp/app/index.html", null)).toBe("file://");
    expect(screenClientOrigin("http://127.0.0.1:5180/index.html", "http://127.0.0.1:9")).toBe("http://127.0.0.1:5180");
    expect(screenClientOrigin(null, "http://127.0.0.1:5180")).toBe("http://127.0.0.1:5180");
    expect(screenClientOrigin(null, null)).toBe("file://");
  });

  it("does not open a bridge for an unexpected container", async () => {
    await expect(openScreenBridge("other-container")).rejects.toThrow(/cannot be viewed/);
  });
});
