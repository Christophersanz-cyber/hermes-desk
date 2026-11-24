import { BrowserWindow, type BrowserWindow as WindowType } from "electron";
import http from "node:http";
import { endpointAllowed } from "../shared/registry";
import { authorizeUrl, discoverOAuth, pkcePair, readCallback, registerClient, tokenFromResponse, type SavedToken } from "../hermes/oauth-flow";

function blocked(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === "x.ai" || host.endsWith(".x.ai") || host === "grok.com" || host.endsWith(".grok.com");
  } catch {
    return true;
  }
}

export async function signInConnector(options: {
  accountId: string;
  endpoint: string;
  parent: WindowType | null;
}): Promise<SavedToken> {
  if (!endpointAllowed(options.endpoint)) throw new Error("That service does not have a sign-in page.");
  const server = await discoverOAuth(options.endpoint);
  if (!server) throw new Error("That service did not offer a sign-in page. Paste an API key instead.");
  const loop = http.createServer();
  const port = await new Promise<number>((resolve, reject) => {
    loop.once("error", reject);
    loop.listen(0, "127.0.0.1", () => {
      const address = loop.address();
      resolve(address && typeof address === "object" ? address.port : 0);
    });
  });
  const redirect = `http://127.0.0.1:${port}/callback`;
  const clientId = await registerClient(server, redirect);
  const pair = pkcePair();
  const auth = authorizeUrl(server, clientId, redirect, pair.challenge, pair.state);
  let authWindow: BrowserWindow | null = null;
  const code = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, value = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
      if (authWindow && !authWindow.isDestroyed()) authWindow.close();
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
    authWindow = new BrowserWindow({
      width: 520,
      height: 740,
      parent: options.parent ?? undefined,
      title: "Sign in",
      webPreferences: {
        partition: `persist:connector-${options.accountId}`,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    const stop = (event: { preventDefault: () => void }, url: string) => {
      if (url.startsWith(redirect)) return;
      if (blocked(url)) event.preventDefault();
    };
    authWindow.webContents.on("will-navigate", stop);
    authWindow.webContents.on("will-redirect", stop);
    authWindow.on("closed", () => finish(new Error("Sign-in was closed.")));
    void authWindow.loadURL(auth);
  }).finally(() => {
    loop.close();
  });
  const response = await fetch(server.tokenEndpoint, {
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
  const token = tokenFromResponse(body, { tokenEndpoint: server.tokenEndpoint, clientId }, Date.now());
  if (!response.ok || !token) throw new Error("Sign-in did not return a token. Paste an API key instead.");
  return token;
}
