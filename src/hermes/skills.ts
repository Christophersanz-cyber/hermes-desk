import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { load as parseYaml, dump as dumpYaml } from "js-yaml";
import type { BackupEntry, SkillFile, SkillSummary } from "../shared/types";
import { assertInside, atomicWrite, backupFile, readBackup } from "./atomic";
import { replaceFrontmatterName, skillDocument, validateSkillMarkdown } from "./frontmatter";
import { assertWritableProfile } from "./protected";

const ESSENTIAL = new Set(["hermes-agent"]);
const TEXT_EXT = new Set([".md", ".txt", ".py", ".js", ".mjs", ".ts", ".json", ".yaml", ".yml", ".sh", ".ps1", ".toml"]);

export function skillsRoot(profileDir: string): string {
  return path.join(profileDir, "skills");
}

function trashRoot(profileDir: string): string {
  return path.join(profileDir, ".hermes-desk-trash");
}

function walkSkillFiles(dir: string, root: string, into: SkillFile[], depth: number): void {
  if (depth > 6 || into.length > 200) return;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    let info;
    try {
      info = statSync(full);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      walkSkillFiles(full, root, into, depth + 1);
      continue;
    }
    if (path.basename(full) === "SKILL.md" && path.dirname(full) === root) continue;
    const relativePath = path.relative(root, full).split(path.sep).join("/");
    let binary = info.size > 500_000;
    if (!binary) {
      const sample = readFileSync(full).subarray(0, 800);
      binary = sample.includes(0);
    }
    into.push({ relativePath, binary });
  }
}

function readDisabled(configPath: string): { names: Set<string>; broken: boolean } {
  if (!existsSync(configPath)) return { names: new Set(), broken: false };
  try {
    const parsed = parseYaml(readFileSync(configPath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { names: new Set(), broken: true };
    const skills = (parsed as { skills?: { disabled?: unknown } }).skills;
    const disabled = skills && typeof skills === "object" ? skills.disabled : [];
    const values = Array.isArray(disabled) ? disabled : disabled ? [disabled] : [];
    return {
      names: new Set(values.map((value) => String(value).trim()).filter(Boolean)),
      broken: false,
    };
  } catch {
    return { names: new Set(), broken: true };
  }
}

export function listSkills(profileDir: string): { skills: SkillSummary[]; configError: string | null } {
  const root = skillsRoot(profileDir);
  const configPath = path.join(profileDir, "config.yaml");
  const disabled = readDisabled(configPath);
  const skills: SkillSummary[] = [];
  if (!existsSync(root)) return { skills, configError: disabled.broken ? "config.yaml could not be read, so enablement is unknown." : null };
  const folders = readdirSync(root, { withFileTypes: true });
  for (const folder of folders) {
    if (!folder.isDirectory() || folder.name.startsWith(".")) continue;
    const directory = path.join(root, folder.name);
    const skillMd = path.join(directory, "SKILL.md");
    if (!existsSync(skillMd)) continue;
    const text = readFileSync(skillMd, "utf8");
    const check = validateSkillMarkdown(text);
    const files: SkillFile[] = [];
    walkSkillFiles(directory, directory, files, 0);
    const name = check.name || folder.name;
    skills.push({
      folder: folder.name,
      directory,
      name,
      description: check.description,
      enabled: !disabled.names.has(name) && !disabled.names.has(folder.name),
      essential: ESSENTIAL.has(name) || ESSENTIAL.has(folder.name),
      files,
      frontmatterErrors: check.errors,
    });
  }
  skills.sort((a, b) => a.name.localeCompare(b.name));
  return {
    skills,
    configError: disabled.broken ? "config.yaml could not be read, so enablement may be wrong. Hermes Desk did not change it." : null,
  };
}

export function readSkillFile(profileDir: string, folder: string, relativePath: string): { text: string; binary: boolean } {
  const file = resolveSkillFile(profileDir, folder, relativePath);
  const buf = readFileSync(file);
  if (buf.subarray(0, 800).includes(0)) return { text: "", binary: true };
  return { text: buf.toString("utf8"), binary: false };
}

function resolveSkillFile(profileDir: string, folder: string, relativePath: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(folder)) throw new Error("That skill folder is not valid.");
  if (relativePath.includes("..") || relativePath.startsWith("/") || relativePath.startsWith("\\")) {
    throw new Error("That file is outside the skill.");
  }
  const directory = assertInside(skillsRoot(profileDir), path.join(skillsRoot(profileDir), folder));
  return assertInside(directory, path.join(directory, relativePath));
}

export function listBackups(profileDir: string, relativePath: string): BackupEntry[] {
  const safe = relativePath.split(path.sep).join("__").split("/").join("__");
  const dir = path.join(profileDir, ".hermes-desk-backups", safe);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".bak"))
    .map((name) => {
      const full = path.join(dir, name);
      const info = statSync(full);
      return { id: full, at: info.mtime.toISOString(), bytes: info.size };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

export function saveProfileFile(profileDir: string, slug: string, relativePath: string, content: string, kind: "skill" | "persona"): { backups: BackupEntry[] } {
  assertWritableProfile(slug);
  const normalized = relativePath.replace(/\\/g, "/");
  if (kind === "skill" || normalized.endsWith("/SKILL.md")) {
    const check = validateSkillMarkdown(content);
    if (!check.ok) {
      const error = new Error(check.errors.join(" "));
      (error as Error & { errors: string[] }).errors = check.errors;
      throw error;
    }
  }
  const dest = assertInside(profileDir, path.join(profileDir, relativePath));
  if (relativePath !== "SOUL.md" && !relativePath.replace(/\\/g, "/").startsWith("skills/")) {
    throw new Error("That file is not part of a skill or the persona.");
  }
  if (path.basename(dest).startsWith(".env")) throw new Error("Hermes Desk does not edit env files.");
  backupFile(profileDir, relativePath, dest);
  atomicWrite(dest, content.endsWith("\n") ? content : `${content}\n`);
  return { backups: listBackups(profileDir, relativePath) };
}

export function restoreProfileFile(profileDir: string, slug: string, relativePath: string, backupId: string): { backups: BackupEntry[] } {
  assertWritableProfile(slug);
  const content = readBackup(profileDir, backupId);
  if (relativePath.replace(/\\/g, "/").endsWith("SKILL.md") || path.basename(relativePath) === "SKILL.md") {
    const check = validateSkillMarkdown(content);
    if (!check.ok) throw new Error(check.errors.join(" "));
  }
  const dest = assertInside(profileDir, path.join(profileDir, relativePath));
  backupFile(profileDir, relativePath, dest);
  atomicWrite(dest, content);
  return { backups: listBackups(profileDir, relativePath) };
}

export function createSkill(profileDir: string, slug: string, folder: string, description: string): void {
  assertWritableProfile(slug);
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(folder)) {
    throw new Error("Use a short lowercase skill folder, such as filing-notes.");
  }
  const directory = assertInside(skillsRoot(profileDir), path.join(skillsRoot(profileDir), folder));
  if (existsSync(directory)) throw new Error("A skill with that folder already exists.");
  const title = folder.replace(/[-_]/g, " ");
  const document = skillDocument(folder, description.trim(), title);
  mkdirSync(directory, { recursive: true });
  atomicWrite(path.join(directory, "SKILL.md"), document);
}

export function renameSkill(profileDir: string, slug: string, folder: string, nextFolder: string): void {
  assertWritableProfile(slug);
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(nextFolder)) throw new Error("Use a short lowercase folder name.");
  const from = assertInside(skillsRoot(profileDir), path.join(skillsRoot(profileDir), folder));
  const to = assertInside(skillsRoot(profileDir), path.join(skillsRoot(profileDir), nextFolder));
  if (!existsSync(from)) throw new Error("That skill is not on this profile.");
  if (existsSync(to)) throw new Error("A skill with that folder already exists.");
  const skillMd = path.join(from, "SKILL.md");
  let previousName = folder;
  if (existsSync(skillMd)) {
    const current = readFileSync(skillMd, "utf8");
    const before = validateSkillMarkdown(current);
    if (before.name) previousName = before.name;
    const renamed = replaceFrontmatterName(current, nextFolder);
    const check = validateSkillMarkdown(renamed);
    if (check.ok) {
      backupFile(profileDir, path.join("skills", folder, "SKILL.md"), skillMd);
      atomicWrite(skillMd, renamed.endsWith("\n") ? renamed : `${renamed}\n`);
    }
  }
  const wasDisabled = readDisabled(path.join(profileDir, "config.yaml")).names;
  const disabledBefore = wasDisabled.has(previousName) || wasDisabled.has(folder);
  renameSync(from, to);
  if (disabledBefore) {
    if (wasDisabled.has(previousName)) setSkillEnabled(profileDir, slug, previousName, true);
    if (wasDisabled.has(folder) && folder !== previousName) setSkillEnabled(profileDir, slug, folder, true);
    setSkillEnabled(profileDir, slug, nextFolder, false);
  }
}

export function setSkillEnabled(profileDir: string, slug: string, skillName: string, enabled: boolean): void {
  assertWritableProfile(slug);
  if (ESSENTIAL.has(skillName)) throw new Error("Hermes keeps the hermes-agent skill enabled.");
  const configPath = path.join(profileDir, "config.yaml");
  let doc: Record<string, unknown> = {};
  if (existsSync(configPath)) {
    const parsed = parseYaml(readFileSync(configPath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("config.yaml could not be read, so the skill was left unchanged.");
    }
    doc = parsed as Record<string, unknown>;
  }
  const skills = doc.skills && typeof doc.skills === "object" && !Array.isArray(doc.skills)
    ? { ...(doc.skills as Record<string, unknown>) }
    : {};
  const current = new Set(readDisabled(configPath).names);
  if (enabled) current.delete(skillName);
  else current.add(skillName);
  skills.disabled = [...current].sort((a, b) => a.localeCompare(b));
  doc.skills = skills;
  if (existsSync(configPath)) backupFile(profileDir, "config.yaml", configPath);
  atomicWrite(configPath, dumpYaml(doc, { lineWidth: 100, noRefs: true }));
}

export function removeSkill(profileDir: string, slug: string, folder: string): string {
  assertWritableProfile(slug);
  const from = assertInside(skillsRoot(profileDir), path.join(skillsRoot(profileDir), folder));
  if (!existsSync(from)) throw new Error("That skill is not on this profile.");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(trashRoot(profileDir), "skills", `${stamp}-${folder}`);
  mkdirSync(path.dirname(dest), { recursive: true });
  renameSync(from, dest);
  return dest;
}

export function createHelperFile(profileDir: string, slug: string, folder: string, relativePath: string, content: string): void {
  assertWritableProfile(slug);
  const normalized = relativePath.replace(/\\/g, "/");
  if (!/^[A-Za-z0-9][A-Za-z0-9_./-]{0,120}$/.test(normalized) || normalized.includes("..") || path.basename(normalized).startsWith(".env")) {
    throw new Error("Use a plain file name inside this skill, such as references/notes.md.");
  }
  const ext = path.extname(normalized).toLowerCase();
  if (!TEXT_EXT.has(ext)) throw new Error("Helper files use a text extension such as .md, .py, .json, or .txt.");
  if (path.basename(normalized) === "SKILL.md" && !normalized.includes("/")) {
    throw new Error("Edit SKILL.md in the skill editor.");
  }
  const dest = resolveSkillFile(profileDir, folder, normalized);
  if (existsSync(dest)) throw new Error("That file already exists.");
  mkdirSync(path.dirname(dest), { recursive: true });
  atomicWrite(dest, content.endsWith("\n") ? content : `${content}\n`);
}

export function removeHelperFile(profileDir: string, slug: string, folder: string, relativePath: string): string {
  assertWritableProfile(slug);
  const from = resolveSkillFile(profileDir, folder, relativePath);
  if (path.basename(from) === "SKILL.md") throw new Error("Remove the whole skill to retire SKILL.md. The file is not deleted.");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(trashRoot(profileDir), "files", folder, `${stamp}-${path.basename(from)}`);
  mkdirSync(path.dirname(dest), { recursive: true });
  renameSync(from, dest);
  return dest;
}

export function personaPath(): string {
  return "SOUL.md";
}
