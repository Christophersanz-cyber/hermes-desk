/**
 * The model line under a Hermes-gateway reply. It names the model Hermes really ran (its usage block
 * reports the live agent's model, after any fallback), not the model in the profile's config. When
 * Hermes switched models mid-turn the line says so, instead of claiming the configured one answered.
 */
function bare(model: string): string {
  return model.trim().toLowerCase().replace(/^[a-z0-9_-]+\//, "");
}

export function sameModel(a: string, b: string): boolean {
  if (!a || !b) return true;
  return a.trim().toLowerCase() === b.trim().toLowerCase() || bare(a) === bare(b);
}

export function gatewayStamp(input: { configured: string; actual: string | null; switched: boolean }): { model: string; reason: string } | null {
  const configured = input.configured.trim();
  const actual = (input.actual || "").trim();
  const model = actual || configured;
  if (!model) return null;
  const fellBack = input.switched || (Boolean(configured) && Boolean(actual) && !sameModel(configured, actual));
  if (!fellBack) return { model, reason: "This bot's model." };
  return {
    model,
    reason: configured && !sameModel(configured, model)
      ? `Fallback: this bot's model (${configured}) could not answer, so Hermes used ${model}.`
      : "Fallback: Hermes switched models during this reply.",
  };
}
