import { describe, expect, it } from "vitest";
import { LOGIN_ARGS, startsHidden } from "../src/main/start-mode";

describe("opening at login stays in the tray", () => {
  it("hides when started with --hidden or by the login item", () => {
    expect(startsHidden(["MyBot.exe"], false)).toBe(false);
    expect(startsHidden(["MyBot.exe", "--hidden"], false)).toBe(true);
    expect(startsHidden(["MyBot.exe"], true)).toBe(true);
    expect(startsHidden([], false)).toBe(false);
  });

  it("registers the login item with the hidden flag", () => {
    expect(LOGIN_ARGS).toEqual(["--hidden"]);
  });
});
