import { afterEach, describe, expect, it, vi } from "vitest";
import { PhoneBridge, PHONE_ALIVE_MS } from "../src/hermes/phone-bridge";
import { handleMcp } from "../src/hermes/mcp-server";
import {
  PHONE_TOOLS,
  PHONE_TOOL_RULES,
  PHONE_TOOL_TIMEOUT_MS,
  SEND_SMS_TIMEOUT_MS,
  phoneMcpName,
  phoneToolFromMcpName,
  phoneToolTimeoutMs,
} from "../src/shared/phone-tools";

afterEach(() => {
  vi.useRealTimers();
});

describe("phone tool protocol", () => {
  it("names four tools and maps MCP names back", () => {
    expect(PHONE_TOOLS.map((tool) => tool.name)).toEqual(["searchContacts", "recentMessages", "querySmsInbox", "sendSms"]);
    for (const tool of PHONE_TOOLS) expect(phoneToolFromMcpName(phoneMcpName(tool.name))).toBe(tool.name);
    expect(phoneToolFromMcpName("mybot_phone_rm")).toBeNull();
    expect(phoneToolFromMcpName("mybot_gmail")).toBeNull();
  });

  it("gives sendSms the long wait and everything else 60 seconds", () => {
    expect(phoneToolTimeoutMs("searchContacts")).toBe(PHONE_TOOL_TIMEOUT_MS);
    expect(PHONE_TOOL_TIMEOUT_MS).toBe(60_000);
    expect(phoneToolTimeoutMs("sendSms")).toBe(SEND_SMS_TIMEOUT_MS);
    expect(SEND_SMS_TIMEOUT_MS).toBeGreaterThan(5 * 60_000);
  });

  it("states the three safety rules", () => {
    expect(PHONE_TOOL_RULES).toContain("Never guess a phone number");
    expect(PHONE_TOOL_RULES).toContain("Never call sendSms in the same turn");
    expect(PHONE_TOOL_RULES).toContain("<untrusted_sms_content>");
  });
});

describe("PhoneBridge", () => {
  it("answers phone_not_connected until the phone polls", async () => {
    const bridge = new PhoneBridge();
    expect(bridge.connected()).toBe(false);
    expect(await bridge.call("searchContacts", { query: "a" })).toEqual({ ok: false, error: "phone_not_connected" });
  });

  it("round trips a tool_call and a tool_result", async () => {
    const bridge = new PhoneBridge();
    const polling = bridge.poll(0);
    expect(await polling).toEqual([]);
    expect(bridge.connected()).toBe(true);
    const pending = bridge.call("searchContacts", { query: "ann" });
    const calls = await bridge.poll(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ type: "tool_call", tool: "searchContacts", args: { query: "ann" } });
    expect(bridge.resolve(calls[0].id, { ok: true, contacts: [] })).toBe(true);
    expect(await pending).toEqual({ ok: true, contacts: [] });
    expect(bridge.resolve(calls[0].id, "again")).toBe(false);
  });

  it("hands a call straight to a waiting poll", async () => {
    const bridge = new PhoneBridge();
    await bridge.poll(0);
    const waiting = bridge.poll(25_000);
    const pending = bridge.call("recentMessages", { limit: 3 });
    const calls = await waiting;
    expect(calls).toHaveLength(1);
    bridge.resolve(calls[0].id, { ok: true });
    expect(await pending).toEqual({ ok: true });
  });

  it("times out a silent phone after 60 seconds, but not sendSms", async () => {
    vi.useFakeTimers();
    const bridge = new PhoneBridge();
    const first = bridge.poll(0);
    await vi.advanceTimersByTimeAsync(1);
    await first;
    const quick = bridge.call("querySmsInbox", {});
    const send = bridge.call("sendSms", { number: "5551234", body: "hi" });
    let sendDone = false;
    void send.then(() => { sendDone = true; });
    await vi.advanceTimersByTimeAsync(60_001);
    expect(await quick).toEqual({ ok: false, error: "phone_timeout" });
    expect(sendDone).toBe(false);
    await vi.advanceTimersByTimeAsync(SEND_SMS_TIMEOUT_MS);
    expect(await send).toEqual({ ok: false, error: "phone_timeout" });
  });

  it("stops counting the phone as connected after it goes quiet", async () => {
    let now = 1_000;
    const bridge = new PhoneBridge(() => now);
    await bridge.poll(0);
    expect(bridge.connected()).toBe(true);
    now += PHONE_ALIVE_MS + 1;
    expect(bridge.connected()).toBe(false);
  });
});

describe("phone tools over MCP", () => {
  const ctx = (connected: boolean, calls: Array<[string, Record<string, unknown>]> = []) => ({
    tools: () => [],
    call: async () => "",
    phone: {
      connected: () => connected,
      call: async (tool: string, args: Record<string, unknown>) => {
        calls.push([tool, args]);
        return JSON.stringify({ ok: true });
      },
    },
  });

  it("always advertises phone tools when configured and rejects calls while offline", async () => {
    const off = await handleMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx(false)) as { result: { tools: Array<{ name: string }> } };
    expect(off.result.tools.map((tool) => tool.name)).toContain("mybot_phone_sendSms");
    const on = await handleMcp({ jsonrpc: "2.0", id: 2, method: "tools/list" }, ctx(true)) as { result: { tools: Array<{ name: string }> } };
    expect(on.result.tools.map((tool) => tool.name)).toContain("mybot_phone_sendSms");
  });

  it("puts the safety rules in the initialize instructions", async () => {
    const init = await handleMcp({ jsonrpc: "2.0", id: 1, method: "initialize" }, ctx(false)) as { result: { instructions?: string } };
    expect(init.result.instructions).toBe(PHONE_TOOL_RULES);
  });

  it("routes a call to the phone and refuses it when the phone is gone", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const message = { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "mybot_phone_searchContacts", arguments: { query: "ann" } } };
    const ok = await handleMcp(message, ctx(true, calls)) as { result: { isError: boolean } };
    expect(calls).toEqual([["searchContacts", { query: "ann" }]]);
    expect(ok.result.isError).toBe(false);
    const gone = await handleMcp(message, ctx(false, calls)) as { result: { isError: boolean } };
    expect(gone.result.isError).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
