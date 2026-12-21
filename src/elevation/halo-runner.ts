import type { ElevationHaloEngine } from "../shared/elevation";
import { assembleHaloPrompt, haloDraftEmailGuardrail, haloProviderUnavailableMessage, resolveHaloBrain, type ElevationHaloPromptBundle } from "./halo";
import type { BrainId } from "../shared/brain";
import type { ModelAvailability } from "../shared/models";

export type HaloLocalRun = (input: {
  brain: BrainId;
  prompt: string;
  onDelta?: (text: string) => void;
}) => Promise<{ ok: true; text: string; provider: string } | { ok: false; message: string }>;

export async function runHaloPrompt(
  engine: ElevationHaloEngine,
  deskBrain: string,
  bundle: ElevationHaloPromptBundle,
  availability: ModelAvailability,
  runLocal: HaloLocalRun,
  onDelta?: (text: string) => void,
): Promise<{ ok: true; text: string; provider: string } | { ok: false; message: string }> {
  const brain = resolveHaloBrain(engine, deskBrain);
  const ready = brain === "ollama"
    ? availability.ollama && (availability.ollamaModels?.length ?? 0) > 0
    : brain === "chatgpt"
      ? (availability.codexCli ?? availability.chatgpt)
      : (availability.claudeCli ?? availability.claude);
  if (!ready) {
    return { ok: false, message: haloProviderUnavailableMessage(engine, brain) };
  }
  const prompt = assembleHaloPrompt(bundle);
  const reply = await runLocal({ brain, prompt, onDelta });
  if (!reply.ok) return reply;
  const guard = haloDraftEmailGuardrail(bundle.skillId, reply.text);
  if (!guard.ok) return { ok: false, message: guard.message };
  return reply;
}