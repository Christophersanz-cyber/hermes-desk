import { verifyAccessToken } from "./auth";
import { readEnv, type AppEnv } from "./env";
import type { CloudStore } from "./store";
import { unavailableStore } from "./store";
import { createAdmin, SupabaseStore } from "./supabase-store";
import type { AuthUser } from "./types";

export type Runtime = {
  env: AppEnv;
  store: CloudStore;
  fetchImpl: typeof fetch;
  now: () => Date;
  aborts: Map<string, AbortController>;
  linkHits: Map<string, { count: number; reset: number }>;
  verifyUser: (token: string) => Promise<AuthUser | null>;
};

const aborts = new Map<string, AbortController>();
const linkHits = new Map<string, { count: number; reset: number }>();
let override: Runtime | null = null;

export function setRuntime(runtime: Runtime | null): void {
  override = runtime;
}

export function buildRuntime(env: AppEnv = readEnv()): Runtime {
  const configured = Boolean(env.supabaseUrl && env.serviceRoleKey);
  const store = configured ? new SupabaseStore(createAdmin(env)) : unavailableStore();
  return {
    env,
    store,
    fetchImpl: globalThis.fetch,
    now: () => new Date(),
    aborts,
    linkHits,
    verifyUser: (token) => verifyAccessToken(token, env),
  };
}

export function getRuntime(): Runtime {
  return override ?? buildRuntime();
}
