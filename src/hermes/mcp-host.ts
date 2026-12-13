import http from "node:http";

export function startMcpHttp(options: {
  token: string;
  handle: (message: unknown, info: { client: "brain" | "desktop" }) => Promise<unknown | null>;
}): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const remote = req.socket.remoteAddress ?? "";
    const local = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
    if (!local || req.method !== "POST" || req.url?.split("?")[0] !== "/mcp") {
      res.statusCode = 404;
      res.end();
      return;
    }
    if (req.headers.authorization !== `Bearer ${options.token}`) {
      res.statusCode = 401;
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      if (chunks.reduce((sum, item) => sum + item.length, 0) < 1_000_000) chunks.push(chunk);
    });
    req.on("end", () => {
      void (async () => {
        let message: unknown;
        try {
          message = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          res.statusCode = 400;
          res.end();
          return;
        }
        const client = new URLSearchParams(req.url?.split("?")[1] ?? "").get("client") === "brain" ? "brain" : "desktop";
        const body = await options.handle(message, { client });
        if (body === null) {
          res.statusCode = 202;
          res.end();
          return;
        }
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(body));
      })().catch(() => {
        res.statusCode = 500;
        res.end();
      });
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address && typeof address === "object" ? address.port : 0;
      resolve({
        port,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}
