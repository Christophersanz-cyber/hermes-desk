export const VOICE_NO_MIC = "No microphone was found.";
export const VOICE_DENIED = "Microphone permission was denied.";
export const VOICE_PRIVACY = "Windows microphone privacy is turned off. Open Settings, Privacy and security, Microphone, and allow desktop apps to use it.";
export const VOICE_NOTHING = "Nothing was heard. Speak closer to the microphone and try again.";
export const VOICE_BUSY = "The microphone is in use by another app, or Windows is blocking it.";

export type SpeechEngine = "windows" | "piper" | "edge";
export type WhisperDevice = "cpu" | "gpu";
export type MicPrivacy = "allow" | "deny" | "unknown";

export const WHISPER_CPU_URL = "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";
export const WHISPER_GPU_URL = "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-win-cuda-12.4.0-x64.zip";
export const WHISPER_MODEL_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin";
export const PIPER_URL = "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip";
export const PIPER_VOICE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx";
export const PIPER_VOICE_JSON_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json";

export const EDGE_VOICES = [
  { id: "en-US-AriaNeural", label: "Aria" },
  { id: "en-US-JennyNeural", label: "Jenny" },
  { id: "en-US-GuyNeural", label: "Guy" },
] as const;

const START_URLS = new Set([
  WHISPER_CPU_URL,
  WHISPER_GPU_URL,
  WHISPER_MODEL_URL,
  PIPER_URL,
  PIPER_VOICE_URL,
  PIPER_VOICE_JSON_URL,
]);

export function voiceDownloadAllowed(url: string): boolean {
  if (!START_URLS.has(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.hostname.endsWith("x.ai") && parsed.hostname !== "x.ai";
  } catch {
    return false;
  }
}

export function downloadHostAllowed(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "x.ai" || host.endsWith(".x.ai")) return false;
  return host === "github.com"
    || host.endsWith(".githubusercontent.com")
    || host === "huggingface.co"
    || host.endsWith(".huggingface.co")
    || host.endsWith(".hf.co");
}

export function speechRateAllowed(value: number): boolean {
  return Number.isFinite(value) && value >= 0.6 && value <= 1.6;
}

export function voiceNameAllowed(value: string): boolean {
  if (value.length > 160) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 32) return false;
  }
  return true;
}

export function microphoneMessage(kind: string, privacy: MicPrivacy): string {
  if (kind === "NotFoundError" || kind === "DevicesNotFoundError" || kind === "OverconstrainedError") return VOICE_NO_MIC;
  if (kind === "NotAllowedError" || kind === "PermissionDeniedError" || kind === "SecurityError") {
    return privacy === "deny" ? VOICE_PRIVACY : VOICE_DENIED;
  }
  if (kind === "NotReadableError") return privacy === "deny" ? VOICE_PRIVACY : VOICE_BUSY;
  if (kind === "nothing") return VOICE_NOTHING;
  return "Voice input could not start. Check the microphone and try again.";
}

export function privacyFromRegistry(text: string): MicPrivacy {
  const value = text.trim().toLowerCase();
  if (value === "allow") return "allow";
  if (value === "deny") return "deny";
  return "unknown";
}

export function liveSpeechEngine(engine: SpeechEngine): { engine: SpeechEngine; note: string } {
  if (engine === "edge") {
    return { engine: "windows", note: "Live voice stays on this computer. Edge is not used for the loop." };
  }
  return { engine, note: "Live voice stays on this computer." };
}

export function repliesSpoken(
  settings: { speakReplies: boolean; bots: Record<string, { speakReplies?: boolean | null } | undefined> },
  slug: string,
  conversation: boolean,
): boolean {
  if (conversation) return true;
  const own = settings.bots[slug]?.speakReplies;
  if (typeof own === "boolean") return own;
  return settings.speakReplies;
}

export function rms(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

export function heardAudio(peak: number, durationMs: number): boolean {
  return peak >= 0.015 && durationMs >= 280;
}

export function silenceStop(samples: { at: number; rms: number }[], now: number, holdMs = 1200): boolean {
  const speech = samples.filter((sample) => sample.rms >= 0.02);
  if (!speech.length) return false;
  const started = speech[0].at;
  if (now - started < 400) return false;
  return now - speech[speech.length - 1].at >= holdMs;
}

export function downsample(input: Float32Array, fromRate: number, toRate = 16000): Float32Array {
  if (fromRate <= toRate) return input;
  const ratio = fromRate / toRate;
  const length = Math.floor(input.length / ratio);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export function encodeWav(samples: Float32Array, sampleRate = 16000): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return bytes;
}

export function speakableText(markdown: string): string {
  let text = markdown.replace(/```[\s\S]*?```/g, " ");
  const open = text.lastIndexOf("```");
  if (open >= 0) text = text.slice(0, open);
  text = text.replace(/`[^`\n]+`/g, " ");
  text = text.replace(/!\[[^\]]*]\([^)]*\)/g, " ");
  text = text.replace(/\[([^\]]+)]\((?:https?:\/\/[^)\s]+)\)/gi, "$1");
  text = text.replace(/https?:\/\/\S+/gi, " ");
  text = text.replace(/www\.\S+/gi, " ");
  text = text.replace(/^#{1,6}\s+/gm, "");
  text = text.replace(/[*_~>]/g, " ");
  return text.replace(/\s+/g, " ").trim();
}

export function pendingSpeech(clean: string, spoken: number, flush: boolean): { sentences: string[]; spoken: number } {
  const rest = clean.slice(Math.max(0, spoken));
  const sentences: string[] = [];
  const pattern = /[^.!?\n]*[.!?]+(?=\s|$)/g;
  let consumed = 0;
  for (const match of rest.matchAll(pattern)) {
    const sentence = match[0].trim();
    const end = (match.index ?? 0) + match[0].length;
    if (sentence) sentences.push(sentence);
    consumed = end;
  }
  if (flush) {
    const tail = rest.slice(consumed).trim();
    if (tail) sentences.push(tail);
    consumed = rest.length;
  }
  return { sentences, spoken: Math.min(clean.length, spoken + consumed) };
}

const BLANK = /^(?:\[(?:blank_audio|silence|noise|music)\]|\(silence\)|\(blank audio\)|thank you\.?|thanks for watching\.?|you\.?)$/i;

export function transcriptFromWhisper(stdout: string): string {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const kept = lines.filter((line) => !/^(whisper_|ggml_|main:|system_info|load time|mel time|sample time|encode time|decode time|total time|\[(?:00:)?\d)/i.test(line));
  return kept.join(" ").replace(/\s+/g, " ").trim();
}

export function isBlankTranscript(text: string): boolean {
  return !text.trim() || BLANK.test(text.trim());
}

export function whisperArgs(model: string, wav: string): string[] {
  return ["-m", model, "-f", wav, "-l", "en", "-nt", "-np"];
}

export function piperArgs(model: string, output: string, voice = "", rate = 1): string[] {
  const args = ["--model", model, "--output_file", output];
  if (speechRateAllowed(rate) && rate !== 1) {
    const scale = Math.min(2, Math.max(0.5, 1 / rate));
    args.push("--length_scale", scale.toFixed(2));
  }
  if (/^\d{1,3}$/.test(voice.trim())) args.push("--speaker", String(Number(voice.trim())));
  return args;
}

export function edgeSsml(text: string, voice: string, rate: number): string {
  const known = EDGE_VOICES.some((item) => item.id === voice) ? voice : EDGE_VOICES[0].id;
  const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const percent = Math.max(-40, Math.min(60, Math.round((rate - 1) * 100)));
  const signed = `${percent >= 0 ? "+" : ""}${percent}%`;
  return `<speak version="1.0" xml:lang="en-US"><voice name="${known}"><prosody rate="${signed}">${safe}</prosody></voice></speak>`;
}

export function afterSilenceMiss(streak: number): "listen" | "stop" {
  return streak >= 2 ? "stop" : "listen";
}
