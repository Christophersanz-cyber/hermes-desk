import http from "node:http";
import {
  authorizeUrl,
  loopbackRedirectUri,
  oauthBrand,
  oauthLoopbackHost,
  pkcePair,
  readCallback,
  tokenExchangeError,
  tokenFromResponse,
  tokenRequestBody,
  type OAuthBrand,
  type OAuthServer,
  type SavedToken,
} from "../hermes/oauth-flow";

type FetchLike = typeof fetch;

function listenOn(host: string, port: number): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({ server, port: address && typeof address === "object" ? address.port : 0 });
    });
  });
}

export async function signInConnector(options: {
  clientId: string;
  clientSecret?: string;
  scopes: string[];
  server: OAuthServer;
  brand?: OAuthBrand;
  extra?: Record<string, string>;
  openBrowser: (url: string) => void | Promise<void>;
  fetchImpl?: FetchLike;
}): Promise<SavedToken> {
  const clientId = options.clientId.trim();
  if (!clientId) throw new Error("Add the client ID in Settings, on the Connectors page, before connecting.");
  const brand = options.brand ?? oauthBrand(options.server);
  const loopback = oauthLoopbackHost(options.server, brand);
  const ipv4 = await listenOn("127.0.0.1", 0);
  const port = ipv4.port;
  let ipv6: http.Server | undefined;
  if (loopback === "localhost") {
    try {
      ipv6 = (await listenOn("::1", port)).server;
    } catch {
      ipv6 = undefined;
    }
  }
  const servers = ipv6 ? [ipv4.server, ipv6] : [ipv4.server];
  const redirect = loopbackRedirectUri(loopback, port);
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
    const onRequest: http.RequestListener = (req, res) => {
      if ((req.url ?? "").startsWith("/favicon")) {
        res.statusCode = 404;
        res.end();
        return;
      }
      const host = req.headers.host ?? `${loopback}:${port}`;
      const target = `http://${host}${req.url ?? ""}`;
      const result = readCallback(target, pair.state, brand);
      res.statusCode = 200;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      if ("code" in result) {
        res.end("You can close this window and return to Elevate OS.");
        finish(null, result.code);
        return;
      }
      res.end("Elevate OS could not finish sign-in.");
      if (/\berror=/.test(req.url ?? "")) finish(new Error(result.error));
    };
    for (const server of servers) server.on("request", onRequest);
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
    for (const server of servers) server.close();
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
    throw new Error(`Elevate OS could not reach ${brand}'s token URL. Check the network and try Continue again.`);
  }
  const body = await response.json().catch(() => null);
  const token = tokenFromResponse(body, { tokenEndpoint: options.server.tokenEndpoint, clientId }, Date.now());
  if (!response.ok || !token) throw new Error(tokenExchangeError(response.status, body, brand));
  return token;
}
