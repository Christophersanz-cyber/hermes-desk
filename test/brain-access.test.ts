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
import { claudePrintArgs, codexExecArgs, grokPrintArgs } from "../src/hermes/subscription-cli";
import { defaultSettings, patchSettings } from "../src/hermes/settings";

const DIRS = ["C:\\Users\\chris"];

describe("brain access", () => {
  it("defaults to standard and maps each brain's flags", () => {
    expect(DEFAULT_BRAIN_ACCESS).toBe("standard");
    expect(cleanBrainAccess("nope")).toBe("standard");
    expect(brainAccessAllowed("full")).toBe(true);
    expect(patchSettings(defaultSettings(), { brainAccess: "readonly" }).brainAccess).toBe("readonly");
    const claude = claudeAccessArgs("standard", DIRS);
    expect(claude.join(" ")).toContain("--permission-mode acceptEdits");
    expect(claude.join(" ")).toContain("Bash(npx:*)");
    expect(claude.join(" ")).toContain("--add-dir C:\\Users\\chris");
    expect(claude.join(" ")).toContain("Bash(rm:*)");
    expect(claudeAccessArgs("readonly", DIRS).join(" ")).toContain("--permission-mode plan");
    expect(claudeAccessArgs("readonly", DIRS).join(" ")).not.toContain("Bash(npx:*)");
    expect(claudeAccessArgs("full", DIRS).join(" ")).toContain("bypassPermissions");
    expect(codexAccessArgs("readonly").join(" ")).toBe("--sandbox read-only -c approval_policy=never");
    expect(codexAccessArgs("standard", DIRS).join(" ")).toContain("workspace-write");
    expect(codexAccessArgs("standard", DIRS).join(" ")).toContain("writable_roots");
    expect(codexAccessArgs("full").join(" ")).toContain("danger-full-access");
    expect(grokAccessArgs("readonly")).toEqual([]);
    expect(grokAccessArgs("standard")).toEqual(["--always-approve"]);
    expect(grokAccessArgs("full")).toEqual(["--always-approve"]);
    expect(hermesAccessHint("readonly")).toMatch(/Read-only/);
    expect(hermesAccessHint("standard")).toMatch(/npx/);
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
