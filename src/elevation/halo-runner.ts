import type { ElevationHaloEngine, ElevationHaloRunProgress } from "../shared/elevation";
import { assembleHaloPrompt, haloBrainDisplayName, haloDraftEmailGuardrail, haloFallbackUsed, haloProviderUnavailableMessage, resolveHaloBrain, type ElevationHaloPromptBundle } from "./halo";
import type { BrainId } from "../shared/brain";
import type { ModelAvailability } from "../shared/models";

export type HaloLocalRun = (input: {
  brain: BrainId;
  prompt: string;
  onDelta?: (text: string) => void;
  onThinking?: (text: string) => void;
  onStep?: (text: string) => void;
}) => Promise<{ ok: true; text: string; provider: string } | { ok: false; message: string }>;

export async function runHaloPrompt(
  engine: ElevationHaloEngine,
  deskBrain: string,
  bundle: ElevationHaloPromptBundle,
  availability: ModelAvailability,
  runLocal: HaloLocalRun,
  onDelta?: (text: string) => void,
  progress?: ElevationHaloRunProgress,
): Promise<{ ok: true; text: string; provider: string; brainLabel: string; fallbackUsed: boolean; requestedBrain: string } | { ok: false; message: string }> {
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
  let generating = false;
  const reply = await runLocal({
    brain,
    prompt,
    onDelta: (text) => {
      if (!generating) {
        generating = true;
        progress?.onStep?.("Generating response");
      }
      progress?.onDelta?.(text);
      onDelta?.(text);
    },
    onThinking: progress?.onThinking,
    onStep: (label) => progress?.onStep?.(label),
  });
  if (!reply.ok) return reply;
  const guard = haloDraftEmailGuardrail(bundle.skillId, reply.text);
  if (!guard.ok) return { ok: false, message: guard.message };
  const requestedBrain = haloBrainDisplayName(brain);
  const brainLabel = haloBrainDisplayName(reply.provider || brain);
  return {
    ...reply,
    brainLabel,
    requestedBrain,
    fallbackUsed: haloFallbackUsed(brain, reply.provider || brain),
  };
}
