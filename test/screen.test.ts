import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CommandResult, CommandRunner } from "../src/hermes/computer";
import { DESKTOP_IMAGE, inspectScreen, screenShellsStayPrivate, START_SHELL } from "../src/hermes/screen";

function profile(config: string) {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-screen-"));
  const dir = path.join(root, "research");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "config.yaml"), config);
  writeFileSync(path.join(dir, "SOUL.md"), "persona\n");
  return dir;
}

function docker(script: (args: string[]) => CommandResult): CommandRunner {
  return async (_file, args) => script(args);
}

describe("computer screen", () => {
  it("does not publish a port and uses a private socket", () => {
    expect(screenShellsStayPrivate()).toBe(true);
    expect(START_SHELL).toContain("-nolisten tcp");
    expect(START_SHELL).not.toContain("--publish");
  });

  it("says when Docker cannot inspect the image", async () => {
    const dir = profile("terminal:\n  backend: docker\n");
    const report = await inspectScreen("research", dir, docker(() => ({ code: 1, stdout: "", stderr: "missing" })));
    expect(report.available).toBe(false);
    expect(report.endpoint).toBeNull();
    expect(report.detail).toContain(DESKTOP_IMAGE);
    expect(report.detail).toContain("does not publish a VNC port");
  });

  it("says when the running image has no desktop", async () => {
    const dir = profile("terminal:\n  backend: docker\n");
    const report = await inspectScreen("research", dir, docker((args) => {
      if (args[0] === "version") return { code: 0, stdout: "27\n", stderr: "" };
      if (args[0] === "inspect") return { code: 0, stdout: "running\n", stderr: "" };
      if (args[0] === "exec") return { code: 0, stdout: "xvnc=no\npython=yes\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    }));
    expect(report.available).toBe(false);
    expect(report.detail).toContain("no desktop");
    expect(report.detail).toContain(DESKTOP_IMAGE);
  });

  it("reports a private screen when the image has Xvnc", async () => {
    const dir = profile("terminal:\n  backend: docker\n");
    const report = await inspectScreen("research", dir, docker((args) => {
      if (args[0] === "version") return { code: 0, stdout: "27\n", stderr: "" };
      if (args[0] === "inspect") return { code: 0, stdout: "running\n", stderr: "" };
      if (args[0] === "ps") return { code: 0, stdout: "1MB\n", stderr: "" };
      if (args[0] === "exec") return { code: 0, stdout: "xvnc=yes\npython=yes\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    }));
    expect(report.available).toBe(true);
    expect(report.endpoint).toBeNull();
    expect(report.detail).toContain("private socket");
    expect(report.detail).toContain("Nothing is published");
  });

  it("does not offer a remote desktop for the laptop", async () => {
    const dir = profile("model:\n  provider: nous\n");
    const report = await inspectScreen("research", dir, docker(() => ({ code: 0, stdout: "", stderr: "" })));
    expect(report.available).toBe(false);
    expect(report.detail).toContain("laptop");
  });
});
