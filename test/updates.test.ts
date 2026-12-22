import { describe, expect, it } from "vitest";
import { exchangeCredential, powershellArgs } from "../src/main/credentials";
import { createUpdateController, type UpdateFeed } from "../src/main/update-controller";
import { handoverDecision, incomingVersion, retryLock } from "../src/shared/instance";
import { CHECK_INTERVAL_MS, CREDENTIAL_TARGET, FOCUS_CHECK_THROTTLE_MS, NETWORK_DETAIL, NO_RELEASE_DETAIL, PRIVATE_REPO_DETAIL, UNPACKAGED_DETAIL, blankUpdate, canInstall, explainFeedError, notesLine, reduceUpdate, shouldCheckUpdatesOnFocus } from "../src/shared/updates";
import { readUpdateToken } from "../src/main/credentials";

const SECRET = "ghp_secret_value";

function feed(): UpdateFeed & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    configure(token) { calls.push(`configure:${token}`); },
    async check() { calls.push("check"); },
    install() { calls.push("install"); },
  };
}

describe("GitHub updates", () => {
  it("yields only when the incoming instance is newer", async () => {
    expect(handoverDecision("0.6.1", "0.6.2")).toBe("yield");
    expect(handoverDecision("0.6.1", "0.6.1")).toBe("focus");
    expect(handoverDecision("0.6.1", "0.6.0")).toBe("focus");
    expect(handoverDecision("0.2.1", null)).toBe("focus");
    expect(incomingVersion(undefined)).toBeNull();
    expect(incomingVersion({ version: "" })).toBeNull();
    expect(incomingVersion({ version: "0.6.1" })).toBe("0.6.1");
    let tries = 0;
    await expect(retryLock(() => ++tries === 3, async () => undefined, 1000, 100)).resolves.toBe(true);
    await expect(retryLock(() => false, async () => undefined, 250, 100)).resolves.toBe(false);
  });

  it("keeps the token off the command line, out of logs, and out of an empty save", async () => {
    const args = powershellArgs("write", CREDENTIAL_TARGET);
    const script = Buffer.from(args[args.indexOf("-EncodedCommand") + 1] ?? "", "base64").toString("utf16le");
    expect(args.join("\n").includes(SECRET)).toBe(false);
    expect(script).toContain("$action = 'write'");
    expect(script).toContain("$target = 'My Bot GitHub updates'");
    expect(script.includes(SECRET)).toBe(false);
    const launched: { stdin: string; args: string[] }[] = [];
    await expect(exchangeCredential("write", CREDENTIAL_TARGET, SECRET, async (_command, argv, stdin) => {
      launched.push({ stdin, args: argv });
      return { code: 1, stdout: "", stderr: `failed ${SECRET}` };
    })).rejects.toThrow("Elevate OS could not store the GitHub token.");
    expect(launched[0]?.stdin).toBe(SECRET);
    expect(launched[0]?.args.join("\n").includes(SECRET)).toBe(false);

    const logs: string[] = [];
    const remote = feed();
    let stored: string | null = null;
    const controller = createUpdateController({
      version: "0.6.1",
      packaged: true,
      portable: false,
      readToken: async () => stored,
      writeToken: async (secret) => { stored = secret; },
      feed: remote,
      log: (line) => logs.push(line),
    });
    expect(controller.view().phase).toBe("idle");
    await controller.check();
    expect(remote.calls).toEqual(["configure:null", "check"]);
    await controller.saveToken("   ");
    expect(stored).toBeNull();
    await controller.saveToken(SECRET);
    expect(stored).toBe(SECRET);
    expect(JSON.stringify(controller.view()).includes(SECRET)).toBe(false);
    await controller.check();
    expect(remote.calls).toEqual(["configure:null", "check", `configure:${SECRET}`, "check"]);
    controller.apply({ type: "failed", detail: `GitHub said ${SECRET}` });
    expect(controller.view().detail.includes(SECRET)).toBe(false);
    expect(controller.view().detail).toContain("a saved token");
    expect(logs.some((line) => line.includes(SECRET))).toBe(false);
    expect(await readUpdateToken("ghp_from_env")).toBe("ghp_from_env");
    expect(await readUpdateToken("  ")).toBeNull();
  });

  it("does not call the feed from an unpackaged build or install a portable download", async () => {
    const remote = feed();
    const dev = createUpdateController({
      version: "0.6.1",
      packaged: false,
      portable: false,
      readToken: async () => "token",
      writeToken: async () => undefined,
      feed: remote,
    });
    await dev.check();
    expect(remote.calls).toEqual([]);
    expect(dev.view().phase).toBe("blocked");
    expect(dev.view().detail).toBe(UNPACKAGED_DETAIL);

    const portable = createUpdateController({
      version: "0.6.1",
      packaged: true,
      portable: true,
      readToken: async () => "token",
      writeToken: async () => undefined,
      feed: remote,
    });
    portable.apply({ type: "ready", latest: "0.6.2", notes: notesLine("Fixes pictures.\nMore") });
    expect(portable.view().notes).toBe("Fixes pictures.");
    expect(canInstall(portable.view())).toBe(false);
    expect(portable.install()).toBe(false);
    expect(remote.calls).not.toContain("install");
    const installed = createUpdateController({
      version: "0.6.1",
      packaged: true,
      portable: false,
      readToken: async () => "token",
      writeToken: async () => undefined,
      feed: remote,
    });
    installed.apply({ type: "ready", latest: "0.6.2", notes: null });
    expect(installed.install()).toBe(true);
    expect(remote.calls).toContain("install");
    const available = reduceUpdate(blankUpdate("0.6.1", true), { type: "available", latest: "0.6.2", notes: null }, null);
    expect(available.phase).toBe("available");
    expect(available.detail).toContain("0.6.2");
    expect(reduceUpdate(blankUpdate("0.6.1", true), { type: "progress", percent: 40 }, null).detail).toBe("Downloading 40%.");
    expect(CHECK_INTERVAL_MS).toBe(10 * 60 * 1000);
    expect(FOCUS_CHECK_THROTTLE_MS).toBe(2 * 60 * 1000);
    expect(shouldCheckUpdatesOnFocus("idle", 0, FOCUS_CHECK_THROTTLE_MS)).toBe(true);
    expect(shouldCheckUpdatesOnFocus("idle", 0, FOCUS_CHECK_THROTTLE_MS - 1)).toBe(false);
    expect(shouldCheckUpdatesOnFocus("available", 0, FOCUS_CHECK_THROTTLE_MS)).toBe(true);
    expect(shouldCheckUpdatesOnFocus("checking", 0, FOCUS_CHECK_THROTTLE_MS)).toBe(false);
    expect(shouldCheckUpdatesOnFocus("downloading", 0, FOCUS_CHECK_THROTTLE_MS)).toBe(false);
    expect(shouldCheckUpdatesOnFocus("ready", 0, FOCUS_CHECK_THROTTLE_MS)).toBe(false);
    expect(explainFeedError("ENOTFOUND github.com")).toBe(NETWORK_DETAIL);
    expect(explainFeedError("HttpError: 404 latest.yml")).toBe(NO_RELEASE_DETAIL);
    expect(explainFeedError("401 Unauthorized")).toBe(PRIVATE_REPO_DETAIL);
    expect(reduceUpdate(blankUpdate("0.9.6", true), { type: "failed", detail: "Cannot find latest.yml" }, null).detail).toBe(NO_RELEASE_DETAIL);
  });
});
