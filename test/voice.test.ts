import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultSettings, patchSettings } from "../src/hermes/settings";
import { transcribeLocal } from "../src/main/voice-engine";
import {
  downloadHostAllowed,
  edgeSsml,
  encodeWav,
  heardAudio,
  isBlankTranscript,
  microphoneMessage,
  pendingSpeech,
  privacyFromRegistry,
  liveSpeechEngine,
  repliesSpoken,
  silenceStop,
  speakableText,
  transcriptFromWhisper,
  VOICE_DENIED,
  VOICE_NOTHING,
  VOICE_NO_MIC,
  VOICE_PRIVACY,
  voiceDownloadAllowed,
  WHISPER_MODEL_URL,
} from "../src/shared/voice";

describe("voice", () => {
  it("keeps the live loop on this computer", () => {
    expect(liveSpeechEngine("windows")).toEqual({ engine: "windows", note: "Live voice stays on this computer." });
    expect(liveSpeechEngine("piper").engine).toBe("piper");
    expect(liveSpeechEngine("edge")).toEqual({
      engine: "windows",
      note: "Live voice stays on this computer. Edge is not used for the loop.",
    });
  });

  it("names the microphone problem", () => {
    expect(microphoneMessage("NotFoundError", "unknown")).toBe(VOICE_NO_MIC);
    expect(microphoneMessage("NotAllowedError", "unknown")).toBe(VOICE_DENIED);
    expect(microphoneMessage("NotAllowedError", "deny")).toBe(VOICE_PRIVACY);
    expect(microphoneMessage("nothing", "allow")).toBe(VOICE_NOTHING);
    expect(microphoneMessage("NotAllowedError", "deny")).not.toContain("stopped before it heard anything");
    expect(privacyFromRegistry(" Deny \n")).toBe("deny");
    expect(privacyFromRegistry("Allow")).toBe("allow");
  });

  it("keeps speech downloads off xAI and on the pinned hosts", () => {
    expect(voiceDownloadAllowed(WHISPER_MODEL_URL)).toBe(true);
    expect(voiceDownloadAllowed("https://api.x.ai/v1/audio")).toBe(false);
    expect(downloadHostAllowed("cdn-lfs.huggingface.co")).toBe(true);
    expect(downloadHostAllowed("api.x.ai")).toBe(false);
    expect(WHISPER_MODEL_URL).not.toContain("x.ai");
  });

  it("stops after silence and ignores a quiet clip", () => {
    expect(silenceStop([{ at: 0, rms: 0.01 }], 2000)).toBe(false);
    expect(silenceStop([{ at: 0, rms: 0.2 }, { at: 500, rms: 0.2 }], 2000)).toBe(true);
    expect(heardAudio(0.001, 2000)).toBe(false);
    expect(heardAudio(0.04, 500)).toBe(true);
  });

  it("skips code and links, then speaks finished sentences", () => {
    const clean = speakableText("See https://example.com/a now.\n```js\nconst key = 1;\n```\nDone.");
    expect(clean).not.toContain("https://");
    expect(clean).not.toContain("const key");
    expect(clean).toContain("Done.");
    const first = pendingSpeech("Hello there. More is coming", 0, false);
    expect(first.sentences).toEqual(["Hello there."]);
    const rest = pendingSpeech("Hello there. More is coming", first.spoken, true);
    expect(rest.sentences).toEqual(["More is coming"]);
  });

  it("writes a wav header and reads whisper text", () => {
    const wav = encodeWav(new Float32Array([0, 0.5, -0.5]), 16000);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(transcriptFromWhisper("whisper_init\nhello from the mic\n")).toBe("hello from the mic");
    expect(isBlankTranscript("[BLANK_AUDIO]")).toBe(true);
    expect(edgeSsml("a < b", "en-US-AriaNeural", 1)).toContain("a &lt; b");
    expect(edgeSsml("hi", "nope", 1)).toContain("en-US-AriaNeural");
  });

  it("keeps per-bot speech without dropping the name", () => {
    const base = patchSettings(defaultSettings(), {
      speakReplies: true,
      speechRate: 1.2,
      whisperDevice: "gpu",
      bots: { "front-desk": { displayName: "Ada", speakReplies: true } },
    });
    expect(base.speechRate).toBe(1.2);
    expect(base.whisperDevice).toBe("gpu");
    expect(patchSettings(base, { speechRate: 9 }).speechRate).toBe(1.2);
    const merged = patchSettings(base, { bots: { "front-desk": { speakReplies: false } } });
    expect(merged.bots["front-desk"]).toMatchObject({ displayName: "Ada", speakReplies: false });
    expect(repliesSpoken(merged, "front-desk", false)).toBe(false);
    expect(repliesSpoken(merged, "other", false)).toBe(true);
    expect(repliesSpoken(base, "front-desk", true)).toBe(true);
  });

  it("transcribes a wav with the local runner and does not call out", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-voice-"));
    const folder = path.join(dir, "voice", "whisper-cpu");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "whisper-cli.exe"), "not a real program");
    writeFileSync(path.join(dir, "voice", "ggml-base.en.bin"), "model");
    const text = await transcribeLocal(dir, Buffer.alloc(2000, 1), "cpu", () => undefined, async (_file, args) => {
      expect(args.join(" ")).toContain("ggml-base.en.bin");
      expect(args.join(" ")).not.toContain("x.ai");
      return { code: 0, stdout: "turn on the lamp\n", stderr: "" };
    });
    expect(text).toBe("turn on the lamp");
    await expect(transcribeLocal(dir, Buffer.alloc(2000, 1), "cpu", () => undefined, async () => ({
      code: 0,
      stdout: "[BLANK_AUDIO]",
      stderr: "",
    }))).rejects.toThrow(VOICE_NOTHING);
    expect(readFileSync(path.join(folder, "whisper-cli.exe"), "utf8")).toContain("not a real");
  });

  it("does not use the browser speech recognizer", () => {
    const source = readFileSync(path.join("src", "renderer", "components", "DeskScreen.tsx"), "utf8");
    expect(source).not.toContain("webkitSpeechRecognition");
    expect(source).not.toContain("stopped before it heard anything");
  });
});
