import { existsSync, readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { load as parseYaml } from "js-yaml";
import { PERSONA_BYTE_LIMIT } from "../shared/deadline";
import { redactSecretsInLine } from "./redact";

export function readModelConfig(profileDir: string): { provider: string | null; model: string | null } {
  const file = path.join(profileDir, "config.yaml");
  if (!existsSync(file)) return { provider: null, model: null };
  try {
    const parsed = parseYaml(readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object") return { provider: null, model: null };
    const model = (parsed as { model?: unknown }).model;
    if (typeof model === "string") return { provider: null, model: redactSecretsInLine(model) };
    if (!model || typeof model !== "object") return { provider: null, model: null };
    const record = model as Record<string, unknown>;
    const provider = typeof record.provider === "string" ? record.provider : null;
    const name = typeof record.default === "string"
      ? record.default
      : typeof record.name === "string"
        ? record.name
        : typeof record.model === "string"
          ? record.model
          : null;
    return {
      provider: provider ? redactSecretsInLine(provider) : null,
      model: name ? redactSecretsInLine(name) : null,
    };
  } catch {
    return { provider: null, model: null };
  }
}

export function readProfileMeta(profileDir: string): { description: string; title: string } {
  const file = path.join(profileDir, "profile.yaml");
  if (!existsSync(file)) return { description: "", title: "" };
  try {
    const parsed = parseYaml(readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object") return { description: "", title: "" };
    const record = parsed as Record<string, unknown>;
    return {
      description: typeof record.description === "string" ? record.description.slice(0, 400) : "",
      title: typeof record.title === "string" ? record.title.slice(0, 80) : "",
    };
  } catch {
    return { description: "", title: "" };
  }
}

export async function readPersona(profileDir: string): Promise<string> {
  const file = path.join(profileDir, "SOUL.md");
  try {
    const info = await stat(file);
    if (info.size > PERSONA_BYTE_LIMIT) throw new Error("SOUL.md is too large to open in the editor.");
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}
