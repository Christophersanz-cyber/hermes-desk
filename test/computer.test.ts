import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runArgs } from "../src/hermes/computer";
import { createDesk } from "../src/hermes/service";
import type { CommandResult, CommandRunner } from "../src/hermes/computer";
import type { Runner } from "../src/hermes/runner";

const runner: Runner = { async run() { return { code: 0, stdout: "", stderr: "" }; } };

function home() {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-computer-"));
  const hermes = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(hermes, "profiles"), { recursive: true });
  mkdirSync(data, { recursive: true });
  return { hermes, data };
}

function profile(hermes: string, slug: string, config = "model:\n  provider: nous\n") {
  const dir = path.join(hermes, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "config.yaml"), config);
  writeFileSync(path.join(dir, "SOUL.md"), "persona\n");
  return dir;
}

function fakeDocker(script: (args: string[]) => CommandResult): { run: CommandRunner; calls: string[][] } {
  const calls: string[][] = [];
  const run: CommandRunner = async (_file, args) => {
    calls.push(args);
    return script(args);
  };
  return { run, calls };
}

describe("computer", () => {
  it("keeps this laptop until someone saves a container, and backs up config first", () => {
    const { hermes, data } = home();
    const dir = profile(hermes, "front-desk");
    const before = readFileSync(path.join(dir, "config.yaml"), "utf8");
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner });
    expect(desk.computer("front-desk").mode).toBe("laptop");
    expect(readFileSync(path.join(dir, "config.yaml"), "utf8")).toBe(before);
    const saved = desk.saveComputer("front-desk", {
      mode: "container",
      image: "nousresearch/hermes-sandbox:desktop",
      cpus: 2,
      memoryMb: 2048,
      sharedFolder: "",
    });
    expect(saved.mode).toBe("container");
    expect(saved.volume).toBe("mybot-front-desk");
    const text = readFileSync(path.join(dir, "config.yaml"), "utf8");
    expect(text).toContain("backend: docker");
    expect(text).toContain("nousresearch/hermes-sandbox:desktop");
    expect(text).toContain("container_cpu: 2");
    expect(text).toContain("container_memory: 2048");
    expect(text).toContain("mybot-front-desk:/workspace");
    expect(text).toContain("provider: nous");
    expect(text).not.toContain("/shared");
    const backups = path.join(dir, ".hermes-desk-backups");
    expect(existsSync(backups)).toBe(true);
    expect(readdirSync(backups).length).toBeGreaterThan(0);
  });

  it("refuses to switch the mail profile", () => {
    const { hermes, data } = home();
    const dir = profile(hermes, "mail", "model:\n  provider: nous\n");
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner });
    const before = readFileSync(path.join(dir, "config.yaml"), "utf8");
    expect(desk.computer("mail").protected).toBe(true);
    expect(() => desk.saveComputer("mail", { mode: "container", image: "nousresearch/hermes-sandbox:desktop", cpus: 2, memoryMb: 2048, sharedFolder: "" })).toThrow(/read-only/);
    expect(readFileSync(path.join(dir, "config.yaml"), "utf8")).toBe(before);
  });

  it("starts a container with a named volume and no published ports", async () => {
    const { hermes, data } = home();
    const folder = mkdtempSync(path.join(tmpdir(), "shared-"));
    profile(hermes, "research");
    const docker = fakeDocker((args) => {
      if (args[0] === "version") return { code: 0, stdout: "27.0.0\n", stderr: "" };
      if (args[0] === "inspect") return { code: 1, stdout: "", stderr: "missing" };
      if (args[0] === "ps") return { code: 0, stdout: "2.1MB (virtual 80MB)\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner, commands: docker.run });
    desk.saveComputer("research", {
      mode: "container",
      image: "nousresearch/hermes-sandbox:desktop",
      cpus: 2,
      memoryMb: 2048,
      sharedFolder: folder,
    });
    const status = await desk.startComputer("research");
    const flat = docker.calls.flat().join(" ");
    expect(flat).toContain("volume create mybot-research");
    expect(flat).toContain("mybot-research:/workspace".replace(":/workspace", "") );
    const run = docker.calls.find((args) => args[0] === "run");
    expect(run).toBeTruthy();
    expect(run?.join(" ")).toContain("type=volume,source=mybot-research,target=/workspace");
    expect(run?.join(" ")).toContain("target=/shared");
    expect(run).not.toContain("-p");
    expect(run).not.toContain("--publish");
    expect(run?.join(" ")).not.toContain(process.env.HOME || "/home");
    expect(status.installed).toBe(true);
    expect(runArgs("research", { mode: "container", image: "nousresearch/hermes-sandbox:desktop", cpus: 2, memoryMb: 2048, sharedFolder: "" }, "").join(" ")).not.toContain("-p");
  });

  it("requires the bot name before removing the volume", async () => {
    const { hermes, data } = home();
    profile(hermes, "research", "terminal:\n  backend: docker\n");
    const docker = fakeDocker((args) => {
      if (args[0] === "version") return { code: 0, stdout: "27\n", stderr: "" };
      if (args[0] === "inspect") return { code: 0, stdout: "running\n", stderr: "" };
      if (args[0] === "ps") return { code: 0, stdout: "1MB\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner, commands: docker.run });
    await expect(desk.resetComputer("research", "nope")).rejects.toThrow(/Type the bot name/);
    expect(docker.calls.some((args) => args[0] === "rm")).toBe(false);
    await desk.resetComputer("research", "research");
    expect(docker.calls.some((args) => args[0] === "volume" && args[1] === "rm")).toBe(true);
  });

  it("says Docker is missing without inventing a container", async () => {
    const { hermes, data } = home();
    profile(hermes, "research");
    const docker = fakeDocker(() => ({ code: 1, stdout: "", stderr: "not found" }));
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner, commands: docker.run });
    const status = await desk.computerStatus("research");
    expect(status.installed).toBe(false);
    expect(status.detail).toMatch(/not installed/);
    expect(status.disk).toBeNull();
    expect(status.installUrl).toContain("docker.com");
  });
});
