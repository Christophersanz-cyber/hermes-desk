import { describe, expect, it, vi } from "vitest";
import { handleMcp } from "../src/hermes/mcp-server";
import { PhoneBridge } from "../src/hermes/phone-bridge";
import { PHONE_TOOLS, phoneToolFromMcpName } from "../src/shared/phone-tools";
import { DESK_PHONE_TOOL_NAMES } from "../src/shared/phone-texts";

const DESK = DESK_PHONE_TOOL_NAMES;

function ctx(client: "brain" | "desktop", call: (tool: string, args: Record<string, unknown>) => Promise<string>) {
  return { client, tools: () => [], call: async () => "no", phone: { connected: () => true, call: call as never } };
}

describe("desk text tools are never reachable by a brain or an MCP client", () => {
  for (const client of ["brain", "desktop"] as const) {
    it(`${client}: tools/list shows only the four brain phone tools`, async () => {
      const reply = (await handleMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx(client, async () => "{}"))) as { result: { tools: { name: string }[] } };
      const names = reply.result.tools.map((tool) => tool.name);
      expect(names.sort()).toEqual(PHONE_TOOLS.map((tool) => "mybot_phone_" + tool.name).sort());
      for (const tool of DESK) expect(names).not.toContain("mybot_phone_" + tool);
    });

    it(`${client}: tools/call of a desk tool is an error and nothing reaches the bridge`, async () => {
      const call = vi.fn(async () => "{}");
      for (const tool of DESK) {
        const reply = (await handleMcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "mybot_phone_" + tool, arguments: { id: "a", body: "b" } } }, ctx(client, call))) as { result?: { isError?: boolean }; error?: unknown };
        expect(reply.result?.isError === true || reply.error !== undefined).toBe(true);
      }
      expect(call).not.toHaveBeenCalled();
    });
  }

  it("phoneToolFromMcpName is brain-only", () => {
    for (const tool of DESK) expect(phoneToolFromMcpName("mybot_phone_" + tool)).toBeNull();
  });

  it("bridge.call and callText refuse desk tools without queueing", async () => {
    const bridge = new PhoneBridge();
    const polled = bridge.poll(0); // makes the phone "connected"
    await polled;
    for (const tool of DESK) {
      expect(await bridge.call(tool as never, { id: "x", body: "y" })).toEqual({ ok: false, error: "not_allowed" });
      expect(JSON.parse(await bridge.callText(tool as never, {}))).toEqual({ ok: false, error: "not_allowed" });
    }
    expect(await bridge.poll(0)).toEqual([]);
    bridge.close();
  });
});
