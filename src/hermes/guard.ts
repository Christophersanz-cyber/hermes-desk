import { isProtectedProfile } from "./protected";

const MODEL_KEYS = new Set(["model.provider", "model.default", "model"]);
const PROVIDERS = new Set(["nous", "openai-codex"]);

export class HermesGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HermesGuardError";
  }
}

export function assertHermesArgs(args: readonly string[]): void {
  if (args.length === 0) throw new HermesGuardError("Missing Hermes command.");
  for (const arg of args) {
    if (typeof arg !== "string" || arg.includes("\0") || arg.length > 8000) {
      throw new HermesGuardError("Rejected a Hermes argument.");
    }
  }
  if (args.includes("--start") || args.includes("--recover") || args.includes("--force")) {
    throw new HermesGuardError("Hermes Desk will not start, recover, or force a Hermes process.");
  }
  if (args.includes("--version") || args.includes("-V")) return;

  const positional: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "-p" || arg === "--profile") {
      const slug = args[i + 1];
      if (!slug || slug.startsWith("-") || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug)) {
        throw new HermesGuardError("Rejected a profile name.");
      }
      i += 1;
      continue;
    }
    if (arg.startsWith("-")) continue;
    positional.push(arg);
  }

  const [cmd, sub, third, fourth] = positional;
  if (!cmd) throw new HermesGuardError("That Hermes command is not used by Hermes Desk.");
  if (cmd === "update" || cmd === "uninstall" || sub === "update" || sub === "uninstall") {
    throw new HermesGuardError("Hermes Desk will not update or uninstall Hermes.");
  }
  if (cmd === "status" || cmd === "usage") return;

  if (cmd === "profile") {
    if (!sub || !["list", "show", "create", "describe"].includes(sub)) {
      throw new HermesGuardError("That profile command is not available in Hermes Desk.");
    }
    if ((sub === "create" || sub === "show" || sub === "describe") && third && isProtectedProfile(third) && sub === "create") {
      throw new HermesGuardError("The mail profile cannot be created or replaced.");
    }
    if (sub === "create" && third && isProtectedProfile(third)) {
      throw new HermesGuardError("The mail profile cannot be created or replaced.");
    }
    return;
  }

  if (cmd === "gateway") {
    if (sub !== "attach" && sub !== "status" && sub !== "list") {
      throw new HermesGuardError("Hermes Desk will not start or stop the gateway.");
    }
    if (sub === "attach" && !args.includes("--json")) {
      throw new HermesGuardError("Gateway attach stays on this computer and returns JSON.");
    }
    return;
  }

  if (cmd === "cron") {
    if (!sub || !["list", "runs", "status", "create", "pause", "resume"].includes(sub)) {
      throw new HermesGuardError("That cron command is not available in Hermes Desk.");
    }
    return;
  }

  if (cmd === "config") {
    if (sub !== "get" && sub !== "set") {
      throw new HermesGuardError("That config command is not available in Hermes Desk.");
    }
    if (!third || !MODEL_KEYS.has(third)) {
      throw new HermesGuardError("Hermes Desk only reads or sets the model.");
    }
    if (sub === "set" && third === "model.provider" && !PROVIDERS.has(String(fourth))) {
      throw new HermesGuardError("The provider must be Nous or ChatGPT (openai-codex).");
    }
    if (sub === "set" && third === "model.default") {
      if (!fourth || fourth.length > 120 || /[\r\n\0]/.test(fourth) || /api[_-]?key|sk-|xai/i.test(fourth)) {
        throw new HermesGuardError("That model name cannot be saved from Hermes Desk.");
      }
    }
    return;
  }

  throw new HermesGuardError("That Hermes command is not used by Hermes Desk.");
}

export function assertProvider(provider: string): void {
  if (!PROVIDERS.has(provider)) {
    throw new HermesGuardError("The provider must be Nous or ChatGPT (openai-codex).");
  }
}
