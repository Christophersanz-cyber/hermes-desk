import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { redact } from "./redact";

export type AuthState = "signed-in" | "not-found" | "not-reported";

const NOUS = ["nous"];
const CHATGPT = ["openai-codex", "openai", "chatgpt", "codex"];

function named(key: string, names: string[]): boolean {
  const lower = key.toLowerCase();
  return names.some((name) => lower === name || lower.includes(name));
}

function hasTokenField(item: unknown): boolean {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  return Object.entries(item).some(([key, field]) => /token|api_?key|secret/i.test(key) && typeof field === "string" && field.trim().length > 0);
}

function credential(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (!value || typeof value !== "object") return false;
  // Hermes keeps pooled logins as a list: credential_pool."openai-codex" = [{ access_token, ... }]
  // Pool entries also carry ids and labels, so only a token-like field counts.
  if (Array.isArray(value)) return value.some(hasTokenField);
  return Object.values(value).some((item) => typeof item === "string" && item.trim().length > 0);
}

function walk(node: unknown, names: string[]): boolean {
  if (!node || typeof node !== "object") return false;
  for (const [key, value] of Object.entries(node)) {
    if (named(key, names) && credential(value)) return true;
    if (value && typeof value === "object" && walk(value, names)) return true;
  }
  return false;
}

function scanFile(file: string): { nous: boolean; chatgpt: boolean } | null {
  try {
    if (!statSync(file).isFile() || statSync(file).size > 100_000) return null;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return { nous: walk(parsed, NOUS), chatgpt: walk(parsed, CHATGPT) };
  } catch {
    return null;
  }
}

export function authPresence(hermesHome: string): { nous: AuthState; chatgpt: AuthState } {
  if (!hermesHome || !existsSync(hermesHome)) return { nous: "not-reported", chatgpt: "not-reported" };
  const files = [path.join(hermesHome, "auth.json")];
  const profiles = path.join(hermesHome, "profiles");
  if (existsSync(profiles)) {
    try {
      for (const entry of readdirSync(profiles)) {
        if (!entry.startsWith(".")) files.push(path.join(profiles, entry, "auth.json"));
      }
    } catch {
      return { nous: "not-reported", chatgpt: "not-reported" };
    }
  }
  let nous = false;
  let chatgpt = false;
  let parsed = false;
  for (const file of files) {
    if (!existsSync(file)) continue;
    const hit = scanFile(file);
    if (!hit) continue;
    parsed = true;
    nous = nous || hit.nous;
    chatgpt = chatgpt || hit.chatgpt;
  }
  if (!parsed) return { nous: "not-found", chatgpt: "not-found" };
  return { nous: nous ? "signed-in" : "not-found", chatgpt: chatgpt ? "signed-in" : "not-found" };
}

export function authFromStatus(text: string): { nous: boolean; chatgpt: boolean } {
  const result = { nous: false, chatgpt: false };
  for (const line of redact(text).split(/\r?\n/)) {
    if (/(not |no |missing|unauth)/i.test(line)) continue;
    if (/nous/i.test(line) && /(authenticated|logged in|signed in|credential)/i.test(line)) result.nous = true;
    if (/(openai-codex|chatgpt)/i.test(line) && /(authenticated|logged in|signed in|credential)/i.test(line)) result.chatgpt = true;
  }
  return result;
}

export function mergeAuth(file: { nous: AuthState; chatgpt: AuthState }, status: { nous: boolean; chatgpt: boolean }): { nous: AuthState; chatgpt: AuthState } {
  return {
    nous: file.nous === "signed-in" || status.nous ? "signed-in" : file.nous,
    chatgpt: file.chatgpt === "signed-in" || status.chatgpt ? "signed-in" : file.chatgpt,
  };
}
