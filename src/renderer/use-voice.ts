import { useCallback, useEffect, useRef, useState } from "react";
import {
  afterSilenceMiss,
  downsample,
  encodeWav,
  heardAudio,
  liveSpeechEngine,
  microphoneMessage,
  pendingSpeech,
  rms,
  silenceStop,
  speakableText,
  type SpeechEngine,
} from "../shared/voice";

export type VoicePhase = "idle" | "listening" | "transcribing";
type ListenMode = "dictate" | "conversation";

type Capture = {
  peak: number;
  started: number;
  levels: { at: number; rms: number }[];
  take: () => Float32Array;
  close: () => void;
};

async function constraintsFor(label: string): Promise<MediaTrackConstraints> {
  const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (!label || label === "system" || !navigator.mediaDevices?.enumerateDevices) return audio;
  const devices = await navigator.mediaDevices.enumerateDevices();
  const match = devices.find((device) => device.kind === "audioinput" && (device.label === label || device.deviceId === label));
  if (match?.deviceId) audio.deviceId = { exact: match.deviceId };
  return audio;
}

async function openCapture(label: string, onLevel: (level: number) => void): Promise<Capture> {
  if (!navigator.mediaDevices?.getUserMedia) {
    const error = new Error("No microphone was found.");
    error.name = "NotFoundError";
    throw error;
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: await constraintsFor(label) });
  const audio = new AudioContext();
  const source = audio.createMediaStreamSource(stream);
  const processor = audio.createScriptProcessor(4096, 1, 1);
  const mute = audio.createGain();
  mute.gain.value = 0;
  const chunks: Float32Array[] = [];
  const capture: Capture = {
    peak: 0,
    started: Date.now(),
    levels: [],
    take: () => {
      const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const joined = new Float32Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        joined.set(chunk, offset);
        offset += chunk.length;
      }
      capture.close();
      return downsample(joined, audio.sampleRate || 48000);
    },
    close: () => {
      processor.onaudioprocess = null;
      try { processor.disconnect(); source.disconnect(); mute.disconnect(); } catch { /* already stopped */ }
      for (const track of stream.getTracks()) track.stop();
      void audio.close();
    },
  };
  processor.onaudioprocess = (event) => {
    const copy = new Float32Array(event.inputBuffer.getChannelData(0));
    chunks.push(copy);
    const level = rms(copy);
    capture.peak = Math.max(capture.peak, level);
    capture.levels.push({ at: Date.now(), rms: level });
    if (capture.levels.length > 80) capture.levels.shift();
    onLevel(Math.min(1, level * 4));
  };
  source.connect(processor);
  processor.connect(mute);
  mute.connect(audio.destination);
  return capture;
}

export function useVoice(options: {
  microphone: string;
  engine: SpeechEngine;
  voice: string;
  rate: number;
  onText: (text: string, mode: ListenMode) => void;
}) {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [level, setLevel] = useState(0);
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState("");
  const [conversation, setConversation] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const conversationRef = useRef(false);
  const captureRef = useRef<Capture | null>(null);
  const modeRef = useRef<ListenMode>("dictate");
  const misses = useRef(0);
  const queue = useRef<string[]>([]);
  const pumping = useRef(false);
  const spoken = useRef(0);
  const token = useRef(0);
  const finalReply = useRef(false);
  const restarted = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const monitorRef = useRef<Capture | null>(null);
  const speakDone = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  const beginRef = useRef<(mode: ListenMode) => Promise<void>>(async () => undefined);
  const finishRef = useRef<(mode: ListenMode) => Promise<void>>(async () => undefined);

  useEffect(() => window.hermesDesk.onVoiceProgress?.((item) => {
    setProgress(`${item.label}${item.ratio > 0 && item.ratio < 1 ? `, ${Math.round(item.ratio * 100)}%` : ""}`);
  }) ?? (() => undefined), []);

  const stopSpeaking = useCallback((next: "listen" | "idle" = "idle") => {
    queue.current = [];
    pumping.current = false;
    speakDone.current?.();
    speakDone.current = null;
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    audioRef.current = null;
    monitorRef.current?.close();
    monitorRef.current = null;
    setSpeaking(false);
    if (next === "listen" && conversationRef.current) void beginRef.current("conversation");
  }, []);

  const begin = useCallback(async (mode: ListenMode) => {
    captureRef.current?.close();
    captureRef.current = null;
    modeRef.current = mode;
    setNote("");
    setProgress("");
    try {
      const capture = await openCapture(optionsRef.current.microphone, setLevel);
      if (!alive.current) {
        capture.close();
        return;
      }
      captureRef.current = capture;
      setPhase("listening");
    } catch (error) {
      const name = error instanceof Error && error.name ? error.name : "Error";
      const privacy = name === "NotAllowedError" || name === "NotReadableError" || name === "SecurityError"
        ? await window.hermesDesk.voicePrivacy().catch(() => "unknown" as const)
        : "unknown";
      const local = mode === "conversation" ? " Live voice stays on this computer." : "";
      setNote(`${microphoneMessage(name, privacy)}${local}`);
      setPhase("idle");
      if (mode === "conversation") {
        conversationRef.current = false;
        setConversation(false);
      }
    }
  }, []);
  beginRef.current = begin;

  const finish = useCallback(async (mode: ListenMode) => {
    const capture = captureRef.current;
    captureRef.current = null;
    setPhase("transcribing");
    setLevel(0);
    if (!capture) {
      setPhase("idle");
      return;
    }
    const samples = capture.take();
    const duration = Date.now() - capture.started;
    const again = () => {
      if (mode === "conversation" && afterSilenceMiss(misses.current) === "listen") void beginRef.current("conversation");
      else if (mode === "conversation") {
        conversationRef.current = false;
        setConversation(false);
      }
    };
    if (!heardAudio(capture.peak, duration)) {
      misses.current += 1;
      setNote(microphoneMessage("nothing", "unknown"));
      setPhase("idle");
      again();
      return;
    }
    try {
      const text = await window.hermesDesk.transcribe(encodeWav(samples));
      setProgress("");
      misses.current = 0;
      setNote("");
      setPhase("idle");
      optionsRef.current.onText(text, mode);
    } catch (error) {
      setProgress("");
      const message = error instanceof Error ? error.message : microphoneMessage("nothing", "unknown");
      setNote(message);
      setPhase("idle");
      if (mode === "conversation" && message.includes("Nothing was heard")) {
        misses.current += 1;
        again();
      }
    }
  }, []);
  finishRef.current = finish;

  const speakOne = useCallback(async (sentence: string) => {
    const picked = optionsRef.current;
    const engine = conversationRef.current ? liveSpeechEngine(picked.engine).engine : picked.engine;
    const voice = picked.voice;
    const rate = picked.rate;
    const windows = () => new Promise<void>((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth) {
        resolve();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(sentence);
      utterance.rate = rate;
      const match = voice ? synth.getVoices().find((item) => item.name === voice) : undefined;
      if (match) utterance.voice = match;
      const done = () => {
        speakDone.current = null;
        resolve();
      };
      speakDone.current = done;
      utterance.onend = done;
      utterance.onerror = done;
      synth.speak(utterance);
    });
    if (engine === "windows") {
      await windows();
      return;
    }
    try {
      const spokenAudio = await window.hermesDesk.speak(sentence);
      if (!pumping.current) return;
      await new Promise<void>((resolve) => {
        const copy = new Uint8Array(spokenAudio.audio.byteLength);
        copy.set(spokenAudio.audio);
        const url = URL.createObjectURL(new Blob([copy.buffer], { type: spokenAudio.mime }));
        const audio = new Audio(url);
        audioRef.current = audio;
        const done = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          speakDone.current = null;
          resolve();
        };
        speakDone.current = () => {
          audio.pause();
          done();
        };
        audio.onended = done;
        audio.onerror = done;
        void audio.play().catch(done);
      });
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The reply could not be spoken.");
      await windows();
    }
  }, []);

  const armBarge = useCallback(async () => {
    if (monitorRef.current || !conversationRef.current) return;
    try {
      let hits = 0;
      const started = Date.now();
      monitorRef.current = await openCapture(optionsRef.current.microphone, (levelNow) => {
        if (Date.now() - started < 700) return;
        hits = levelNow > 0.55 ? hits + 1 : 0;
        if (hits >= 3) stopSpeaking("listen");
      });
    } catch {
      monitorRef.current = null;
    }
  }, [stopSpeaking]);

  const pump = useCallback(async () => {
    if (pumping.current) return;
    pumping.current = true;
    setSpeaking(true);
    while (queue.current.length && pumping.current) {
      const sentence = queue.current.shift();
      if (!sentence) break;
      if (conversationRef.current) void armBarge();
      await speakOne(sentence);
      monitorRef.current?.close();
      monitorRef.current = null;
    }
    const keepGoing = pumping.current;
    pumping.current = false;
    setSpeaking(false);
    if (keepGoing && conversationRef.current && finalReply.current && !queue.current.length && restarted.current !== token.current && !captureRef.current) {
      restarted.current = token.current;
      finalReply.current = false;
      void beginRef.current("conversation");
    }
  }, [armBarge, speakOne]);

  useEffect(() => {
    if (phase !== "listening") return undefined;
    const timer = window.setInterval(() => {
      const capture = captureRef.current;
      if (!capture) return;
      const now = Date.now();
      if (now - capture.started > 30_000 || silenceStop(capture.levels, now)) void finishRef.current(modeRef.current);
    }, 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => () => {
    alive.current = false;
    captureRef.current?.close();
    monitorRef.current?.close();
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
  }, []);

  const toggleMic = useCallback(() => {
    if (captureRef.current) {
      void finishRef.current(modeRef.current);
      return;
    }
    if (pumping.current || audioRef.current) {
      stopSpeaking(conversationRef.current ? "listen" : "idle");
      if (!conversationRef.current) void beginRef.current("dictate");
      return;
    }
    void beginRef.current(conversationRef.current ? "conversation" : "dictate");
  }, [stopSpeaking]);

  const toggleConversation = useCallback(() => {
    if (conversationRef.current) {
      conversationRef.current = false;
      setConversation(false);
      captureRef.current?.close();
      captureRef.current = null;
      stopSpeaking("idle");
      setPhase("idle");
      return;
    }
    conversationRef.current = true;
    setConversation(true);
    misses.current = 0;
    setNote(liveSpeechEngine(optionsRef.current.engine).note);
    void beginRef.current("conversation");
  }, [stopSpeaking]);

  const feedReply = useCallback((text: string, final: boolean, enabled: boolean, replyToken: number) => {
    if (replyToken !== token.current) {
      token.current = replyToken;
      spoken.current = 0;
      finalReply.current = false;
    }
    if (!enabled) {
      if (final) finalReply.current = true;
      return;
    }
    const next = pendingSpeech(speakableText(text), spoken.current, final);
    spoken.current = next.spoken;
    finalReply.current = final;
    if (next.sentences.length) {
      queue.current.push(...next.sentences);
      void pump();
    } else if (final && conversationRef.current && !pumping.current && !queue.current.length && restarted.current !== replyToken && !captureRef.current) {
      restarted.current = replyToken;
      void beginRef.current("conversation");
    }
  }, [pump]);

  return { phase, level, note, progress, conversation, speaking, toggleMic, toggleConversation, stopSpeaking: () => stopSpeaking(conversationRef.current ? "listen" : "idle"), feedReply };
}
