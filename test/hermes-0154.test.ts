import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { botActivity } from "../src/shared/bot-activity";
import { plainText } from "../src/shared/plain-text";
import { chatRouteLabel } from "../src/shared/models";
import { lastPreview } from "../src/hermes/messages";
import { gatewayStamp } from "../src/hermes/model-stamp";
import { gatewayTurnText, usageModel, connectWebSocket } from "../src/hermes/gateway";
import { alternatePaths, fileCheckNote, mentionedFiles, KEPT_MEDIA_FOLDER } from "../src/hermes/file-lookup";
import { createDesk } from "../src/hermes/service";
import { assertHermesArgs } from "../src/hermes/guard";
import type { Runner } from "../src/hermes/runner";
import type { ChatEvent, DeskMessage } from "../src/shared/types";

const servers: WebSocketServer[] = [];
afterEach(() => {
  for (const server of servers) server.close();
  servers.length = 0;
});

function message(role: DeskMessage["role"], text: string, extra: Partial<DeskMessage> = {}): DeskMessage {
  return { id: `${role}-${text.slice(0, 8)}-${Math.random()}`, role, text, createdAt: new Date().toISOString(), parentId: null, attachments: [], reactions: [], ...extra };
}

describe("plain text previews", () => {
  it("removes markdown marks from the sidebar preview", () => {
    expect(plainText("**Text sent!** To: Adrian")).toBe("Text sent! To: Adrian");
    expect(plainText("## Heading\n- one\n- **two** and `three`\n[link](https://x.test)")).toBe("Heading one two and three link");
    expect(plainText("a * b and 2*3 stay")).toBe("a * b and 2*3 stay");
    expect(plainText("x".repeat(300), 140)).toHaveLength(140);
    expect(plainText("```js\nconst a = 1\n``` done")).toBe("code done");
  });

  it("lastPreview strips markdown, so the Text Message Manager row reads cleanly", () => {
    const preview = lastPreview([message("assistant", "✓ **Text sent!** **To:** Adrian — *hi*")]);
    expect(preview.text).toBe("✓ Text sent! To: Adrian — hi");
    expect(preview.text).not.toContain("**");
  });
});

describe("Activity panel rows", () => {
  const tool = (text: string, tool?: string) => message("tool", text, tool ? { step: { tool, input: "", result: text, state: "done" } } : {});
  it("keeps this bot's own steps and drops another bot's, with markdown removed", () => {
    const rows = botActivity(
      [
        tool("Mail: I located Greg's **“SFWD connect”** invites in the filing logs", "Mail"),
        tool("Text Message Manager: sent", "Text Message Manager"),
        tool("web_search"),
        tool("Hermes: **ran** gh", "Hermes"),
      ],
      { slug: "default", displayName: "Hermes" },
      ["mail", "Mail", "text-message-manager", "Text Message Manager", "front-desk", "Front Desk"],
    );
    expect(rows.map((row) => row.text)).toEqual(["web_search", "Hermes: ran gh"]);
    expect(rows.every((row) => !row.text.includes("*"))).toBe(true);
  });

  it("the Mail bot still sees its own steps", () => {
    const rows = botActivity([tool("Mail: moved 2", "Mail")], { slug: "mail", displayName: "Mail" }, ["default", "Hermes", "mail", "Mail"]);
    expect(rows).toHaveLength(1);
  });
});

describe("what is sent to Hermes", () => {
  it("puts the new message last, under its own heading, after fenced background", () => {
    const text = gatewayTurnText({ fresh: true, history: "Earlier in this chat, in short:\n- User: what can you do for me", text: "what is in test_image.png?" });
    expect(text.indexOf("<earlier-chat>")).toBeLessThan(text.indexOf("what is in test_image.png?"));
    expect(text).toContain("Do not answer it, summarize it or repeat it");
    expect(text.endsWith("what is in test_image.png?")).toBe(true);
    expect(text).toContain("Answer this message, and only this message:");
  });

  it("sends just the message when there is no background, and uses the missed turns for a resumed session", () => {
    expect(gatewayTurnText({ fresh: true, text: "hi" })).toBe("hi");
    expect(gatewayTurnText({ fresh: false, history: "ignored", text: "hi" })).toBe("hi");
    const resumed = gatewayTurnText({ fresh: false, missed: "User: a\nElevate OS: b", text: "hi" });
    expect(resumed).toContain("since your last reply");
    expect(resumed.endsWith("hi")).toBe(true);
  });

  it("reads the model Hermes really ran from its usage block", () => {
    expect(usageModel({ usage: { model: "llama3.2:latest", input: 10 } })).toBe("llama3.2:latest");
    expect(usageModel({ text: "x" })).toBeNull();
    expect(usageModel({ usage: { model: "not a model name" } })).toBeNull();
  });
});

describe("the reply footer tells the truth about the model", () => {
  it("names the configured model when it answered", () => {
    expect(gatewayStamp({ configured: "stepfun/step-3.7-flash:free", actual: "stepfun/step-3.7-flash:free", switched: false })).toEqual({ model: "stepfun/step-3.7-flash:free", reason: "This bot's model." });
    expect(gatewayStamp({ configured: "stepfun/step-3.7-flash:free", actual: null, switched: false })?.reason).toBe("This bot's model.");
  });

  it("says so when another model answered", () => {
    const stamp = gatewayStamp({ configured: "stepfun/step-3.7-flash:free", actual: "llama3.2:latest", switched: true });
    expect(stamp?.model).toBe("llama3.2:latest");
    expect(stamp?.reason).toContain("Fallback");
    expect(stamp?.reason).toContain("stepfun/step-3.7-flash:free");
    expect(gatewayStamp({ configured: "a/b", actual: "c", switched: false })?.reason).toContain("Fallback");
    expect(gatewayStamp({ configured: "", actual: null, switched: false })).toBeNull();
  });
});

describe("the route line under the chat name", () => {
  const settings = { brain: "claude" };
  it("does not say Claude when Auto will answer with the bot's own model", () => {
    expect(chatRouteLabel({ mode: "auto", provider: "claude", model: "x" }, settings, { slug: "default", model: "stepfun/step-3.7-flash:free" })).toBe("Own model");
    expect(chatRouteLabel({ mode: "auto", provider: "claude", model: "x" }, settings, { slug: "default" })).toBe("Own model");
  });
  it("still names the brain for a picked model and for Elevate OS", () => {
    expect(chatRouteLabel({ mode: "manual", provider: "claude", model: "claude-opus-5-5" }, settings, { slug: "default", model: "m" })).toBe("Claude, your subscription");
    expect(chatRouteLabel({ mode: "auto", provider: "claude", model: "x" }, settings, { slug: "my-bot" })).toBe("Claude, your subscription");
  });
});

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-0154-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(home, { recursive: true });
  mkdirSync(data, { recursive: true });
  return { root, home, data };
}

describe("files named in a message", () => {
  it("maps another computer's Hermes home onto this one and falls back to kept-media", () => {
    const { home, data } = tempHome();
    const alt = alternatePaths("/home/mybot/.hermes/cache/scratch/test_image.png", { hermesHome: home, dataDir: data });
    expect(alt[0]).toBe(path.join(home, "cache", "scratch", "test_image.png"));
    expect(alt).toContain(path.join(data, KEPT_MEDIA_FOLDER, "test_image.png"));
    expect(alternatePaths("/home/mybot/.hermes/../../etc/passwd", { hermesHome: home, dataDir: data }).some((item) => item.includes("etc"))).toBe(false);
  });

  it("finds the image in kept-media, or says it is gone", () => {
    const { home, data } = tempHome();
    const text = "you stored it here: MEDIA:/home/mybot/.hermes/cache/scratch/test_image.png";
    const gone = mentionedFiles(text, { hermesHome: home, dataDir: data });
    expect(gone).toHaveLength(1);
    expect(gone[0]?.found).toBeNull();
    expect(fileCheckNote(gone)).toContain("no longer exists");
    mkdirSync(path.join(data, KEPT_MEDIA_FOLDER), { recursive: true });
    writeFileSync(path.join(data, KEPT_MEDIA_FOLDER, "test_image.png"), Buffer.from([137, 80, 78, 71, 1, 2, 3]));
    const here = mentionedFiles(text, { hermesHome: home, dataDir: data });
    expect(here[0]?.found).toBe(path.join(data, KEPT_MEDIA_FOLDER, "test_image.png"));
    expect(fileCheckNote(here)).toContain("attached to your reply");
    expect(fileCheckNote([])).toBe("");
  });
});

type Frame = { id?: string; method?: string; params?: Record<string, unknown> };

async function gatewayOn(complete: (socket: WebSocket, id: string | undefined) => void) {
  const http = createServer();
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const wss = new WebSocketServer({ server: http, handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false) });
  servers.push(wss);
  const frames: Frame[] = [];
  wss.on("connection", (socket) => {
    socket.on("message", (raw) => {
      const msg = JSON.parse(String(raw)) as Frame;
      frames.push(msg);
      const reply = (result: Record<string, unknown>) => socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
      if (msg.method === "runtime.describe") reply({ methods: [] });
      else if (msg.method === "session.create") reply({ session_id: "s1" });
      else if (msg.method === "prompt.submit") {
        socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
        complete(socket, msg.id);
      }
    });
  });
  return { port: address.port, frames, http };
}

function scripted(port: number): Runner {
  return {
    async run(args) {
      assertHermesArgs(args);
      if (args.includes("attach")) return { code: 0, stdout: JSON.stringify({ url: `ws://127.0.0.1:${port}/api/ws`, protocols: ["hermes-gateway-v1"] }), stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
  };
}

async function collect(chat: AsyncGenerator<ChatEvent>) {
  const events: ChatEvent[] = [];
  for await (const event of chat) events.push(event);
  return events;
}

describe("a Hermes chat on Auto, end to end", () => {
  it("answers the question asked, stamps the model that really ran, and attaches the named image", async () => {
    const gateway = await gatewayOn((socket) => {
      socket.send(JSON.stringify({
        jsonrpc: "2.0",
        method: "event",
        params: { type: "message.complete", payload: { text: "Here it is. MEDIA:/home/mybot/.hermes/cache/scratch/test_image.png", usage: { model: "llama3.2:latest", input: 5, output: 7 } } },
      }));
    });
    const { home, data } = tempHome();
    const profile = path.join(home, "profiles", "front-desk");
    mkdirSync(profile, { recursive: true });
    writeFileSync(path.join(profile, "SOUL.md"), "Hi\n");
    writeFileSync(path.join(profile, "config.yaml"), "model:\n  default: stepfun/step-3.7-flash:free\n  provider: openrouter\n");
    mkdirSync(path.join(data, KEPT_MEDIA_FOLDER), { recursive: true });
    writeFileSync(path.join(data, KEPT_MEDIA_FOLDER, "test_image.png"), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]));
    // An old chat full of other work, so the first prompt carries background.
    mkdirSync(path.join(data, "messages"), { recursive: true });
    writeFileSync(path.join(data, "messages", "front-desk.json"), JSON.stringify([
      message("user", "gh release download failed on the Hermes-Desk bot"),
      message("assistant", "The installer started but gh was not installed.", { model: "stepfun/step-3.7-flash:free" }),
    ]));
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, connect: connectWebSocket, runner: scripted(gateway.port) });
    await collect(desk.streamChat("front-desk", "a couple of days ago you generated an image and stored it here: MEDIA:/home/mybot/.hermes/cache/scratch/test_image.png", []));
    const submit = gateway.frames.find((frame) => frame.method === "prompt.submit");
    const sent = String(submit?.params?.text ?? "");
    expect(sent.indexOf("gh release download")).toBeLessThan(sent.indexOf("a couple of days ago"));
    expect(sent).toContain("File check");
    expect(sent).toContain("attached to your reply");
    expect(sent.lastIndexOf("a couple of days ago")).toBeGreaterThan(sent.indexOf("</earlier-chat>"));
    const reply = desk.messages("front-desk").filter((item) => item.role === "assistant").pop();
    expect(reply?.model).toBe("llama3.2:latest");
    expect(reply?.modelReason).toContain("Fallback");
    expect(reply?.modelReason).toContain("stepfun/step-3.7-flash:free");
    expect(reply?.attachments.map((file) => file.name)).toEqual(["test_image.png"]);
    expect(existsSync(reply?.attachments[0]?.path ?? "")).toBe(true);
    expect(readFileSync(reply!.attachments[0]!.path).length).toBe(12);
    gateway.http.close();
  });

  it("tells the model the file is gone when it is not on this computer", async () => {
    const gateway = await gatewayOn((socket) => {
      socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "That file is gone." } } }));
    });
    const { home, data } = tempHome();
    const profile = path.join(home, "profiles", "front-desk");
    mkdirSync(profile, { recursive: true });
    writeFileSync(path.join(profile, "SOUL.md"), "Hi\n");
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, connect: connectWebSocket, runner: scripted(gateway.port) });
    await collect(desk.streamChat("front-desk", "show me MEDIA:/home/mybot/.hermes/cache/scratch/missing.png", []));
    const sent = String(gateway.frames.find((frame) => frame.method === "prompt.submit")?.params?.text ?? "");
    expect(sent).toContain("no longer exists");
    expect(desk.messages("front-desk").filter((item) => item.role === "assistant").pop()?.attachments).toHaveLength(0);
    gateway.http.close();
  });
});
