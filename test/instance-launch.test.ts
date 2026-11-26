import { describe, expect, it } from "vitest";
import { runningWindowActions, secondLaunch } from "../src/shared/instance";

const installed = "C:\\Users\\chris\\AppData\\Local\\Programs\\My Bot\\My Bot.exe";

describe("same-version second launch", () => {
  it("quits immediately when the running instance is the same version", () => {
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.1", execPath: installed },
    )).toBe("quit");
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.1", execPath: "C:\\Apps\\My Bot.exe" },
    )).toBe("quit");
  });

  it("quits when the same install is not a newer build", () => {
    expect(secondLaunch(
      { version: "0.8.0", execPath: installed },
      { version: "0.8.1", execPath: installed },
    )).toBe("quit");
  });

  it("retries only while a newer installer waits for the old instance to exit", () => {
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.0", execPath: installed },
    )).toBe("retry");
    expect(secondLaunch(
      { version: "0.8.1", execPath: installed },
      { version: "0.8.0", execPath: "C:\\Old\\My Bot.exe" },
    )).toBe("retry");
    expect(secondLaunch({ version: "0.8.1", execPath: installed }, null)).toBe("retry");
  });

  it("restores a hidden or minimized window, then shows and focuses it", () => {
    expect(runningWindowActions({ minimized: true, visible: false })).toEqual(["restore", "show", "focus"]);
    expect(runningWindowActions({ minimized: false, visible: false })).toEqual(["restore", "show", "focus"]);
    expect(runningWindowActions({ minimized: false, visible: true })).toEqual(["show", "focus"]);
  });
});
