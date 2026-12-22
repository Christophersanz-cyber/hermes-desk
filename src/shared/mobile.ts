export const FORBIDDEN_PORTS = new Set([3847, 8791]);

/** Fixed companion port. Persisted in mobile.json so the phone can keep using one address. */
export const DEFAULT_MOBILE_PORT = 18791;

export const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizePairingCode(value: string): string {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .split("")
    .filter((ch) => PAIRING_ALPHABET.includes(ch))
    .join("");
}

export function formatPairingCode(code: string): string {
  const normal = normalizePairingCode(code);
  if (normal.length === 8) return `${normal.slice(0, 4)}-${normal.slice(4)}`;
  return normal;
}

export function usablePort(port: number): boolean {
  return Number.isInteger(port) && port > 0 && port < 65536 && !FORBIDDEN_PORTS.has(port);
}

export function preferredMobilePort(stored: number | null | undefined): number {
  if (typeof stored === "number" && usablePort(stored)) return stored;
  return DEFAULT_MOBILE_PORT;
}

export function serveArgs(port: number): string[][] {
  const target = `http://127.0.0.1:${port}`;
  return [
    ["serve", "--bg", "--yes", "--set-path=/mybot", target],
    ["serve", "--bg", "--yes", target],
    ["serve", "--bg", "--yes", String(port)],
  ];
}

const COMPANION_HTTPS_FLAG = "--https=443";
const COMPANION_PATH_FLAG = "--set-path=/mybot";
const COMPANION_ROOT_FLAG = "--set-path=/";

/**
 * Turn off the single mount created by one `serveArgs` command.
 * `tailscale serve reset` deletes every Serve mapping on the computer,
 * including Living Office on HTTPS 8791. A bare `serve off` deletes every
 * handler on the default port. Name the mount instead, and never pass `--yes`.
 */
export function serveOffFor(onArgs: readonly string[]): string[] {
  const mount = onArgs.find((arg) => arg.startsWith("--set-path=")) ?? COMPANION_ROOT_FLAG;
  if (mount !== COMPANION_PATH_FLAG && mount !== COMPANION_ROOT_FLAG) {
    throw new Error("Elevate OS will not remove that Tailscale Serve path.");
  }
  for (const arg of onArgs) {
    if (arg.startsWith("--https=") || arg.startsWith("--http=") || arg.startsWith("--tcp=") || arg.startsWith("--tls-terminated-tcp=")) {
      throw new Error("Elevate OS will not remove a Tailscale Serve listener on another port.");
    }
  }
  const off = ["serve", COMPANION_HTTPS_FLAG, mount, "off"];
  if (off.some((arg) => arg === "reset" || arg === "--yes" || arg.includes("funnel") || /(^|[^\d])(3847|8791)([^\d]|$)/.test(arg))) {
    throw new Error("Elevate OS will not reset Tailscale Serve.");
  }
  return off;
}

/** Off command for the companion path this app registers first (`/mybot` on HTTPS 443). */
export function serveOffArgs(): string[][] {
  return [serveOffFor(serveArgs(DEFAULT_MOBILE_PORT)[0])];
}

export function serveNotEnabled(text: string): boolean {
  const low = (text || "").toLowerCase();
  return low.includes("serve is not enabled") || low.includes("serve isn't enabled") || low.includes("funnel is not enabled on your tailnet");
}

/** Tailscale userspace addresses: 100.64.0.0/10 and fd7a:115c:a1e0::/48. */
export function isTailscaleAddress(address: string | undefined): boolean {
  const raw = (address || "").trim().toLowerCase();
  if (!raw) return false;
  const ip = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
  }
  const compact = ip.replace(/^\[|\]$/g, "");
  return compact.startsWith("fd7a:115c:a1e0:") || compact === "fd7a:115c:a1e0::";
}

export function tailnetHttpUrl(dnsName: string, ip: string, port: number): string | null {
  if (!usablePort(port)) return null;
  const host = (dnsName || "").trim().replace(/\.$/, "").replace(/^https?:\/\//, "");
  if (host && !host.includes("/") && !host.includes(" ") && !host.includes(":") && host.includes(".")) {
    return `http://${host}:${port}/`;
  }
  const v4 = (ip || "").trim();
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(v4)) {
    return `http://${v4}:${port}/`;
  }
  return null;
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
  const needle = `127.0.0.1:${port}`;
  const fromWeb = (web: Record<string, ServeWeb> | undefined): string | null => {
    if (!web || typeof web !== "object") return null;
    for (const [key, site] of Object.entries(web)) {
      const handlers = site?.Handlers;
      if (!handlers) continue;
      for (const [mount, handler] of Object.entries(handlers)) {
        if (!handler?.Proxy?.includes(needle)) continue;
        const host = key.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
        if (!host || host.includes("/") || host.includes(" ")) return null;
        const suffix = mount === "/" ? "/" : mount.endsWith("/") ? mount : `${mount}/`;
        return `https://${host}${suffix.startsWith("/") ? suffix : `/${suffix}`}`;
      }
    }
    return null;
  };
  const obj = parsed as { Web?: Record<string, ServeWeb>; Background?: Record<string, { Proxy?: string }> };
  const webUrl = fromWeb(obj.Web);
  if (webUrl) return webUrl;
  // Newer CLI: Background["https:443:/mybot"] = { Proxy: "http://127.0.0.1:PORT" }
  const background = obj.Background;
  if (background && typeof background === "object") {
    for (const [key, handler] of Object.entries(background)) {
      if (!handler?.Proxy?.includes(needle)) continue;
      if (key.toLowerCase().includes("funnel")) continue;
      const hostMatch = key.match(/^(?:https:\/\/)?([^:/]+)(?::\d+)?(?::(\/.*)?)?$/i);
      if (!hostMatch || hostMatch[1] === "https" || hostMatch[1] === "http") continue;
      const mount = hostMatch[2] || "/";
      const suffix = mount === "/" ? "/" : mount.endsWith("/") ? mount : `${mount}/`;
      return `https://${hostMatch[1]}${suffix}`;
    }
  }
  return null;
}
