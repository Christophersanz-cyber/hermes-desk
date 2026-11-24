export const FORBIDDEN_PORTS = new Set([3847, 8791]);

export function usablePort(port: number): boolean {
  return Number.isInteger(port) && port > 0 && port < 65536 && !FORBIDDEN_PORTS.has(port);
}

export function serveArgs(port: number): string[][] {
  const target = `http://127.0.0.1:${port}`;
  return [
    ["serve", "--bg", "--yes", "--set-path=/mybot", target],
    ["serve", "--bg", "--set-path=/mybot", target],
  ];
}

export function serveOffArgs(): string[] {
  return ["serve", "--set-path=/mybot", "off"];
}

export class RateGate {
  private hits = new Map<string, { count: number; reset: number }>();

  allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    const current = this.hits.get(key);
    if (!current || now >= current.reset) {
      this.hits.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    current.count += 1;
    return current.count <= limit;
  }
}

type ServeHandler = { Proxy?: string };
type ServeWeb = { Handlers?: Record<string, ServeHandler> };

export function tailscaleHttpsUrl(statusText: string, port: number): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(statusText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const web = (parsed as { Web?: Record<string, ServeWeb> }).Web;
  if (!web || typeof web !== "object") return null;
  const needle = `127.0.0.1:${port}`;
  for (const [key, site] of Object.entries(web)) {
    const handlers = site?.Handlers;
    if (!handlers) continue;
    for (const [mount, handler] of Object.entries(handlers)) {
      if (!handler?.Proxy?.includes(needle)) continue;
      const host = key.replace(/:\d+$/, "");
      if (!host || host.includes("/") || host.includes(" ")) return null;
      const suffix = mount === "/" ? "/" : mount.endsWith("/") ? mount : `${mount}/`;
      return `https://${host}${suffix.startsWith("/") ? suffix : `/${suffix}`}`;
    }
  }
  return null;
}
