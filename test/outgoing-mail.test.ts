import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { callConnector } from "../src/hermes/connector-api";
import { createDesk } from "../src/hermes/service";
import { outgoingMail, outgoingRoute } from "../src/shared/outgoing";
import type { RegistryTool } from "../src/shared/registry";

function connector(id: string): RegistryTool {
  return {
    id,
    name: id,
    kind: "mail",
    invoke: "http",
    command: "",
    endpoint: "https://example.com",
    profile: "",
    risks: ["send"],
    runnable: true,
    enabled: true,
    custom: false,
  };
}

function home() {
  const root = mkdtempSync(path.join(tmpdir(), "mybot-outgoing-"));
  const hermes = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(hermes, "profiles", "front-desk"), { recursive: true });
  writeFileSync(path.join(hermes, "profiles", "front-desk", "SOUL.md"), "Hi\n");
  return { hermes, data };
}

describe("outgoing mail", () => {
  it("does not turn an ordinary question into a draft", () => {
    expect(outgoingMail("Why did my email to alice@example.com bounce?")).toBeNull();
    expect(outgoingMail("Did the email to alice@example.com arrive?")).toBeNull();
    expect(outgoingMail("Can you send an email to alice@example.com subject Hello saying hi")).toBeNull();
    expect(outgoingMail("I sent an email to alice@example.com yesterday")).toBeNull();
    expect(outgoingMail("search my email for the invoice")).toBeNull();
    expect(outgoingMail("send an email to ada@example.com subject Lunch saying I will be late")).toMatchObject({
      channel: "mail",
      recipients: "ada@example.com",
      subject: "Lunch",
      state: "pending",
    });
    expect(outgoingMail("email ada@example.com subject Hello saying hi there")).toMatchObject({
      channel: "mail",
      recipients: "ada@example.com",
      subject: "Hello",
    });
    expect(outgoingMail("please mail bob@example.com subject Note saying hello")).toMatchObject({
      recipients: "bob@example.com",
    });
    expect(outgoingMail("send via outlook to ada@example.com account: Work subject Lunch saying I will be late")).toMatchObject({
      channel: "outlook",
      account: "Work",
      recipients: "ada@example.com",
      subject: "Lunch",
    });
    expect(outgoingMail("send with resend from news@mydomain.com to ada@example.com subject Hi saying hello")).toMatchObject({
      channel: "resend",
      from: "news@mydomain.com",
      recipients: "ada@example.com",
    });
  });

  it("names the connected account instead of always using Gmail", () => {
    expect(outgoingRoute({ channel: "outlook" }, ["gmail"])).toEqual({ error: "Only Gmail is connected. The draft was not sent." });
    expect(outgoingRoute({ channel: "mail" }, ["gmail"])).toEqual({ connectorId: "gmail", honest: "Gmail" });
    expect(outgoingRoute({ channel: "outlook" }, ["outlook"])).toEqual({ connectorId: "outlook", honest: "Outlook" });
    expect(outgoingRoute({ channel: "resend", from: "" }, ["resend"])).toEqual({
      error: "Resend needs a From address on a domain you verified. The draft was not sent.",
    });
    expect(outgoingRoute({ channel: "resend", from: "onboarding@resend.dev" }, ["resend"])).toMatchObject({
      error: expect.stringMatching(/From address/),
    });
    expect(outgoingRoute({ channel: "resend", from: "news@mydomain.com" }, ["resend"])).toEqual({ connectorId: "resend", honest: "Resend" });
    expect(outgoingRoute({ channel: "mail" }, [])).toEqual({ error: "Mail is not connected. The draft was not sent." });
  });

  it("refuses to send Resend mail from the onboarding address", async () => {
    let called = false;
    const refused = await callConnector({
      connectorId: "resend",
      action: "send",
      input: "to: ada@example.com\nsubject: Hi\nbody: Hello",
      token: "re_test",
      fetchImpl: async () => {
        called = true;
        return new Response("{}", { status: 200 });
      },
    });
    expect(called).toBe(false);
    expect(refused).toMatch(/From address/);
    expect(refused).not.toContain("onboarding@resend.dev");
    const bodies: string[] = [];
    const sent = await callConnector({
      connectorId: "resend",
      action: "send",
      input: "to: ada@example.com\nsubject: Hi\nbody: Hello\nfrom: news@mydomain.com",
      token: "re_test",
      fetchImpl: async (_url, init) => {
        bodies.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ id: "email_1" }), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    expect(sent).toBe("Sent the message.");
    expect(bodies[0]).toContain("news@mydomain.com");
    expect(bodies[0]).not.toContain("onboarding@resend.dev");
  });

  it("sends with the draft channel and says when only Gmail is connected", async () => {
    const { hermes, data } = home();
    const calls: { url: string; body: string }[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), body: String(init?.body ?? "") });
      return new Response(JSON.stringify({ id: "m1" }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: hermes },
      runner: { async run() { return { code: 1, stdout: "", stderr: "" }; } },
      fetchImpl,
      listConnectors: () => [connector("gmail")],
      resolveConnectorAccount: async (id) => (id === "gmail" ? "gmail" : ""),
      readConnectorSecret: async () => "secret-token",
    });
    const asked = [];
    for await (const event of desk.streamChat("front-desk", "Why did my email to alice@example.com bounce?", [])) asked.push(event);
    expect(desk.messages("front-desk").some((message) => message.draft)).toBe(false);
    expect(asked.some((event) => event.type === "done" && event.text.includes("Review this draft"))).toBe(false);

    const events = [];
    for await (const event of desk.streamChat("front-desk", "send via outlook to ada@example.com subject Lunch saying I will be late", [])) events.push(event);
    const outlook = desk.messages("front-desk").find((message) => message.draft);
    expect(outlook?.draft?.channel).toBe("outlook");
    const held = await desk.sendOutgoing("front-desk", outlook?.id ?? "", { recipients: "ada@example.com", subject: "Lunch", body: "I will be late" });
    expect(held.ok).toBe(false);
    expect(held.message).toBe("Only Gmail is connected. The draft was not sent.");
    expect(calls).toEqual([]);

    const gmailEvents = [];
    for await (const event of desk.streamChat("front-desk", "send an email to ada@example.com subject Lunch saying I will be late", [])) gmailEvents.push(event);
    const gmail = desk.messages("front-desk").find((message) => message.draft?.channel === "mail" && message.draft.state === "pending");
    const sent = await desk.sendOutgoing("front-desk", gmail?.id ?? "", { recipients: "ada@example.com", subject: "Lunch", body: "I will be late" });
    expect(sent.ok).toBe(true);
    expect(sent.message).toMatch(/Gmail/);
    expect(calls[0]?.url).toContain("https://gmail.googleapis.com/");
    expect(calls.some((call) => call.url.includes("graph.microsoft.com") || call.url.includes("api.resend.com"))).toBe(false);
  });

  it("uses Outlook and Resend when those drafts are connected", async () => {
    const { hermes, data } = home();
    const calls: { url: string; body: string }[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: hermes },
      runner: { async run() { return { code: 1, stdout: "", stderr: "" }; } },
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: String(init?.body ?? "") });
        return new Response(JSON.stringify({ id: "m1" }), { status: 200, headers: { "content-type": "application/json" } });
      },
      listConnectors: () => [connector("outlook"), connector("resend")],
      resolveConnectorAccount: async (id) => id,
      readConnectorSecret: async () => "secret-token",
    });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "send via outlook to ada@example.com subject Lunch saying I will be late", [])) events.push(event);
    expect(events.some((event) => event.type === "done")).toBe(true);
    const outlook = desk.messages("front-desk").find((message) => message.draft?.channel === "outlook");
    const sent = await desk.sendOutgoing("front-desk", outlook?.id ?? "", { recipients: "ada@example.com", subject: "Lunch", body: "I will be late" });
    expect(sent.ok).toBe(true);
    expect(sent.message).toMatch(/Outlook/);
    expect(calls[0]?.url).toContain("https://graph.microsoft.com/");

    const resendEvents = [];
    for await (const event of desk.streamChat("front-desk", "send with resend to ada@example.com subject Hi saying hello", [])) resendEvents.push(event);
    const missingFrom = desk.messages("front-desk").find((message) => message.draft?.channel === "resend");
    const blocked = await desk.sendOutgoing("front-desk", missingFrom?.id ?? "", { recipients: "ada@example.com", subject: "Hi", body: "hello" });
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toMatch(/From address/);
    expect(calls.some((call) => call.url.includes("api.resend.com"))).toBe(false);
    const allowed = await desk.sendOutgoing("front-desk", missingFrom?.id ?? "", {
      recipients: "ada@example.com",
      subject: "Hi",
      body: "hello",
      from: "news@mydomain.com",
    });
    expect(allowed.ok).toBe(true);
    const resendCall = calls.find((call) => call.url.includes("https://api.resend.com/emails"));
    expect(resendCall?.body).toContain("news@mydomain.com");
    expect(resendCall?.body).not.toContain("onboarding@resend.dev");
  });
});
