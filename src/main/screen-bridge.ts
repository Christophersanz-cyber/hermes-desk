import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { RELAY_PYTHON } from "../hermes/screen";

export type ScreenBridge = { url: string; close: () => void };

export type ScreenBridgeOptions = {
  origin?: string | null;
  relay?: ChildProcess;
};

export function screenRelayCommand(container: string): { file: string; args: string[] } {
  return { file: "docker", args: ["exec", "-i", container, "python3", "-c", RELAY_PYTHON] };
}

export function screenClientOrigin(pageUrl: string | null, devServer?: string | null): string {
  return httpOrigin(pageUrl) ?? httpOrigin(devServer ?? null) ?? "file://";
}

function httpOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "file:") return "file://";
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.origin;
  } catch {
    return null;
  }
  return null;
}

export function screenOriginAllowed(header: string | undefined, rendererOrigin: string): boolean {
  const origin = (header ?? "").trim();
  if (!origin) return false;
  if (origin === "file://" || origin.startsWith("file://")) return true;
  if (rendererOrigin === "file://" && origin === "null") return true;
  return origin === rendererOrigin;
}

function sameToken(presented: string, expected: string): boolean {
  const left = Buffer.from(presented);
  const right = Buffer.from(expected);
  if (left.length === 0 || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function tokenFrom(requestUrl: string | undefined): string {
  if (!requestUrl) return "";
  let parsed: URL;
  try {
    parsed = new URL(requestUrl, "http://127.0.0.1");
  } catch {
    return "";
  }
  const query = parsed.searchParams.get("token") ?? "";
  const match = /^\/s\/([^/]+)\/?$/.exec(parsed.pathname);
  const pathToken = match ? safeDecode(match[1]) : "";
  if (query && pathToken && query !== pathToken) return "";
  return pathToken || query;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

function headerOrigin(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function openScreenBridge(container: string, options: ScreenBridgeOptions = {}): Promise<ScreenBridge> {
  if (!/^mybot-[a-z0-9_-]{1,64}$/.test(container)) {
    return Promise.reject(new Error("That container cannot be viewed."));
  }
  const relay = screenRelayCommand(container);
  const child = options.relay ?? spawn(relay.file, relay.args, {
    shell: false,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  const token = randomBytes(32).toString("base64url");
  const rendererOrigin = options.origin?.trim() || "file://";
  const server = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    verifyClient: (info: { origin: string; secure: boolean; req: IncomingMessage }) =>
      screenOriginAllowed(info.origin, rendererOrigin) && sameToken(tokenFrom(info.req.url), token),
  });
  let socket: WebSocket | null = null;
  let stopped = false;
  const close = () => {
    if (stopped) return;
    stopped = true;
    const current = socket;
    socket = null;
    current?.close();
    if (child.exitCode === null && !child.killed) child.kill();
    server.close();
  };
  child.stdout?.on("data", (chunk: Buffer) => {
    if (socket && socket.readyState === 1) socket.send(chunk);
  });
  server.on("connection", (next, request) => {
    const origin = headerOrigin(request.headers.origin);
    if (!screenOriginAllowed(origin, rendererOrigin) || !sameToken(tokenFrom(request.url), token) || socket) {
      next.close();
      return;
    }
    socket = next;
    next.on("message", (data) => {
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      child.stdin?.write(bytes);
    });
    next.on("close", () => {
      if (socket === next) socket = null;
    });
  });
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      close();
      if (settled) return;
      settled = true;
      reject(error);
    };
    child.once("error", (error) => fail(error));
    server.once("error", (error) => fail(error));
    child.on("exit", () => {
      if (!settled) fail(new Error("The screen view stopped before it opened."));
      else close();
    });
    server.once("listening", () => {
      if (settled) return;
      const address = server.address();
      if (stopped || !address || typeof address === "string" || address.address !== "127.0.0.1") {
        fail(new Error("The screen view did not start."));
        return;
      }
      settled = true;
      resolve({ url: `ws://127.0.0.1:${address.port}/s/${token}`, close });
    });
    if (child.exitCode !== null || child.signalCode !== null) {
      fail(new Error("The screen view stopped before it opened."));
    }
  });
}
