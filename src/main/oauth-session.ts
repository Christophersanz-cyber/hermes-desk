import http from "node:http";
import { authorizeUrl, pkcePair, readCallback, tokenFromResponse, type OAuthServer, type SavedToken } from "../hermes/oauth-flow";

export async function signInConnector(options: {
  clientId: string;
  scopes: string[];
  server: OAuthServer;
  extra?: Record<string, string>;
  openBrowser: (url: string) => void | Promise<void>;
}): Promise<SavedToken> {
  const clientId = options.clientId.trim();
  if (!clientId) throw new Error("Add the client ID in Settings, on the Connectors page, before connecting.");
  const loop = http.createServer();
  const port = await new Promise<number>((resolve, reject) => {
    loop.once("error", reject);
    loop.listen(0, "127.0.0.1", () => {
      const address = loop.address();
      resolve(address && typeof address === "object" ? address.port : 0);
    });
  });
  const redirect = `http://127.0.0.1:${port}/callback`;
  const pair = pkcePair();
  const auth = authorizeUrl(options.server, clientId, redirect, pair.challenge, pair.state, options.scopes.join(" "), options.extra);
  const code = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, value = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error("Sign-in was not finished.")), 180_000);
    loop.on("request", (req, res) => {
      const host = req.headers.host ?? `127.0.0.1:${port}`;
      const result = readCallback(`http://${host}${req.url ?? ""}`, pair.state);
      res.statusCode = 200;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      res.end("code" in result ? "You can close this window and return to My Bot." : "My Bot could not finish sign-in.");
      if ("code" in result) finish(null, result.code);
    });
    try {
      const opened = options.openBrowser(auth);
      if (opened && typeof (opened as Promise<void>).then === "function") {
        void Promise.resolve(opened).catch((error: unknown) => {
          finish(error instanceof Error ? error : new Error("The browser did not open."));
        });
      }
    } catch (error) {
      finish(error instanceof Error ? error : new Error("The browser did not open."));
    }
  }).finally(() => {
    loop.close();
  });
  const response = await fetch(options.server.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
      client_id: clientId,
      code_verifier: pair.verifier,
    }),
  });
  const body = await response.json().catch(() => null);
  const token = tokenFromResponse(body, { tokenEndpoint: options.server.tokenEndpoint, clientId }, Date.now());
  if (!response.ok || !token) throw new Error("Sign-in did not return a token.");
  return token;
}
