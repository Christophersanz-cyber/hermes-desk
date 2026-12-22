// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

type Hooks = {
  boot: () => Promise<void>;
  openBot: (slug: string) => Promise<void>;
  render: () => void;
  getState: () => { screen: string; draft: string; working: boolean; groups: unknown[]; group: unknown; messages: { role: string; text: string }[] };
};

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  delete (window as unknown as { __mybot?: Hooks }).__mybot;
  delete (window as unknown as { __MYBOT_TEST__?: boolean }).__MYBOT_TEST__;
  delete document.documentElement.dataset.colors;
});

function load(): Hooks {
  (window as unknown as { __MYBOT_TEST__?: boolean }).__MYBOT_TEST__ = true;
  localStorage.clear();
  localStorage.setItem("mybot-device", "device-token");
  document.body.dataset.version = "1.0.0";
  document.body.innerHTML = `<div id="app"></div>`;
  window.eval(readFileSync("mobile/app.js", "utf8"));
  return (window as unknown as { __mybot: Hooks }).__mybot;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

const BOTS = [
  { slug: "my-bot", displayName: "Elevate OS", avatar: "", pinned: false, preview: "" },
  { slug: "scout", displayName: "Scout", avatar: "S", pinned: false, preview: "", color: "#A78BFA" },
  { slug: "mail", displayName: "Mail", avatar: "M", pinned: false, preview: "", color: "#2DD4BF" },
];
const GROUP = {
  id: "ab12cd34",
  name: "Morning brief",
  members: ["scout", "mail"],
  memberBots: [
    { slug: "scout", displayName: "Scout", color: "#A78BFA" },
    { slug: "mail", displayName: "Mail", color: "#2DD4BF" },
  ],
  preview: "Two meetings today.",
};

type Seen = { chats: { id: string; text: string }[]; groupHistoryCalls: number };

function serve(options: { groups: boolean }): Seen {
  const seen: Seen = { chats: [], groupHistoryCalls: 0 };
  let thread: Record<string, unknown>[] = [
    { id: "u1", role: "user", text: "Brief me", createdAt: "2026-12-01T00:00:00.000Z", attachments: [], speaker: null },
    { id: "a1", role: "assistant", text: "Scout: two meetings.", createdAt: "2026-12-01T00:00:01.000Z", attachments: [], speaker: GROUP.memberBots[0] },
    { id: "a2", role: "assistant", text: "Mail: inbox is quiet.", createdAt: "2026-12-01T00:00:02.000Z", attachments: [], speaker: GROUP.memberBots[1] },
  ];
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://phone.test");
    if (url.pathname === "/api/bots") return json({ bots: BOTS });
    if (url.pathname === "/api/tools") return json({ tools: [{ id: "cursor", name: "Cursor", url: "https://cursor.com/agents", icon: "⌘", iconData: null }] });
    if (url.pathname === "/api/groups") return options.groups ? json({ groups: [GROUP] }) : json({ error: "Not found." }, 404);
    if (url.pathname === "/api/group/messages") { seen.groupHistoryCalls += 1; return json({ messages: thread, members: GROUP.memberBots }); }
    if (url.pathname === "/api/group/chat") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { id: string; text: string };
      seen.chats.push(body);
      thread = [
        ...thread,
        { id: "u2", role: "user", text: body.text, createdAt: "2026-12-01T00:01:00.000Z", attachments: [], speaker: null },
        { id: "a3", role: "assistant", text: "Scout again.", createdAt: "2026-12-01T00:01:01.000Z", attachments: [], speaker: GROUP.memberBots[0] },
        { id: "a4", role: "assistant", text: "Mail again.", createdAt: "2026-12-01T00:01:02.000Z", attachments: [], speaker: GROUP.memberBots[1] },
      ];
      const sse = `event: done\ndata: ${JSON.stringify({ type: "done", text: "Scout again." })}\n\nevent: done\ndata: ${JSON.stringify({ type: "done", text: "Mail again." })}\n\n`;
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    if (url.pathname === "/api/messages") return json({ messages: [] });
    if (url.pathname === "/api/models") return json({ slug: "", choice: { mode: "auto", provider: "claude", model: "" }, label: "Auto", groups: [] });
    return json({}, 404);
  }) as typeof window.fetch;
  return seen;
}

describe("phone web app: group chats (0.14.1)", () => {
  it("shows GROUPS between Bots and Tools, in the list and the drawer", async () => {
    serve({ groups: true });
    const app = load();
    await app.boot();
    const labels = () => [...document.querySelectorAll("h2.label")].map((node) => node.textContent);
    expect(labels()).toEqual(["Bots", "Groups", "Tools"]);
    const row = document.querySelector<HTMLElement>(".group-row[data-group='ab12cd34']");
    expect(row?.querySelector(".name")?.textContent).toBe("Morning brief");
    expect(row?.querySelector(".preview")?.textContent).toBe("Two meetings today.");
    expect(row?.querySelectorAll(".group-dots i")).toHaveLength(2);
    await app.openBot("scout");
    document.querySelector<HTMLButtonElement>("#menu")?.click();
    expect([...document.querySelectorAll(".drawer h2.label")].map((node) => node.textContent)).toEqual(["Bots", "Groups", "Tools"]);
    expect(document.querySelector(".drawer .group-row")).not.toBeNull();
  });

  it("opens a group, tints each member's reply, names the member, and sends", async () => {
    const seen = serve({ groups: true });
    const app = load();
    await app.boot();
    document.querySelector<HTMLElement>(".group-row")?.click();
    await flush();
    expect(app.getState().screen).toBe("chat");
    expect(document.querySelector(".top h1")?.textContent).toBe("Morning brief");
    // A group has no model picker, skills button or usage ring.
    expect(document.querySelector("#model")).toBeNull();
    expect(document.querySelector("#skills")).toBeNull();
    const replies = [...document.querySelectorAll<HTMLElement>(".group-reply")];
    expect(replies.map((node) => node.querySelector(".bot-tag")?.textContent)).toEqual(["Scout", "Mail"]);
    expect(replies.map((node) => node.style.getPropertyValue("--bot"))).toEqual(["#A78BFA", "#2DD4BF"]);
    expect(replies.map((node) => node.querySelector(".reply.bot-bubble")?.textContent)).toEqual(["Scout: two meetings.", "Mail: inbox is quiet."]);
    expect(new Set(replies.map((node) => node.style.getPropertyValue("--bot"))).size).toBe(2);
    expect(document.querySelector(".bubble.user")?.textContent).toBe("Brief me");

    const draft = document.querySelector<HTMLTextAreaElement>("#draft")!;
    draft.value = "And tomorrow?";
    draft.dispatchEvent(new Event("input"));
    document.querySelector<HTMLFormElement>("#composer")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await flush();
    await flush();
    expect(seen.chats).toEqual([{ id: "ab12cd34", text: "And tomorrow?" }]);
    expect(app.getState().working).toBe(false);
    const after = [...document.querySelectorAll<HTMLElement>(".group-reply")];
    expect(after.map((node) => node.querySelector(".bot-tag")?.textContent)).toEqual(["Scout", "Mail", "Scout", "Mail"]);
    expect([...document.querySelectorAll(".bubble.user")].map((node) => node.textContent)).toEqual(["Brief me", "And tomorrow?"]);
  });

  it("keeps working against an older laptop: /api/groups answers 404 and the section stays hidden", async () => {
    serve({ groups: false });
    const app = load();
    await app.boot();
    expect(app.getState().screen).toBe("list");
    expect(app.getState().groups).toEqual([]);
    expect([...document.querySelectorAll("h2.label")].map((node) => node.textContent)).toEqual(["Bots", "Tools"]);
    await app.openBot("scout");
    document.querySelector<HTMLButtonElement>("#menu")?.click();
    expect([...document.querySelectorAll(".drawer h2.label")].map((node) => node.textContent)).toEqual(["Bots", "Tools"]);
    expect(document.querySelector("#model")).not.toBeNull();
  });
});
