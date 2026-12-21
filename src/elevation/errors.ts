import type { ElevationDataErr } from "../shared/elevation";

export function isMissingTableError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes("pgrst205")
    || message.includes("could not find the table")
    || message.includes("schema cache")
    || (message.includes("relation") && message.includes("does not exist"));
}

export function isOfflineError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes("fetch failed")
    || message.includes("network")
    || message.includes("enotfound")
    || message.includes("econnrefused")
    || message.includes("timeout");
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return "Unknown error";
}

export function missingTableName(error: unknown): string | null {
  if (!isMissingTableError(error)) return null;
  const message = errorMessage(error);
  const quoted = message.match(/'([^']+)'/);
  if (quoted?.[1]) return quoted[1].split(".").pop() ?? quoted[1];
  const publicMatch = message.match(/public\.([a-z0-9_]+)/i);
  if (publicMatch?.[1]) return publicMatch[1];
  const relation = message.match(/relation "([^"]+)"/i);
  if (relation?.[1]) return relation[1];
  return null;
}

export function isWorkspaceLinkError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes("no elevation workspace") || message.includes("workspace is linked");
}

export function toElevationDataErr(error: unknown, signedOut = false): ElevationDataErr {
  if (signedOut) {
    return { ok: false, code: "signed-out", message: "Sign in under Settings → Elevation HFC to load advisor data.", retryable: false };
  }
  if (isWorkspaceLinkError(error)) {
    return {
      ok: false,
      code: "error",
      message: errorMessage(error),
      retryable: false,
    };
  }
  if (isMissingTableError(error)) {
    const table = missingTableName(error);
    return {
      ok: false,
      code: "missing-table",
      message: table
        ? `Supabase table "${table}" is missing or not in the API schema yet. Your session is still valid; check the project schema or try again after a deploy.`
        : "A Supabase table is missing or not in the API schema yet. Your session is still valid; check the project schema or try again after a deploy.",
      retryable: true,
    };
  }
  if (isOfflineError(error)) {
    return { ok: false, code: "offline", message: "Could not reach Supabase. Check your network, then retry.", retryable: true };
  }
  const detail = errorMessage(error).slice(0, 240);
  return { ok: false, code: "error", message: detail || "Elevation HFC could not load data.", retryable: true };
}