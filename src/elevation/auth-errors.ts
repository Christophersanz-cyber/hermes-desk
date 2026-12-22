export type ElevationRestoreFailure = "transient" | "rejected";

function errorName(error: unknown): string {
  if (error && typeof error === "object" && "name" in error) return String((error as { name: unknown }).name);
  return "";
}

function errorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) return String((error as { code: unknown }).code ?? "");
  return "";
}

function errorStatus(error: unknown): number {
  if (error && typeof error === "object" && "status" in error && typeof (error as { status: unknown }).status === "number") {
    return (error as { status: number }).status;
  }
  return 0;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return "";
}

export function classifyElevationRestoreError(error: unknown): ElevationRestoreFailure {
  if (!error) return "transient";
  const name = errorName(error);
  const code = errorCode(error).toLowerCase();
  const status = errorStatus(error);
  const message = errorMessage(error).toLowerCase();
  if (name === "AuthRetryableFetchError" || status === 0 || status >= 500 || status === 429) return "transient";
  if (
    message.includes("fetch failed")
    || message.includes("network")
    || message.includes("timeout")
    || message.includes("offline")
    || message.includes("enotfound")
    || message.includes("econnrefused")
    || message.includes("econnreset")
    || message.includes("temporarily unavailable")
  ) {
    return "transient";
  }
  if (
    code === "refresh_token_not_found"
    || code === "refresh_token_already_used"
    || code === "session_expired"
    || code === "session_not_found"
    || code === "invalid_grant"
    || code === "user_banned"
    || message.includes("invalid refresh token")
    || message.includes("refresh token not found")
    || message.includes("already used")
    || message.includes("session expired")
    || message.includes("invalid claim")
    || status === 401
    || status === 403
  ) {
    return "rejected";
  }
  if (status === 400 && (message.includes("refresh") || message.includes("token") || message.includes("session"))) {
    return "rejected";
  }
  return "transient";
}
