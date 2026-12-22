import { OLLAMA_BASE_URL } from "../shared/profile";
import { isProtectedProfile } from "./protected";

const MODEL_KEYS = new Set(["model.provider", "model.default", "model.base_url", "model"]);
const PROVIDERS = new Set(["nous", "openai-codex", "ollama"]);
const BOOLEAN_FLAGS = new Set([
  "--json",
  "--no-alias",
  "--start",
  "--recover",
  "--force",
  "--version",
  "-V",
  "-h",
  "--help",
]);

export class HermesGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HermesGuardError";
  }
}

function requireSelectedProfile(profile: string | null): void {
  if (!profile) throw new HermesGuardError("That command needs -p and a profile.");
  if (isProtectedProfile(profile)) throw new HermesGuardError("The mail profile is read-only in Elevate OS.");
}

export function assertHermesArgs(args: readonly string[]): void {
  if (args.length === 0) throw new HermesGuardError("Missing Hermes command.");
  for (const arg of args) {
    if (typeof arg !== "string" || arg.includes("\0") || arg.length > 8000) {
      throw new HermesGuardError("Rejected a Hermes argument.");
    }
  }
  if (args.includes("--start") || args.includes("--recover") || args.includes("--force")) {
    throw new HermesGuardError("Elevate OS will not start, recover, or force a Hermes process.");
  }
  if (args.length === 1 && args[0] === "--version") return;

  let profile: string | null = null;
  const positional: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg === "-p" || arg === "--profile") {
      const slug = args[i + 1];
      if (!slug || slug.startsWith("-") || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug)) {
        throw new HermesGuardError("Rejected a profile name.");
      }
      profile = slug;
      i += 1;
      continue;
    }
    if (arg.startsWith("-")) {
      const name = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
      if (!BOOLEAN_FLAGS.has(name) && !arg.includes("=")) {
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith("-")) i += 1;
      }
      continue;
    }
    positional.push(arg);
  }

  const [cmd, sub, third, fourth] = positional;
  if (!cmd) throw new HermesGuardError("That Hermes command is not used by Elevate OS.");
  if (cmd === "update" || cmd === "uninstall" || sub === "update" || sub === "uninstall") {
    throw new HermesGuardError("Elevate OS will not update or uninstall Hermes.");
  }
  if (cmd === "status" || cmd === "usage") return;

  if (cmd === "profile") {
    if (!sub || !["list", "show", "create", "describe"].includes(sub)) {
      throw new HermesGuardError("That profile command is not available in Elevate OS.");
    }
    if (sub === "create" && third && isProtectedProfile(third)) {
      throw new HermesGuardError("The mail profile cannot be created or replaced.");
    }
    if (sub === "describe") {
      requireSelectedProfile(profile);
      if (third && isProtectedProfile(third)) {
        throw new HermesGuardError("The mail profile is read-only in Elevate OS.");
      }
    }
    return;
  }

  if (cmd === "gateway") {
    if (sub !== "attach" && sub !== "status" && sub !== "list" && sub !== "start") {
      throw new HermesGuardError("Elevate OS will not start or stop the gateway.");
    }
    if (sub === "start" && args.length !== 2) {
      throw new HermesGuardError("Elevate OS will not start or stop the gateway.");
    }
    if (sub === "attach" && !args.includes("--json")) {
      throw new HermesGuardError("Gateway attach stays on this computer and returns JSON.");
    }
    return;
  }

  if (cmd === "cron") {
    if (!sub || !["list", "runs", "status", "create", "pause", "resume"].includes(sub)) {
      throw new HermesGuardError("That cron command is not available in Elevate OS.");
    }
    if (sub === "create" || sub === "pause" || sub === "resume") requireSelectedProfile(profile);
    return;
  }

  if (cmd === "config") {
    if (sub !== "get" && sub !== "set") {
      throw new HermesGuardError("That config command is not available in Elevate OS.");
    }
    if (!third || !MODEL_KEYS.has(third)) {
      throw new HermesGuardError("Elevate OS only reads or sets the model.");
    }
    if (sub === "set") {
      requireSelectedProfile(profile);
      if (third === "model.provider" && !PROVIDERS.has(String(fourth))) {
        throw new HermesGuardError("The provider must be Nous or ChatGPT (openai-codex), or Ollama on this computer.");
      }
      if (third === "model.base_url" && fourth !== OLLAMA_BASE_URL) {
        throw new HermesGuardError("That address is not the local Ollama server.");
      }
      if (third === "model.default") {
        if (!fourth || fourth.length > 120 || /[\r\n\0]/.test(fourth) || /api[_-]?key|sk-|xai/i.test(fourth)) {
          throw new HermesGuardError("That model name cannot be saved from Elevate OS.");
        }
      }
    }
    return;
  }

  throw new HermesGuardError("That Hermes command is not used by Elevate OS.");
}

export function assertProvider(provider: string): void {
  if (!PROVIDERS.has(provider)) {
    throw new HermesGuardError("The provider must be Nous or ChatGPT (openai-codex), or Ollama on this computer.");
  }
}
