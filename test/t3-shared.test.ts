import { describe, expect, it } from "vitest";
import { connectionFor, emptyLive, type HostProbe } from "../src/shared/registry";
import { routeRequest } from "../src/shared/planner";
import { describeDesktopLaunch } from "../src/shared/desktop-app";
import { assembleRegistry } from "../src/shared/registry";
import {
  cleanT3Settings,
  DEFAULT_T3,
  matchT3Project,
  pickT3Model,
  quoteT3Arg,
  t3ProcessLaunch,
  t3Title,
  wantsT3,
  type T3Capabilities,
  type T3Project,
} from "../src/shared/t3";

const caps: T3Capabilities = {
  runtimeMode: "approval-required",
  providers: [
    {
      providerInstanceId: "claudeAgent",
      models: [
        { id: "claude-sonnet-5-5", label: "Sonnet" },
        { id: "claude-opus-4-6", label: "Opus 4.6" },
        { id: "claude-opus-4-7", label: "Opus 4.7" },
      ],
    },
    {
      providerInstanceId: "codex",
      models: [
        { id: "gpt-6.2-sol", label: "Sol" },
        { id: "gpt-6-luna", label: "Luna" },
      ],
    },
  ],
};

const projects: T3Project[] = [
  { id: "proj-hermes", title: "hermes-desk", workspaceRoot: "C:\\Project\\hermes-desk", repositoryIdentity: { name: "hermes-desk", displayName: "Hermes Desk" } },
  { id: "proj-scratch", title: "T3 scratch test", workspaceRoot: "C:\\AI\\t3-test", repositoryIdentity: { name: "t3-test", displayName: "Scratch" } },
];

describe("T3 intent and settings", () => {
  it("hands a clear coding job to T3 and leaves chit-chat alone", () => {
    expect(wantsT3("fix the bug in the parser")).toBe(true);
    expect(wantsT3("implement the login function")).toBe(true);
    expect(wantsT3("refactor the app")).toBe(true);
    expect(wantsT3("edit the repo")).toBe(true);
    expect(wantsT3("change the code")).toBe(true);
    expect(wantsT3("add a one-line comment to README")).toBe(true);
    expect(wantsT3("in T3, rename the branch")).toBe(true);
    expect(wantsT3("use T3 Code on the tests")).toBe(true);
    expect(wantsT3("with T3, debug this file")).toBe(true);
    expect(wantsT3("hello")).toBe(false);
    expect(wantsT3("thanks, that was helpful")).toBe(false);
    expect(wantsT3("how does this function work")).toBe(false);
    expect(wantsT3("what does this function do")).toBe(false);
    expect(wantsT3("why is the build slow?")).toBe(false);
    expect(wantsT3("write a poem about the rain")).toBe(false);
    expect(wantsT3("Can you explain the tests?")).toBe(false);
  });

  it("picks the highest Opus, then a settings override, then Codex", () => {
    expect(pickT3Model(caps, DEFAULT_T3)).toEqual({ instanceId: "claudeAgent", model: "claude-opus-4-7" });
    expect(pickT3Model(caps, { ...DEFAULT_T3, provider: "codex", model: "gpt-6-luna" })).toEqual({ instanceId: "codex", model: "gpt-6-luna" });
    expect(pickT3Model({ providers: [{ providerInstanceId: "codex", models: [{ id: "gpt-6.2-sol" }] }] }, DEFAULT_T3)).toEqual({
      instanceId: "codex",
      model: "gpt-6.2-sol",
    });
    expect(pickT3Model({ providers: [] }, DEFAULT_T3)).toBeNull();
  });

  it("fills missing settings and matches a project by name", () => {
    expect(cleanT3Settings(undefined)).toEqual(DEFAULT_T3);
    expect(cleanT3Settings({ autoHandoff: false, runMode: "nope", maxMinutes: 0, defaultProject: " hermes-desk " })).toMatchObject({
      autoHandoff: false,
      runMode: "full-access",
      maxMinutes: 45,
      defaultProject: "hermes-desk",
    });
    expect(matchT3Project(projects, "In the hermes-desk repo, add a comment", "")?.id).toBe("proj-hermes");
    expect(matchT3Project(projects, "tidy the notes", "t3-test")?.id).toBe("proj-scratch");
    expect(matchT3Project(projects, "tidy the notes", "")).toBeNull();
    expect(t3Title("add a comment to README\nand nothing else")).toBe("add a comment to README");
    expect(t3Title("x".repeat(90)).endsWith("…")).toBe(true);
    expect(t3Title("x".repeat(90)).length).toBeLessThanOrEqual(80);
  });

  it("quotes a Windows command without putting the message on it", () => {
    const cli = "C:\\Program Files\\T3\\t3.cmd";
    expect(quoteT3Arg(cli).startsWith("\"")).toBe(true);
    const message = "hello & calc.exe > out.txt";
    const launch = t3ProcessLaunch(cli, ["thread", "start", "proj-hermes", "-", "--title", "Elevate OS", "--json"], "win32");
    expect(launch.file).toBe("cmd.exe");
    expect(launch.args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(launch.args.join(" ")).not.toContain(message);
    expect(launch.args.join(" ")).toContain("t3.cmd");
    expect(describeDesktopLaunch("t3", "")).toMatchObject({
      opened: false,
      detail: "T3 Code is not installed on this computer.",
    });
  });

  it("keeps every other connection when T3 is added", () => {
    const probe: HostProbe = {
      claudeCli: true,
      codexCli: false,
      grokCli: false,
      cursorAgentCli: false,
      dockerCli: false,
      tailscaleCli: false,
      ollama: false,
      hermes: true,
      anthropicKey: true,
      cursorKey: false,
    };
    const off = emptyLive();
    const on = { ...off, t3: true };
    for (const tool of assembleRegistry({})) {
      if (tool.id === "t3") continue;
      expect(connectionFor(tool, probe, on)).toBe(connectionFor(tool, probe, off));
    }
    const catalog = assembleRegistry({});
    expect(routeRequest("edit the repo", catalog.map((tool) => tool.id === "t3" ? { ...tool, enabled: true } : tool)).steps.map((step) => step.toolId)).toEqual(["t3"]);
    expect(routeRequest("ask Claude to edit the repo", catalog).steps.map((step) => step.toolId)).toEqual(["claude"]);
    expect(routeRequest("edit the repo", catalog.map((tool) => tool.id === "t3" ? { ...tool, enabled: false } : tool)).steps.map((step) => step.toolId)).toEqual(["claude"]);
  });
});
