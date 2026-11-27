/**
 * Estimates for the monthly spend cap. They are not invoices.
 * Claude rates match the Opus-class estimate in the cloud plan:
 * about $5 per million input tokens and $25 per million output tokens.
 * Nous and ChatGPT rates are conservative cap estimates so a busy month stops early.
 * Ollama runs on the laptop and costs the cloud nothing.
 */
export const COST_PER_MILLION: Record<string, { input: number; output: number }> = {
  claude: { input: 5, output: 25 },
  nous: { input: 5, output: 15 },
  chatgpt: { input: 2, output: 8 },
  ollama: { input: 0, output: 0 },
};

export function estimateUsd(provider: string, tokensIn: number, tokensOut: number): number {
  const rate = COST_PER_MILLION[provider] ?? { input: 0, output: 0 };
  const usd = (Math.max(0, tokensIn) * rate.input + Math.max(0, tokensOut) * rate.output) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

export function estimateTokens(text: string): number {
  const count = Math.ceil(text.length / 4);
  return count > 0 ? count : 1;
}

export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
