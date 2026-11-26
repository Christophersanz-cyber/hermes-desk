import { spawn, type ChildProcess } from "node:child_process";
import { WebSocketServer, type WebSocket } from "ws";
import { RELAY_PYTHON } from "../hermes/screen";

export type ScreenBridge = { url: string; close: () => void };

export function openScreenBridge(container: string): Promise<ScreenBridge> {
  if (!/^mybot-[a-z0-9_-]{1,64}$/.test(container)) {
    return Promise.reject(new Error("That container cannot be viewed."));
  }
  const child: ChildProcess = spawn(
    "docker",
    ["exec", "-i", container, "python3", "-c", RELAY_PYTHON],
    { shell: false, stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
  );
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  let socket: WebSocket | null = null;
  const close = () => {
    socket?.close();
    socket = null;
    child.kill();
    server.close();
  };
  child.stdout?.on("data", (chunk: Buffer) => {
    if (socket && socket.readyState === 1) socket.send(chunk);
  });
  child.on("exit", () => {
    socket?.close();
  });
  server.on("connection", (next) => {
    if (socket) {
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
    const fail = (error: Error) => {
      close();
      reject(error);
    };
    child.once("error", fail);
    server.once("error", fail);
    server.once("listening", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        fail(new Error("The screen view did not start."));
        return;
      }
      resolve({ url: `ws://127.0.0.1:${address.port}`, close });
    });
  });
}
