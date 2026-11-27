import { APP_VERSION } from "../shared/types";

export type ExposedTool = {
  name: string;
  description: string;
  toolId: string;
};

const PROTOCOL = "2025-06-18";

export function mcpToolName(toolId: string): string {
  const safe = toolId.replace(/[^A-Za-z0-9_-]/g, "");
  return `mybot_${safe}`.slice(0, 64);
}

export function toolIdFromMcpName(name: string): string {
  if (!name.startsWith("mybot_")) return "";
  return name.slice("mybot_".length);
}

function result(id: unknown, value: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result: value };
}

function failure(id: unknown, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code: -32603, message } };
}

export async function handleMcp(message: unknown, ctx: {
  tools: () => ExposedTool[];
  call: (toolId: string, task: string) => Promise<string>;
}): Promise<unknown | null> {
  if (!message || typeof message !== "object") return failure(null, "My Bot could not read that request.");
  const body = message as { id?: unknown; method?: unknown; params?: unknown };
  const method = typeof body.method === "string" ? body.method : "";
  if (!method) return null;
  if (method === "notifications/initialized" || method === "notifications/cancelled") return body.id === undefined ? null : result(body.id, {});
  if (method === "initialize") {
    return result(body.id, {
      protocolVersion: PROTOCOL,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "My Bot", version: APP_VERSION },
    });
  }
  if (method === "ping") return result(body.id, {});
  if (method === "tools/list") {
    const tools = ctx.tools().map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: {
        type: "object",
        properties: { task: { type: "string" } },
        required: ["task"],
      },
    }));
    return result(body.id, { tools });
  }
  if (method === "tools/call") {
    const params = body.params && typeof body.params === "object" ? body.params as { name?: unknown; arguments?: unknown } : {};
    const name = typeof params.name === "string" ? params.name : "";
    const args = params.arguments && typeof params.arguments === "object" ? params.arguments as { task?: unknown } : {};
    const task = typeof args.task === "string" ? args.task : "";
    const toolId = toolIdFromMcpName(name);
    if (!toolId || !task.trim()) {
      return result(body.id, { content: [{ type: "text", text: "Name the tool and the task." }], isError: true });
    }
    try {
      const text = await ctx.call(toolId, task);
      return result(body.id, { content: [{ type: "text", text }], isError: text.startsWith("Denied.") });
    } catch {
      return failure(body.id, "That tool did not finish.");
    }
  }
  if (body.id === undefined) return null;
  return { jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "My Bot does not support that method." } };
}
