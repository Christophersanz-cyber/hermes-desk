import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readdirSync, statSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import {
  downloadHostAllowed,
  edgeSsml,
  isBlankTranscript,
  PIPER_URL,
  PIPER_VOICE_JSON_URL,
  PIPER_VOICE_URL,
  piperArgs,
  privacyFromRegistry,
  transcriptFromWhisper,
  VOICE_NOTHING,
  voiceDownloadAllowed,
  WHISPER_CPU_URL,
  WHISPER_GPU_URL,
  WHISPER_MODEL_URL,
  whisperArgs,
  type MicPrivacy,
  type WhisperDevice,
} from "../shared/voice";

export type VoiceProgress = (label: string, ratio: number) => void;
export type VoiceRunner = (file: string, args: string[], cwd: string, input?: string) => Promise<{ code: number; stdout: string; stderr: string }>;

const noop: VoiceProgress = () => undefined;

function defaultRun(file: string, args: string[], cwd: string, input?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), 120_000);
    child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
    child.stdin?.end(input ?? "");
  });
}

function voiceRoot(dataDir: string): string {
  const root = path.join(dataDir, "voice");
  mkdirSync(root, { recursive: true });
  return root;
}

function findNamed(root: string, name: string): string | null {
  if (!existsSync(root)) return null;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    if (!dir) break;
    let entries: { name: string; isDirectory: () => boolean }[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.toLowerCase() === name.toLowerCase()) return full;
    }
  }
  return null;
}

function download(url: string, dest: string, onProgress: VoiceProgress, label: string): Promise<void> {
  if (!voiceDownloadAllowed(url)) return Promise.reject(new Error("That speech download is not allowed."));
  return new Promise((resolve, reject) => {
    const pull = (target: string, redirects: number) => {
      if (redirects > 5) {
        reject(new Error("The speech download was redirected too many times."));
        return;
      }
      let parsed: URL;
      try {
        parsed = new URL(target);
      } catch {
        reject(new Error("The speech download address is not valid."));
        return;
      }
      if (parsed.protocol !== "https:" || !downloadHostAllowed(parsed.hostname)) {
        reject(new Error("The speech download left the expected host."));
        return;
      }
      const req = httpsRequest(parsed, { headers: { "User-Agent": "MyBot" } }, (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          pull(new URL(res.headers.location, target).toString(), redirects + 1);
          return;
        }
        if (status !== 200) {
          res.resume();
          reject(new Error(`The speech download failed (${status}).`));
          return;
        }
        const total = Number(res.headers["content-length"] || 0);
        let got = 0;
        const file = createWriteStream(dest);
        res.on("data", (chunk: Buffer) => {
          got += chunk.length;
          if (total > 0) onProgress(label, got / total);
        });
        res.pipe(file);
        file.on("finish", () => file.close(() => resolve()));
        file.on("error", reject);
      });
      req.on("error", reject);
    };
    pull(url, 0);
  });
}

function unzip(zipPath: string, dest: string): Promise<void> {
  mkdirSync(dest, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn("tar", ["-xf", zipPath, "-C", dest], { windowsHide: true });
    let stderr = "";
    const timer = setTimeout(() => child.kill(), 120_000);
    child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || "The speech download could not be unpacked."));
    });
  });
}

async function ensureFile(url: string, dest: string, onProgress: VoiceProgress, label: string): Promise<void> {
  if (existsSync(dest) && statSync(dest).size > 0) return;
  mkdirSync(path.dirname(dest), { recursive: true });
  const partial = `${dest}.partial`;
  await download(url, partial, onProgress, label);
  rmSync(dest, { force: true });
  renameSync(partial, dest);
}

async function ensureWhisper(dataDir: string, device: WhisperDevice, onProgress: VoiceProgress): Promise<{ cli: string; model: string }> {
  const root = voiceRoot(dataDir);
  const folder = path.join(root, device === "gpu" ? "whisper-gpu" : "whisper-cpu");
  let cli = findNamed(folder, "whisper-cli.exe") ?? findNamed(folder, "whisper-cli");
  if (!cli) {
    const zip = path.join(root, device === "gpu" ? "whisper-gpu.zip" : "whisper-cpu.zip");
    await ensureFile(device === "gpu" ? WHISPER_GPU_URL : WHISPER_CPU_URL, zip, onProgress, "Downloading the speech program");
    onProgress("Preparing the speech program", 1);
    await unzip(zip, folder);
    cli = findNamed(folder, "whisper-cli.exe") ?? findNamed(folder, "whisper-cli");
  }
  if (!cli) throw new Error("The speech program did not include whisper-cli.");
  const model = path.join(root, "ggml-base.en.bin");
  await ensureFile(WHISPER_MODEL_URL, model, onProgress, "Downloading the speech model");
  return { cli, model };
}

export async function transcribeLocal(
  dataDir: string,
  wav: Buffer,
  device: WhisperDevice,
  onProgress: VoiceProgress = noop,
  run: VoiceRunner = defaultRun,
): Promise<string> {
  if (wav.length < 1000) throw new Error(VOICE_NOTHING);
  if (wav.length > 5_000_000) throw new Error("That recording is too long.");
  if (process.platform !== "win32" && run === defaultRun) {
    throw new Error("Speech recognition in Elevate OS runs on Windows.");
  }
  const { cli, model } = await ensureWhisper(dataDir, device, onProgress);
  const wavPath = path.join(os.tmpdir(), `mybot-voice-${Date.now()}.wav`);
  writeFileSync(wavPath, wav);
  try {
    onProgress("Transcribing", 1);
    const result = await run(cli, whisperArgs(model, wavPath), path.dirname(cli));
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Speech could not be transcribed.");
    const text = transcriptFromWhisper(result.stdout);
    if (isBlankTranscript(text)) throw new Error(VOICE_NOTHING);
    return text;
  } finally {
    rmSync(wavPath, { force: true });
  }
}

async function ensurePiper(dataDir: string, onProgress: VoiceProgress): Promise<{ bin: string; model: string }> {
  const root = voiceRoot(dataDir);
  const folder = path.join(root, "piper");
  let bin = findNamed(folder, "piper.exe") ?? findNamed(folder, "piper");
  if (!bin) {
    const zip = path.join(root, "piper.zip");
    await ensureFile(PIPER_URL, zip, onProgress, "Downloading the speaking voice");
    onProgress("Preparing the speaking voice", 1);
    await unzip(zip, folder);
    bin = findNamed(folder, "piper.exe") ?? findNamed(folder, "piper");
  }
  if (!bin) throw new Error("The speaking voice did not include piper.");
  const model = path.join(root, "en_US-lessac-medium.onnx");
  await ensureFile(PIPER_VOICE_URL, model, onProgress, "Downloading the speaking voice");
  await ensureFile(PIPER_VOICE_JSON_URL, `${model}.json`, onProgress, "Downloading the speaking voice");
  return { bin, model };
}

export async function synthesizePiper(
  dataDir: string,
  text: string,
  onProgress: VoiceProgress = noop,
  run?: VoiceRunner,
  speech: { voice?: string; rate?: number } = {},
): Promise<Buffer> {
  const runner = run ?? defaultRun;
  const spoken = text.trim().slice(0, 4000);
  if (!spoken) throw new Error("There was nothing to say.");
  if (process.platform !== "win32" && runner === defaultRun) throw new Error("Piper speech runs on Windows.");
  const { bin, model } = await ensurePiper(dataDir, onProgress);
  const output = path.join(os.tmpdir(), `mybot-say-${Date.now()}.wav`);
  try {
    const result = await runner(bin, piperArgs(model, output, speech.voice ?? "", speech.rate ?? 1), path.dirname(bin), spoken);
    if (result.code !== 0) throw new Error(result.stderr.trim() || "The reply could not be spoken.");
    if (!existsSync(output)) throw new Error("The reply could not be spoken.");
    return readFileSync(output);
  } finally {
    rmSync(output, { force: true });
  }
}

export function extractEdgeAudio(buf: Buffer): { done: boolean; audio: Buffer | null } {
  const asText = buf.toString("utf8");
  if (asText.includes("Path:turn.end")) return { done: true, audio: null };
  if (buf.length >= 2) {
    const headerLen = buf.readUInt16BE(0);
    if (headerLen > 0 && 2 + headerLen <= buf.length) {
      const header = buf.subarray(2, 2 + headerLen).toString("utf8");
      if (header.includes("Path:audio")) {
        const audio = buf.subarray(2 + headerLen);
        return { done: false, audio: audio.length ? audio : null };
      }
    }
  }
  const split = buf.indexOf("\r\n\r\n");
  if (split >= 0 && asText.includes("Path:audio")) {
    const audio = buf.subarray(split + 4);
    return { done: false, audio: audio.length ? audio : null };
  }
  return { done: false, audio: null };
}

export function edgeToken(now = Date.now()): string {
  const trusted = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
  const ticks = BigInt(now) * 10000n + 116444736000000000n;
  const rounded = ticks - (ticks % 3000000000n);
  return createHash("sha256").update(`${rounded}${trusted}`).digest("hex").toUpperCase();
}

export async function synthesizeEdge(text: string, voice: string, rate: number): Promise<Buffer> {
  const spoken = text.trim().slice(0, 4000);
  if (!spoken) throw new Error("There was nothing to say.");
  const trusted = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
  const token = edgeToken();
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${trusted}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=1-130.0.2849.68`;
  const ssml = edgeSsml(spoken, voice, rate);
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
        Origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
      },
    });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("The Edge voice did not answer. A Windows voice is used instead."));
    }, 20_000);
    const finish = (error?: Error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else if (!chunks.length) reject(new Error("The Edge voice returned no audio."));
      else resolve(Buffer.concat(chunks));
    };
    ws.on("open", () => {
      const stamp = new Date().toISOString();
      ws.send(`X-Timestamp:${stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`);
      ws.send(`X-RequestId:${randomUUID()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${stamp}\r\nPath:ssml\r\n\r\n${ssml}`);
    });
    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
      const buf = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
      const parsed = extractEdgeAudio(buf);
      if (parsed.done) {
        ws.close();
        finish();
        return;
      }
      if (parsed.audio) chunks.push(parsed.audio);
    });
    ws.on("error", () => finish(new Error("The Edge voice is not available. A Windows voice is used instead.")));
  });
}

export async function windowsMicPrivacy(): Promise<MicPrivacy> {
  if (process.platform !== "win32") return "unknown";
  const result = await defaultRun("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "try { (Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone' -Name Value).Value } catch { '' }",
  ], process.cwd());
  return privacyFromRegistry(result.stdout);
}
