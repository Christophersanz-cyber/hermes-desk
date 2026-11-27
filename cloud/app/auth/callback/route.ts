import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { readEnv } from "../../../lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const env = readEnv();
  const home = new URL("/", url.origin);
  if (!code || !env.supabaseUrl || !env.supabaseAnonKey) {
    home.searchParams.set("error", "signin");
    return NextResponse.redirect(home);
  }
  const cookieStore = await cookies();
  const supabase = createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) cookieStore.set(cookie.name, cookie.value, cookie.options);
      },
    },
  });
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    home.searchParams.set("error", "signin");
    return NextResponse.redirect(home);
  }
  return NextResponse.redirect(new URL("/desk", url.origin));
}
