/**
 * Elevate OS reads replies aloud itself when voice is on. Hermes also has a text_to_speech tool, and a small
 * fallback model called it on its own (2026-12-15: a plain question came back with an unrequested .mp3).
 * So Hermes is told not to make audio unless the owner asks for it in the same message.
 */
export const AUDIO_RULE =
  "Do not call text_to_speech or attach audio files. Elevate OS reads replies aloud itself when voice is on. Only make audio when the message above asks for an audio file.";

const ASKS_FOR_AUDIO = /\b(audio|mp3|text[- ]to[- ]speech|tts|voice ?(memo|note|message|clip)|read (it|this|that) (aloud|out loud)|say it out loud|narrate)\b/i;

export function asksForAudio(text: string): boolean {
  return ASKS_FOR_AUDIO.test(text);
}

/** A file Hermes's text_to_speech tool wrote (tts_20261215_105234_673275.mp3). */
export function isMadeSpeech(name: string): boolean {
  return /^tts_\d{8}_\d{6}_\d+\.(mp3|wav|ogg|m4a|opus)$/i.test(name);
}
