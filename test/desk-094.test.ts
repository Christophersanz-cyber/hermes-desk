import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { probeSlack, probeTeams } from "../src/hermes/channels";
import { vaultProtectionLabel, vaultRequest } from "../src/hermes/password-vault";
import { memoryCipher } from "../src/hermes/secret-box";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";

function home() {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-094-"));
  const hermes = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(hermes, "profiles", "front-desk"), { recursive: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(hermes, "profiles", "front-desk", "SOUL.md"), "Speak plainly.\n");
  writeFileSync(path.join(hermes, "profiles", "front-desk", "config.yaml"), "model:\n  provider: nous\n");
  return { hermes, data };
}

const runner: Runner = { async run() { return { code: 0, stdout: "", stderr: "" }; } };

describe("vault, routines, and channels", () => {
  it("names DPAPI only on Windows", () => {
    expect(vaultProtectionLabel("win32", true)).toContain("Windows DPAPI");
    expect(vaultProtectionLabel("linux", true)).not.toContain("encrypted with Windows DPAPI");
    expect(vaultProtectionLabel("linux", false)).toContain("cannot encrypt");
  });

  it("does not keep a typed secret in the chat", async () => {
    const { hermes, data } = home();
    const cipher = memoryCipher();
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner, cipher, vaultPlatform: "linux" });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "save a password for bank: hunter2", [])) events.push(event);
    const messages = desk.messages("front-desk");
    const stored = JSON.stringify(messages);
    expect(stored).not.toContain("hunter2");
    expect(readFileSync(path.join(data, "vault.json"), "utf8")).not.toContain("hunter2");
    expect(messages[0].text).toBe("Save a vault entry named bank.");
    expect(messages[1].text).toContain("Saved in the vault as bank");
    expect(desk.vaultStatus().entries.map((entry) => entry.name)).toEqual(["bank"]);
    expect(JSON.stringify(desk.vaultStatus())).not.toContain("hunter2");
    expect(events.some((event) => "text" in event && String(event.text).includes("hunter2"))).toBe(false);
  });

  it("opens a vault form without a value", async () => {
    const { hermes, data } = home();
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner, cipher: memoryCipher() });
    for await (const event of desk.streamChat("my-bot", "save a vault entry named sample", [])) void event;
    const form = desk.messages("my-bot").find((message) => message.secretForm);
    expect(form?.secretForm).toEqual({ name: "sample", state: "open" });
    expect(form?.text).not.toMatch(/password|secret/i);
    desk.submitVault("my-bot", form!.id, "not-shown");
    const saved = desk.messages("my-bot").find((message) => message.id === form!.id);
    expect(saved?.text).toContain("not shown");
    expect(saved?.text).not.toContain("not-shown");
    expect(JSON.stringify(desk.messages("my-bot"))).not.toContain("not-shown");
  });

  it("edits and deletes an event routine, and names a match without changing the message", async () => {
    const { hermes, data } = home();
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: hermes }, runner });
    const made = desk.saveRoutine("my-bot", { name: "Standup", match: "standup", prompt: "List today's work." });
    const edited = desk.saveRoutine("my-bot", { id: made.id, name: "Standup", match: "standup", prompt: "List today's three items." });
    expect(edited.prompt).toContain("three");
    for await (const event of desk.streamChat("my-bot", "morning standup", [])) void event;
    const messages = desk.messages("my-bot");
    expect(messages[0].text).toBe("morning standup");
    expect(messages.some((message) => message.text === "Routine Standup matched.")).toBe(true);
    desk.deleteRoutine("my-bot", made.id);
    expect(desk.routines("my-bot")).toEqual([]);
    expect(vaultRequest("hello")).toBeNull();
  });

  it("keeps Slack, Teams, and email Not connected until a probe succeeds", async () => {
    const { hermes, data } = home();
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      if (url.includes("slack.com")) return { ok: true, json: async () => ({ ok: true, team: "Acme" }) };
      return { ok: false, json: async () => ({}) };
    }) as unknown as typeof fetch;
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: hermes },
      runner,
      cipher: memoryCipher(),
      fetchImpl,
    });
    const before = await desk.channels();
    expect(before.map((item) => item.state)).toEqual(["not-connected", "not-connected", "not-connected"]);
    expect(before.find((item) => item.id === "email")?.detail).toContain("Gmail and Outlook");
    expect(calls).toEqual([]);
    const after = await desk.saveChannel("slack", "xoxb-secret");
    expect(after.find((item) => item.id === "slack")?.state).toBe("connected");
    expect(JSON.stringify(after)).not.toContain("xoxb-secret");
    expect(readFileSync(path.join(data, "channel-secrets.json"), "utf8")).not.toContain("xoxb-secret");
    const teams = await desk.saveChannel("teams", "teams-secret");
    expect(teams.find((item) => item.id === "teams")?.state).toBe("not-connected");
    expect(teams.find((item) => item.id === "teams")?.detail).toContain("not accepted");
    await expect(desk.saveChannel("email", "nope")).rejects.toThrow(/not signed in/);
    expect(await probeSlack("", fetchImpl)).toBe(false);
    expect(await probeTeams("", fetchImpl)).toBe(false);
  });
});
