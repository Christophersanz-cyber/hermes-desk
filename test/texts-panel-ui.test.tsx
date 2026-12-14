// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import type { DeskApi } from "../src/shared/api";
import type { BotSees, PendingText, PhoneTextsApi, PhoneTextsList, TextActionResult } from "../src/shared/phone-texts";
import { defaultToolsDocument, resolveTools } from "../src/shared/tools";
import type { BotSummary } from "../src/shared/types";

let root: Root | null = null;
beforeEach(() => { window.innerWidth = 1440; });
afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  vi.useRealTimers();
  window.location.hash = "";
});

async function flush(times = 6) { for (let i = 0; i < times; i += 1) await act(async () => { await Promise.resolve(); }); }
async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await flush();
}

const pendingText = (over: Partial<PendingText> = {}): PendingText => ({ id: "p1", name: "Sam Rivera", number: "+15551230001", body: "I will be 20 minutes late.", expiresInMs: 271_000, ...over });
const emptyList = (over: Partial<PhoneTextsList> = {}): PhoneTextsList => ({ phoneConnected: true, supported: true, pending: [], legacyDrafts: [], note: "", ...over });
const ok = (status: TextActionResult["status"], over: Partial<TextActionResult> = {}): TextActionResult => ({ ok: true, status, message: "", ...over });
const sees: BotSees = { rules: "RULE: ask first", tools: ["mybot_phone_sendSms"], context: '<untrusted_sms_content>hi</untrusted_sms_content>', calls: [{ at: 1, tool: "sendSms", args: "{}", result: "waiting" }] };

function setup(textsApi: Partial<PhoneTextsApi> | null) {
  const bots: BotSummary[] = ["hermes"].map((slug) => ({
    slug, displayName: "Hermes", title: "Chief of staff", description: "", avatar: "H", protected: false, pinned: true, hidden: false,
    sectionId: null, preview: "", previewAt: null, unread: 0, model: null, provider: null, directory: "",
  }));
  const api: Record<string, unknown> = {
    listBots: async () => bots, groups: async () => [], messages: async () => [],
    gateway: async () => ({ reachable: true, detail: "", hermesVersion: null, binaryPath: "", binaryFound: true, home: "", homeFound: true, provider: null, model: null, nousAuth: "not-reported", chatgptAuth: "not-reported" }),
    boot: async () => ({ version: "0.15.0", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Owner", hostname: "desk" }),
    getAccount: async () => ({ schema: 1, displayName: "Owner", avatar: "" }),
    phoneTools: async () => ({ available: true, reason: "" }),
    modelCatalog: async () => [], routines: async () => [], tasks: async () => [], library: async () => [],
    skills: async () => ({ skills: [], configError: null, protected: false }),
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    cron: async () => ({ ok: true, jobs: [], runs: [], error: null }),
    updateSettings: async (patch: object) => ({ ...defaultSettings(), ...patch }),
  };
  if (textsApi) api.phoneTexts = textsApi;
  window.hermesDesk = new Proxy(api, {
    get(target, prop) {
      if (typeof prop === "string" && prop in target) return target[prop];
      if (typeof prop === "string" && prop.startsWith("on")) return () => () => undefined;
      return () => Promise.resolve(undefined);
    },
  }) as unknown as DeskApi;
  const settings = defaultSettings();
  settings.tools = resolveTools(defaultToolsDocument());
  settings.window.rightOpen = false;
  settings.lastProfile = "hermes";
  return settings;
}

function mock(over: Partial<PhoneTextsApi> = {}, list: () => PhoneTextsList = () => emptyList()) {
  const api = {
    list: vi.fn(async () => list()),
    searchContacts: vi.fn(async () => ({ ok: true, contacts: [{ name: "Sam Rivera", number: "+15551230001", label: "mobile" }], error: "" })),
    conversation: vi.fn(async (number: string) => ({ ok: true, number, name: "Sam Rivera", messages: [{ sender: "Sam", text: "first <script>alert(1)</script>", at: 1 }, { sender: "Sam", text: "second", at: 2 }], error: "" })),
    edit: vi.fn(async () => ok("edited", { pending: pendingText({ body: "Edited words" }) })),
    confirm: vi.fn(async () => ok("sent", { message: "Sent." })),
    cancel: vi.fn(async () => ok("cancelled", { message: "Cancelled." })),
    botSees: vi.fn(async () => sees),
    ...over,
  };
  return api as typeof api & PhoneTextsApi;
}

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === label);
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click(); }); await flush(); };
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Texts panel", () => {
  it("pill shows the waiting count and opens the panel", async () => {
    const api = mock({}, () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(api)} />);
    const pill = q("[data-testid=texts-pill]")!;
    expect(pill.textContent).toBe("Texts ready · 1 waiting");
    expect(pill.getAttribute("aria-label")).toContain("1 text is waiting for your OK");
    expect(pill.className).toContain("waiting");
    expect(q("[data-testid=texts-panel]")).toBeTruthy(); // auto-opened once
    await click(button("Close"));
    expect(q("[data-testid=texts-panel]")).toBeNull();
    await click(pill);
    expect(q("[data-testid=texts-panel]")).toBeTruthy();
    expect(q(".info")).toBeNull(); // the info pane steps aside
    await click(button("Close"));
    expect(q(".info")).toBeTruthy();
  });

  it("searches (debounced), picks a contact and shows the conversation unwrapped as text", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const api = mock();
    await render(<DeskScreen settings={setup(api)} />);
    await click(q("[data-testid=texts-pill]"));
    type(q<HTMLInputElement>("input[aria-label='Search contacts']")!, "Sam");
    expect(api.searchContacts).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(260); });
    await flush();
    expect(api.searchContacts).toHaveBeenCalledWith("Sam");
    await click(q(".texts-contact"));
    expect(api.conversation).toHaveBeenCalledWith("+15551230001");
    const msgs = [...document.querySelectorAll("[data-testid=texts-message]")];
    expect(msgs.map((m) => m.textContent)).toEqual(["first <script>alert(1)</script>", "second"]);
    expect(q(".texts-msg script")).toBeNull();
    expect(document.body.textContent).toContain("Received texts only");
    expect(api.botSees).toHaveBeenLastCalledWith("+15551230001");
  });

  it("Send confirms exactly once with the exact words, even on a double click", async () => {
    let release!: (r: TextActionResult) => void;
    const api = mock({ confirm: vi.fn(() => new Promise<TextActionResult>((r) => { release = r; })) }, () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(api)} />);
    const send = button("Send")!;
    await act(async () => { send.click(); send.click(); });
    await flush();
    expect(api.confirm).toHaveBeenCalledTimes(1);
    expect(api.confirm).toHaveBeenCalledWith("p1", "I will be 20 minutes late.");
    expect(q(".texts-card")!.textContent).toContain("Sending…");
    await act(async () => { release(ok("sent", { message: "Sent." })); });
    await flush();
    expect(q(".texts-card")!.textContent).toContain("Sent.");
  });

  it("Edit then Save changes calls edit, shows the phone's words and does not confirm", async () => {
    const api = mock();
    api.list.mockImplementation(async () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(api)} />);
    await click(button("Edit"));
    type(q<HTMLTextAreaElement>("textarea[aria-label='Text words']")!, "Edited words");
    await click(button("Save changes"));
    expect(api.edit).toHaveBeenCalledWith("p1", "Edited words");
    expect(api.confirm).not.toHaveBeenCalled();
    expect(q("[data-testid=pending-body]")!.textContent).toBe("Edited words");
    expect(button("Send")).toBeTruthy();
    await click(button("Send"));
    expect(api.confirm).toHaveBeenCalledWith("p1", "Edited words");
  });

  it("Discard leaves the words alone; Cancel calls cancel", async () => {
    const api = mock({}, () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(api)} />);
    await click(button("Edit"));
    await click(button("Discard"));
    expect(api.edit).not.toHaveBeenCalled();
    expect(q("[data-testid=pending-body]")!.textContent).toBe("I will be 20 minutes late.");
    await click(button("Cancel"));
    expect(api.cancel).toHaveBeenCalledWith("p1");
  });

  it("says plainly when sending failed, and shows new words when the text changed", async () => {
    const failed = mock({ confirm: vi.fn(async () => ok("failed", { ok: false, message: "The text did not send." })) }, () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(failed)} />);
    await click(button("Send"));
    expect(q(".texts-card")!.textContent).toContain("The text did not send.");
    act(() => root?.unmount()); root = null;

    const changed = mock({ confirm: vi.fn(async () => ok("changed", { ok: false, message: "The words changed. Check them and press Send again.", pending: pendingText({ body: "New words" }) })) }, () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(changed)} />);
    await click(button("Send"));
    expect(q("[data-testid=pending-body]")!.textContent).toBe("New words");
    expect(q(".texts-card")!.textContent).toContain("Send again");
    expect(button("Send")!.disabled).toBe(false);
    expect(changed.confirm).toHaveBeenCalledTimes(1);
  });

  it("an old phone's draft shows the words and no Send button", async () => {
    const api = mock({}, () => emptyList({ supported: false, legacyDrafts: [{ number: "+15551230001", body: "Old draft", askedAgoMs: 5000 }] }));
    await render(<DeskScreen settings={setup(api)} />);
    await click(q("[data-testid=texts-pill]"));
    const draft = q("[data-testid=legacy-draft]")!;
    expect(draft.textContent).toContain("Old draft");
    expect(draft.textContent).toContain("Approve this text on the phone");
    expect(button("Send")).toBeUndefined();
  });

  it("collapses the contact list to the picked contact, and Change brings the list back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await render(<DeskScreen settings={setup(mock())} />);
    await click(q("[data-testid=texts-pill]"));
    type(q<HTMLInputElement>("input[aria-label='Search contacts']")!, "Sam");
    await act(async () => { vi.advanceTimersByTime(260); });
    await flush();
    await click(q(".texts-contact"));
    expect(q("ul[aria-label='Contacts found']")).toBeNull();
    expect(q("[data-testid=texts-picked]")!.textContent).toContain("Sam Rivera");
    expect(document.querySelectorAll("[data-testid=texts-message]").length).toBe(2);
    await click(button("Change"));
    expect(q("ul[aria-label='Contacts found']")).toBeTruthy();
    expect(q("[data-testid=texts-picked]")).toBeNull();
  });

  it("keeps a result line for 8 seconds after Send / Cancel even when the card is gone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let current: PhoneTextsList = emptyList({ pending: [pendingText()] });
    const api = mock({}, () => current);
    await render(<DeskScreen settings={setup(api)} />);
    api.confirm.mockImplementation(async () => { current = emptyList(); return ok("sent", { message: "Sent." }); });
    await click(button("Send"));
    await act(async () => { vi.advanceTimersByTime(2000); });
    await flush();
    expect(q(".texts-card")).toBeNull();
    const line = q("[data-testid=texts-result]")!;
    expect(line.textContent).toBe("Sent to Sam Rivera.");
    expect(line.getAttribute("role")).toBe("status");
    expect(q("[data-testid=texts-none]")).toBeNull();
    await act(async () => { vi.advanceTimersByTime(4000); });
    expect(q("[data-testid=texts-result]")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(q("[data-testid=texts-result]")).toBeNull();
    expect(q("[data-testid=texts-none]")).toBeTruthy();
  });

  it("shows Cancelled and error results on the result line", async () => {
    let current: PhoneTextsList = emptyList({ pending: [pendingText()] });
    const api = mock({}, () => current);
    api.cancel.mockImplementation(async () => { current = emptyList(); return ok("cancelled", { message: "Cancelled." }); });
    await render(<DeskScreen settings={setup(api)} />);
    await click(button("Cancel"));
    expect(q("[data-testid=texts-result]")!.textContent).toBe("Cancelled. Nothing was sent.");
    act(() => root?.unmount()); root = null;

    const bad = mock({ confirm: vi.fn(async () => ok("failed", { ok: false, message: "The text did not send." })) }, () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(bad)} />);
    await click(button("Send"));
    expect(q("[data-testid=texts-result]")!.textContent).toBe("The text did not send.");
  });

  it("puts the pending card first and the bot-sees box last inside one scrolling body", async () => {
    const api = mock({}, () => emptyList({ pending: [pendingText()] }));
    await render(<DeskScreen settings={setup(api)} />);
    const kids = [...q(".texts-body")!.children];
    expect(kids[0].className).toContain("texts-card");
    expect(kids[kids.length - 1].className).toContain("texts-sees");
  });

  it("an old phone: pill still says Texts ready plus the waiting legacy drafts, and the panel auto-opens once per draft", async () => {
    let current = emptyList({ supported: false, legacyDrafts: [{ number: "+15551230001", body: "Old draft", askedAgoMs: 5000 }] });
    const api = mock({}, () => current);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    await render(<DeskScreen settings={setup(api)} />);
    expect(q("[data-testid=texts-pill]")!.textContent).toBe("Texts ready · 1 waiting");
    expect(q("[data-testid=texts-panel]")).toBeTruthy();
    await click(button("Close"));
    await act(async () => { vi.advanceTimersByTime(5000); });
    await flush();
    expect(q("[data-testid=texts-panel]")).toBeNull();
    current = emptyList({ supported: false, legacyDrafts: [...current.legacyDrafts, { number: "+15551230002", body: "Another", askedAgoMs: 1000 }] });
    await act(async () => { vi.advanceTimersByTime(5000); });
    await flush();
    expect(q("[data-testid=texts-panel]")).toBeTruthy();
    expect(q("[data-testid=texts-pill]")!.textContent).toBe("Texts ready · 2 waiting");
  });

  it("the countdown ticks each second and the card is disabled at zero", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const api = mock({}, () => emptyList({ pending: [pendingText({ expiresInMs: 3000 })] }));
    api.list.mockResolvedValueOnce(emptyList({ pending: [pendingText({ expiresInMs: 3000 })] }));
    await render(<DeskScreen settings={setup(api)} />);
    expect(q("[data-testid=countdown]")!.textContent).toBe("Expires in 0:03");
    api.list.mockImplementation(async () => emptyList({ pending: [pendingText({ expiresInMs: 3000 })] }));
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(q("[data-testid=countdown]")!.textContent).toBe("Expires in 0:02");
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(q("[data-testid=countdown]")!.textContent).toBe("Expired");
    expect(button("Send")!.disabled).toBe(true);
  });

  it("auto-opens once per new pending id, not again after the owner closes it", async () => {
    let current: PhoneTextsList = emptyList();
    const api = mock({}, () => current);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    await render(<DeskScreen settings={setup(api)} />);
    expect(q("[data-testid=texts-panel]")).toBeNull();
    current = emptyList({ pending: [pendingText()] });
    await act(async () => { vi.advanceTimersByTime(5000); });
    await flush();
    expect(q("[data-testid=texts-panel]")).toBeTruthy();
    await click(button("Close"));
    await act(async () => { vi.advanceTimersByTime(5000); });
    await flush();
    expect(q("[data-testid=texts-panel]")).toBeNull();
    current = emptyList({ pending: [pendingText(), pendingText({ id: "p2" })] });
    await act(async () => { vi.advanceTimersByTime(5000); });
    await flush();
    expect(q("[data-testid=texts-panel]")).toBeTruthy();
  });

  it("Escape closes the panel", async () => {
    await render(<DeskScreen settings={setup(mock())} />);
    await click(q("[data-testid=texts-pill]"));
    expect(q("[data-testid=texts-panel]")).toBeTruthy();
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(q("[data-testid=texts-panel]")).toBeNull();
  });

  it("shows what the bot sees as text, and can be collapsed", async () => {
    const api = mock();
    await render(<DeskScreen settings={setup(api)} />);
    await click(q("[data-testid=texts-pill]"));
    const box = q("[data-testid=bot-sees]")!;
    expect(box.textContent).toContain("RULE: ask first");
    expect(box.textContent).toContain("mybot_phone_sendSms");
    expect(box.textContent).toContain("<untrusted_sms_content>hi</untrusted_sms_content>");
    expect(box.textContent).toContain("sendSms({}) → waiting");
    await click(button("What the bot sees (hide)"));
    expect(q("[data-testid=bot-sees]")).toBeNull();
  });

  it("shows the reason when Texts are off but the pill still opens the panel", async () => {
    const api = mock({}, () => emptyList({ phoneConnected: false, note: "The phone is not connected." }));
    await render(<DeskScreen settings={setup(api)} />);
    await click(q("[data-testid=texts-pill]"));
    expect(q("[data-testid=texts-status]")!.textContent).toBe("Phone not connected");
    expect(q("[data-testid=texts-note]")!.textContent).toBe("The phone is not connected.");
    expect(q("[data-testid=texts-none]")).toBeTruthy();
  });

  it("an old build without phoneTexts: pill is a plain status, no panel, chat still renders", async () => {
    await render(<DeskScreen settings={setup(null)} />);
    const chip = q(".phone-tools-chip")!;
    expect(chip.tagName).toBe("SPAN");
    expect(chip.textContent).toBe("Texts ready");
    expect(q("[data-testid=texts-panel]")).toBeNull();
    expect(document.querySelector("textarea[aria-label='Message']")).toBeTruthy();
  });
});
