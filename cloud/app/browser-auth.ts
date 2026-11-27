"use client";

export type PublicConfig = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  googleEnabled: boolean;
  version: string;
};

export async function loadConfig(): Promise<PublicConfig | null> {
  const response = await fetch("/api/config", { cache: "no-store" });
  if (!response.ok) return null;
  const body = await response.json() as Partial<PublicConfig>;
  if (!body.supabaseUrl || !body.supabaseAnonKey) return null;
  return {
    supabaseUrl: body.supabaseUrl,
    supabaseAnonKey: body.supabaseAnonKey,
    googleEnabled: body.googleEnabled === true,
    version: body.version ?? "",
  };
}

export async function browserClient(config: PublicConfig) {
  const { createBrowserClient } = await import("@supabase/ssr");
  return createBrowserClient(config.supabaseUrl, config.supabaseAnonKey);
}
