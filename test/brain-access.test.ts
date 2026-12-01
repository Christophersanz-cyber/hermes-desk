import { describe, expect, it } from "vitest";
import {
  accessDecision,
  brainAccessAllowed,
  claudeAccessArgs,
  cleanBrainAccess,
  codexAccessArgs,
  commandAllowedAtStandard,
  commandBlocked,
  DEFAULT_BRAIN_ACCESS,
  grokAccessArgs,
  hermesAccessHint,
} from "../src/shared/brain-access";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { claudePrintArgs, codexExecArgs, grokPrintArgs } from "../src/hermes/subscription-cli";
import { defaultSettings, loadSettings, migrateBrainAccess, patchSettings, saveSettings, SETTINGS_SCHEMA } from "../src/hermes/settings";

const DIRS = ["C:\\Users\\chris"];

describe("brain access", () => {
  it("defaults to full access and maps each brain's flags", () => {
    expect(DEFAULT_BRAIN_ACCESS).toBe("full");
    expect(cleanBrainAccess("nope")).toBe("full");
    expect(brainAccessAllowed("full")).toBe(true);
    expect(defaultSettings().brainAccess).toBe("full");
    expect(patchSettings(defaultSettings(), { brainAccess: "readonly" }).brainAccess).toBe("readonly");
    expect(patchSettings(defaultSettings(), { brainAccess: "standard" }).brainAccess).toBe("standard");
    const claude = claudeAccessArgs("standard", DIRS);
    expect(claude.join(" ")).toContain("--permission-mode acceptEdits");
    expect(claude.join(" ")).toContain("Bash(npx:*)");
    expect(claude.join(" ")).toContain("--add-dir C:\\Users\\chris");
    expect(claude.join(" ")).toContain("Bash(rm:*)");
    expect(claudeAccessArgs("readonly", DIRS).join(" ")).toContain("--permission-mode plan");
    expect(claudeAccessArgs("readonly", DIRS).join(" ")).not.toContain("Bash(npx:*)");
    const full = claudeAccessArgs("full", DIRS).join(" ");
    expect(full).toContain("--permission-mode bypassPermissions");
    expect(full).toContain("--dangerously-skip-permissions");
    expect(full).toContain("--add-dir C:\\Users\\chris");
    expect(full).toContain("Bash(rm:*)");
    expect(codexAccessArgs("readonly").join(" ")).toBe("--sandbox read-only -c approval_policy=never");
    expect(codexAccessArgs("standard", DIRS).join(" ")).toContain("workspace-write");
    expect(codexAccessArgs("standard", DIRS).join(" ")).toContain("writable_roots");
    const codexFull = codexAccessArgs("full", DIRS).join(" ");
    expect(codexFull).toContain("--dangerously-bypass-approvals-and-sandbox");
    expect(codexFull).toContain("approval_policy=never");
    expect(codexFull).toContain("--add-dir C:\\Users\\chris");
    expect(codexFull).not.toContain("workspace-write");
    expect(grokAccessArgs("readonly")).toEqual([]);
    expect(grokAccessArgs("standard")).toEqual(["--always-approve"]);
    expect(grokAccessArgs("full")).toEqual(["--always-approve"]);
    expect(hermesAccessHint("readonly")).toMatch(/Read-only/);
    expect(hermesAccessHint("standard")).toMatch(/npx/);
    expect(hermesAccessHint("full")).toMatch(/no prompts/);
    expect(hermesAccessHint("full")).toMatch(/rm -rf/);
  });

  it("migrates a saved standard default to full and then keeps an explicit choice", () => {
    expect(migrateBrainAccess(1, "standard")).toBe("full");
    expect(migrateBrainAccess(1, undefined)).toBe("full");
    expect(migrateBrainAccess(1, "readonly")).toBe("readonly");
    expect(migrateBrainAccess(1, "full")).toBe("full");
    expect(migrateBrainAccess(SETTINGS_SCHEMA, "standard")).toBe("standard");
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-access-"));
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 1, brainAccess: "standard", theme: "dark" }));
    const loaded = loadSettings(dir);
    expect(loaded.brainAccess).toBe("full");
    expect(loaded.schema).toBe(SETTINGS_SCHEMA);
    const saved = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")) as { schema: number; brainAccess: string };
    expect(saved.brainAccess).toBe("full");
    expect(saved.schema).toBe(SETTINGS_SCHEMA);
    saveSettings(dir, patchSettings(loaded, { brainAccess: "standard" }));
    expect(loadSettings(dir).brainAccess).toBe("standard");
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 1, brainAccess: "readonly" }));
    expect(loadSettings(dir).brainAccess).toBe("readonly");
  });

  it("blocks rm -rf style commands and the keys file at every level", () => {
    expect(commandBlocked("rm -rf /")).toBe(true);
    expect(commandBlocked("del /s C:\\Windows")).toBe(true);
    expect(commandBlocked("rd /s secret")).toBe(true);
    expect(commandBlocked("format C:")).toBe(true);
    expect(commandBlocked("diskpart")).toBe(true);
    expect(commandBlocked("reg delete HKLM\\x")).toBe(true);
    expect(commandBlocked("git push --force origin main")).toBe(true);
    expect(commandBlocked("git push -f")).toBe(true);
    expect(commandBlocked("shutdown /s")).toBe(true);
    expect(commandBlocked("type api keys for my bot.docx")).toBe(true);
    expect(commandBlocked("npx --version")).toBe(false);
    expect(commandAllowedAtStandard("npx --version")).toBe(true);
    expect(commandAllowedAtStandard("git status")).toBe(true);
    expect(commandAllowedAtStandard("git push --force")).toBe(false);
    expect(accessDecision("standard", "npx --version", "default")).toBe("once");
    expect(accessDecision("standard", "rm -rf tmp", "allow")).toBe("deny");
    expect(accessDecision("readonly", "npx --version", "default")).toBe("deny");
    expect(accessDecision("full", "dir", "default")).toBe("once");
    expect(accessDecision("full", "list files", "default")).toBe("once");
    expect(accessDecision("full", "send the report", "default")).toBe("ask");
    expect(accessDecision("full", "deploy the site", "default")).toBe("ask");
    expect(accessDecision("full", "delete the old project", "default")).toBe("ask");
    expect(accessDecision("full", "send the report", "allow")).toBe("once");
    expect(accessDecision("full", "format C:", "default")).toBe("deny");
  });

  it("appends access flags onto each subscription CLI", () => {
    const claude = claudePrintArgs("claude-opus-4-6", "session-1234", "standard", DIRS).join(" ");
    expect(claude).toContain("-p --output-format stream-json --verbose --model claude-opus-4-6 --resume session-1234");
    expect(claude).toContain("--permission-mode acceptEdits");
    expect(claude).toContain("--add-dir C:\\Users\\chris");
    expect(codexExecArgs("gpt-4.1", null, "readonly", []).join(" ")).toContain("--sandbox read-only");
    expect(grokPrintArgs("grok", null, "Explain this repo", "standard").join(" ")).toBe(
      "--no-auto-update --no-alt-screen --always-approve --output-format json -p Explain this repo",
    );
    expect(grokPrintArgs("grok", null, "hello", "readonly").join(" ")).not.toContain("--always-approve");
    expect(claudePrintArgs("claude-opus-4-6", null, "standard", ["C:\\Users\\chris"]).join(" ")).not.toContain("ANTHROPIC");
  });
});
