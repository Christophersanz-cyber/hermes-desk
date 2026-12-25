import { existsSync } from "node:fs";
import { listSharedMemory, sharedMemoryBlock } from "../hermes/shared-memory";
import { listProfileLocations } from "../hermes/paths";
import { listSkills, readSkillFile } from "../hermes/skills";
import { snapshotToPromptBlock, type ElevationWorkspaceSnapshot } from "./halo-workspace-context";
import type { ElevationHaloSkill } from "./halo";

export type HaloConversationTurn = {
  role: "user" | "assistant";
  text: string;
};

export type HaloHermesSkillExcerpt = {
  name: string;
  description: string;
  excerpt: string;
  profile: string;
};

export function formatHaloSkillsBlock(skills: ElevationHaloSkill[]): string {
  const enabled = skills.filter((row) => row.enabled);
  if (!enabled.length) return "Halo skills: none enabled.";
  return [
    "Halo skills (enabled):",
    ...enabled.map((row) => `- ${row.id}: ${row.name}. ${row.description}`),
  ].join("\n");
}

export function formatHermesSkillsBlock(skills: HaloHermesSkillExcerpt[]): string {
  if (!skills.length) return "Elevate OS / Hermes skills: none enabled or none found on this laptop.";
  return [
    "Elevate OS / Hermes skills (enabled):",
    ...skills.slice(0, 24).map((row) => {
      const excerpt = row.excerpt.trim().slice(0, 400);
      return `- ${row.profile}/${row.name}: ${row.description || "No description."}${excerpt ? `\n  ${excerpt}` : ""}`;
    }),
  ].join("\n");
}

export function loadEnabledHermesSkills(hermesHome: string): HaloHermesSkillExcerpt[] {
  if (!hermesHome || !existsSync(hermesHome)) return [];
  const out: HaloHermesSkillExcerpt[] = [];
  for (const profile of listProfileLocations(hermesHome)) {
    const listed = listSkills(profile.directory);
    for (const skill of listed.skills) {
      if (!skill.enabled) continue;
      let excerpt = "";
      try {
        const file = readSkillFile(profile.directory, skill.folder, "SKILL.md");
        if (!file.binary) excerpt = file.text.replace(/^---[\s\S]*?---/, "").trim();
      } catch {
        excerpt = "";
      }
      out.push({
        name: skill.name,
        description: skill.description,
        excerpt,
        profile: profile.slug,
      });
    }
  }
  return out;
}

export function formatHaloMemoryBlock(input: {
  dataDir: string;
  query?: string;
  dealMemory?: string[];
}): string {
  const shared = sharedMemoryBlock(listSharedMemory(input.dataDir), { query: input.query ?? "", all: false });
  const deal = (input.dealMemory ?? []).map((row) => row.trim()).filter(Boolean);
  const lines = [
    shared || "Shared memory: none saved.",
    deal.length ? `Deal / advisor memory:\n${deal.map((row) => `- ${row}`).join("\n")}` : "Deal / advisor memory: none saved.",
  ];
  return lines.join("\n\n");
}

export function formatHaloHistoryBlock(history: HaloConversationTurn[] | undefined): string {
  const turns = (history ?? []).filter((row) => row.text.trim()).slice(-12);
  if (!turns.length) return "";
  return [
    "Recent Ask Halo conversation:",
    ...turns.map((row) => `${row.role === "user" ? "Advisor" : "Halo"}: ${row.text.trim().slice(0, 1200)}`),
  ].join("\n");
}

export function buildUnifiedHaloContext(input: {
  skills: ElevationHaloSkill[];
  hermesSkills: HaloHermesSkillExcerpt[];
  knowledge: string;
  memory: string;
  history?: HaloConversationTurn[];
  snapshot?: ElevationWorkspaceSnapshot | null;
  extra?: string;
}): string {
  const blocks = [
    formatHaloSkillsBlock(input.skills),
    formatHermesSkillsBlock(input.hermesSkills),
    input.knowledge.trim() || "Elevate Web OS knowledge: unavailable. SOP, industry, Knowledge, and Forms & Templates excerpts were not loaded.",
    input.memory.trim(),
    formatHaloHistoryBlock(input.history),
    input.snapshot ? snapshotToPromptBlock(input.snapshot) : "",
    input.extra?.trim() ?? "",
  ].filter(Boolean);
  return blocks.join("\n\n");
}

