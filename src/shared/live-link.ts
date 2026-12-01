import { endpointAllowed, emptyLive, type LiveLinks } from "./registry";

export const SERVICE_PROBES = {
  github: "https://api.github.com/user",
  vercel: "https://api.vercel.com/v2/user",
  supabase: "https://api.supabase.com/v1/projects",
  resend: "https://api.resend.com/domains",
} as const;

export async function probeBearer(url: string, token: string, fetchImpl: typeof fetch): Promise<boolean> {
  if (!token.trim() || !endpointAllowed(url)) return false;
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        "user-agent": "My-Bot",
      },
      signal: AbortSignal.timeout(4000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function probeHttp(
  url: string,
  fetchImpl: typeof fetch,
  accept: (response: Response) => boolean = (response) => response.ok,
): Promise<boolean> {
  if (!endpointAllowed(url)) return false;
  try {
    const response = await fetchImpl(url, { method: "GET", signal: AbortSignal.timeout(4000) });
    return accept(response);
  } catch {
    return false;
  }
}

export async function probeToolLinks(input: {
  tokens: { github: string; vercel: string; supabase: string; resend: string };
  imaginationUrl: string;
  cursorConnected: boolean;
  t3Connected?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<LiveLinks> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const [github, vercel, supabase, resend, imagination] = await Promise.all([
    probeBearer(SERVICE_PROBES.github, input.tokens.github, fetchImpl),
    probeBearer(SERVICE_PROBES.vercel, input.tokens.vercel, fetchImpl),
    probeBearer(SERVICE_PROBES.supabase, input.tokens.supabase, fetchImpl),
    probeBearer(SERVICE_PROBES.resend, input.tokens.resend, fetchImpl),
    probeHttp(input.imaginationUrl, fetchImpl, (response) => response.status > 0),
  ]);
  return {
    ...emptyLive(),
    github,
    vercel,
    supabase,
    resend,
    imagination,
    cursor: input.cursorConnected === true,
    t3: input.t3Connected === true,
  };
}
