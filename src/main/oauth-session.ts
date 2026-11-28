import http from "node:http";
import {
  authorizeUrl,
  pkcePair,
  readCallback,
  tokenExchangeError,
  tokenFromResponse,
  tokenRequestBody,
  type OAuthServer,
  type SavedToken,
} from "../hermes/oauth-flow";

type FetchLike = typeof fetch;

export async function signInConnector(options: {
  clientId: string;
  clientSecret?: string;
  scopes: string[];
  server: OAuthServer;
  extra?: Record<string, string>;
  openBrowser: (url: string) => void | Promise<void>;
  fetchImpl?: FetchLike;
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
      const target = `http://${host}${req.url ?? ""}`;
      const result = readCallback(target, pair.state);
      res.statusCode = 200;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      if ("code" in result) {
        res.end("You can close this window and return to My Bot.");
        finish(null, result.code);
        return;
      }
      res.end("My Bot could not finish sign-in.");
      if (/\berror=/.test(req.url ?? "")) finish(new Error(result.error));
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
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(options.server.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: tokenRequestBody({
        code,
        redirectUri: redirect,
        clientId,
        verifier: pair.verifier,
        clientSecret: options.clientSecret,
      }),
    });
  } catch {
    throw new Error("My Bot could not reach Google's token URL. Check the network and try Continue again.");
  }
  const body = await response.json().catch(() => null);
  const token = tokenFromResponse(body, { tokenEndpoint: options.server.tokenEndpoint, clientId }, Date.now());
  if (!response.ok || !token) throw new Error(tokenExchangeError(response.status, body));
  return token;
}
