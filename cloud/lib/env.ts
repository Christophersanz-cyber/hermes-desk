export type AppEnv = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  serviceRoleKey: string;
  anthropicKey: string;
  nousKey: string;
  openaiKey: string;
  brainModel: string;
  monthlyCapUsd: number;
  workerPepper: string;
  googleEnabled: boolean;
};

export function readEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const supabaseUrl = source.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const supabaseAnonKey = source.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";
  const capRaw = source.BRAIN_MONTHLY_CAP_USD?.trim() ?? "";
  const cap = capRaw === "" ? 25 : Number(capRaw);
  const brainModel = source.BRAIN_MODEL?.trim() || "claude-opus-5-5";
  return {
    supabaseUrl,
    supabaseAnonKey,
    serviceRoleKey: source.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "",
    anthropicKey: source.ANTHROPIC_API_KEY?.trim() ?? "",
    nousKey: source.NOUS_API_KEY?.trim() ?? "",
    openaiKey: source.OPENAI_API_KEY?.trim() ?? "",
    brainModel,
    monthlyCapUsd: Number.isFinite(cap) && cap >= 0 ? cap : 25,
    workerPepper: source.WORKER_TOKEN_PEPPER?.trim() ?? "",
    googleEnabled: Boolean(supabaseUrl && supabaseAnonKey),
  };
}
