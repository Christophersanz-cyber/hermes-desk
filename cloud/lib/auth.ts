import type { AppEnv } from "./env";
import { jsonError } from "./http";
import { createAdmin } from "./supabase-store";
import type { AuthUser } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function verifyAccessToken(token: string, env: AppEnv): Promise<AuthUser | null> {
  if (process.env.NODE_ENV !== "production" && process.env.CLOUD_AUTH === "test" && token.startsWith("test:")) {
    const id = token.slice("test:".length);
    if (!UUID.test(id)) return null;
    return { id, email: "user@example.com", displayName: "Cloud test" };
  }
  if (!env.supabaseUrl || !env.serviceRoleKey) return null;
  const client = createAdmin(env);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  const meta = data.user.user_metadata as { display_name?: unknown; full_name?: unknown } | undefined;
  const display = typeof meta?.display_name === "string" ? meta.display_name : typeof meta?.full_name === "string" ? meta.full_name : "";
  return { id: data.user.id, email: data.user.email ?? "", displayName: display };
}

export async function requireUser(request: Request, verify: (token: string) => Promise<AuthUser | null>): Promise<AuthUser | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) return jsonError(401, "Sign in to continue.");
  const user = await verify(token);
  if (!user) return jsonError(401, "Sign in to continue.");
  return user;
}
