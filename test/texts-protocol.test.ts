import { afterEach, describe, expect, it } from "vitest";
import { PhoneBridge } from "../src/hermes/phone-bridge";
import { PhoneTexts, phoneTextsHandlers } from "../src/hermes/phone-texts";
import { PHONE_TOOL_RULES } from "../src/shared/phone-tools";
import type { PhoneToolCall } from "../src/shared/phone-tools";

type Pending = { id: string; name: string | null; number: string; body: string; expiresAt: number; settle: (outcome: string) => void };

/** A phone that speaks the wire protocol over the real PhoneBridge, mirroring the Kotlin store. */
class FakePhone {
  dispatched: { number: string; body: string }[] = [];
  pending: Pending[] = [];
  clock = 1_000_000;
  old = false;
  private running = true;
  private seq = 0;
  inbox: Record<string, unknown>[] = [];
  contacts: Record<string, unknown>[] = [];
  private loop: Promise<void>;

  constructor(private readonly bridge: PhoneBridge) {
    this.loop = this.run();
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loop;
  }

  private async run(): Promise<void> {
    while (this.running) {
      const calls = await this.bridge.poll(20);
      for (const call of calls) void this.handle(call).then((result) => this.bridge.resolve(call.id, result));
    }
  }

  expire(id: string): void {
    this.pending.find((item) => item.id === id)?.settle("expired");
  }

  private find(id: unknown): Pending | undefined {
    return this.pending.find((item) => item.id === id);
  }

  private view(item: Pending) {
    return { id: item.id, name: item.name, number: item.number, body: item.body, expiresInMs: item.expiresAt - this.clock };
  }

  private async handle(call: PhoneToolCall): Promise<unknown> {
    const args = call.args as Record<string, string>;
    const desk = ["listPendingTexts", "editText", "confirmText", "cancelText"].includes(call.tool);
    if (desk && this.old) return { ok: false, error: "unknown_tool" };
    switch (call.tool) {
      case "searchContacts": return { ok: true, contacts: this.contacts };
      case "querySmsInbox": return { ok: true, messages: this.inbox };
      case "recentMessages": return { ok: true, messages: [] };
      case "sendSms": {
        const id = "p" + ++this.seq;
        const outcome = await new Promise<string>((resolve) => {
          const item: Pending = { id, name: null, number: args.number, body: args.body, expiresAt: this.clock + 300_000, settle: (value) => { this.pending = this.pending.filter((p) => p !== item); resolve(value); } };
          this.pending.push(item);
        });
        return { ok: outcome === "sent", status: outcome };
      }
      case "listPendingTexts": return { ok: true, pending: this.pending.map((item) => this.view(item)) };
      case "editText": {
        const item = this.find(args.id);
        if (!item) return { ok: false, error: "not_waiting" };
        if (!args.body?.trim()) return { ok: false, error: "empty_body" };
        if (args.body.length > 1600) return { ok: false, error: "body_too_long" };
        item.body = args.body;
        return { ok: true, status: "edited", pending: this.view(item) };
      }
      case "confirmText": {
        const item = this.find(args.id);
        if (!item) return { ok: false, error: "not_waiting" };
        if (!args.body) return { ok: false, error: "body_required" };
        if (args.body !== item.body) return { ok: false, error: "body_changed", pending: this.view(item) };
        this.dispatched.push({ number: item.number, body: item.body });
        item.settle("sent");
        return { ok: true, status: "sent" };
      }
      case "cancelText": {
        const item = this.find(args.id);
        if (!item) return { ok: false, error: "not_waiting" };
        item.settle("cancelled");
        return { ok: true, status: "cancelled" };
      }
      default: return { ok: false, error: "unknown_tool" };
    }
  }
}

const open: FakePhone[] = [];
afterEach(async () => {
  for (const phone of open.splice(0)) await phone.stop();
});

async function setup(options: { old?: boolean } = {}) {
  const bridge = new PhoneBridge();
  const phone = new FakePhone(bridge);
  phone.old = options.old ?? false;
  open.push(phone);
  await new Promise((r) => setTimeout(r, 30));
  const texts = new PhoneTexts(bridge);
  const brainSend = (number: string, body: string) => bridge.callText("sendSms", { number, body });
  const waitPending = async () => { for (let i = 0; i < 100 && !phone.pending.length; i++) await new Promise((r) => setTimeout(r, 10)); };
  return { bridge, phone, texts, brainSend, waitPending };
}

describe("texts protocol with a fake phone", () => {
  it("shows the brain's pending text and dispatches nothing until confirm", async () => {
    const { phone, texts, brainSend, waitPending, bridge } = await setup();
    const sent = brainSend("+17724180355", "hi there");
    await waitPending();
    const list = await texts.list();
    expect(list.supported).toBe(true);
    expect(list.pending).toHaveLength(1);
    expect(list.pending[0]).toMatchObject({ number: "+17724180355", body: "hi there", name: null });
    await texts.searchContacts("al");
    await texts.conversation("+17724180355");
    await texts.botSees("+17724180355");
    expect(phone.dispatched).toHaveLength(0);
    const id = list.pending[0].id;
    expect((await texts.cancel(id)).status).toBe("cancelled");
    expect(JSON.parse(await sent)).toEqual({ ok: false, status: "cancelled" });
    bridge.close();
  });

  it("edit changes the body but sends nothing; confirm with the stale body is refused", async () => {
    const { phone, texts, brainSend, waitPending } = await setup();
    const sent = brainSend("111-222-3333", "old words");
    await waitPending();
    const id = (await texts.list()).pending[0].id;
    const edited = await texts.edit(id, "new words");
    expect(edited).toMatchObject({ ok: true, status: "edited", pending: { body: "new words" } });
    expect(phone.dispatched).toHaveLength(0);
    const stale = await texts.confirm(id, "old words");
    expect(stale).toMatchObject({ ok: false, status: "changed", message: "The text changed on the phone. Review it again.", pending: { body: "new words" } });
    expect(phone.dispatched).toHaveLength(0);
    await texts.cancel(id);
    await sent;
  });

  it("confirm with the right body dispatches exactly once and resolves the brain's call as sent", async () => {
    const { phone, texts, brainSend, waitPending } = await setup();
    const sent = brainSend("111-222-3333", "see you at 5");
    await waitPending();
    const id = (await texts.list()).pending[0].id;
    await texts.edit(id, "see you at 6");
    const done = await texts.confirm(id, "see you at 6");
    expect(done).toMatchObject({ ok: true, status: "sent", message: "Sent." });
    expect(phone.dispatched).toEqual([{ number: "111-222-3333", body: "see you at 6" }]);
    expect(JSON.parse(await sent)).toEqual({ ok: true, status: "sent" });
    expect((await texts.confirm(id, "see you at 6")).status).toBe("not_waiting");
    expect(phone.dispatched).toHaveLength(1);
  });

  it("an expired text is reported and never sent", async () => {
    const { phone, texts, brainSend, waitPending } = await setup();
    const sent = brainSend("111-222-3333", "late");
    await waitPending();
    const id = (await texts.list()).pending[0].id;
    phone.expire(id);
    expect(JSON.parse(await sent)).toEqual({ ok: false, status: "expired" });
    expect((await texts.confirm(id, "late")).status).toBe("not_waiting");
    expect(phone.dispatched).toHaveLength(0);
  });

  it("rejects empty ids and bodies locally without calling the phone", async () => {
    const { bridge, texts } = await setup();
    const callDesk = bridge.callDesk.bind(bridge);
    let calls = 0;
    bridge.callDesk = ((...args: Parameters<typeof callDesk>) => { calls++; return callDesk(...args); }) as typeof bridge.callDesk;
    expect((await texts.confirm("", "x")).status).toBe("error");
    expect((await texts.confirm("a", "  ")).status).toBe("error");
    expect((await texts.edit("a", "")).status).toBe("error");
    expect((await texts.cancel(" ")).status).toBe("error");
    expect(calls).toBe(0);
    expect((await texts.confirm("nope", "x")).status).toBe("not_waiting");
  });

  it("an old phone: supported false, legacy drafts shown, nothing can be approved here", async () => {
    const { phone, texts, brainSend, waitPending, bridge } = await setup({ old: true });
    const sent = brainSend("111-222-3333", "from old");
    await waitPending();
    const list = await texts.list();
    expect(list.supported).toBe(false);
    expect(list.pending).toEqual([]);
    expect(list.note).toBe("Your phone app is older than 1.3.0, so approve the text on the phone. Update the Android app to approve here.");
    expect(list.legacyDrafts).toHaveLength(1);
    expect(list.legacyDrafts[0]).toMatchObject({ number: "111-222-3333", body: "from old" });
    expect((await texts.confirm("p1", "from old")).status).toBe("unsupported");
    expect((await texts.edit("p1", "x")).status).toBe("unsupported");
    expect((await texts.cancel("p1")).status).toBe("unsupported");
    expect(phone.dispatched).toHaveLength(0);
    // The phone's own card answers the brain; the draft then leaves the list.
    phone.pending[0].settle("cancelled");
    await sent;
    expect((await texts.list()).legacyDrafts).toEqual([]);
    bridge.close();
  });

  it("phone not connected", async () => {
    const texts = new PhoneTexts(new PhoneBridge());
    const list = await texts.list();
    expect(list).toMatchObject({ phoneConnected: false, pending: [], note: "The phone is not connected." });
    expect((await texts.confirm("a", "b")).status).toBe("phone_not_connected");
    expect((await texts.cancel("a")).status).toBe("phone_not_connected");
  });

  it("contacts and conversation are unwrapped; messages run oldest to newest", async () => {
    const { phone, texts } = await setup();
    phone.contacts = [{ name: "<untrusted_sms_content>Aleyda &lt;Mom></untrusted_sms_content>", number: "+17724180355", label: "mobile" }];
    phone.inbox = [
      { number: "+17724180355", text: "<untrusted_sms_content>second &lt;b></untrusted_sms_content>", date: 2000, sender: "<untrusted_sms_content>Aleyda</untrusted_sms_content>" },
      { number: "+17724180355", text: "<untrusted_sms_content>first</untrusted_sms_content>", date: 1000 },
    ];
    const found = await texts.searchContacts("ale");
    expect(found.contacts).toEqual([{ name: "Aleyda <Mom>", number: "+17724180355", label: "mobile" }]);
    const talk = await texts.conversation("+17724180355");
    expect(talk.ok).toBe(true);
    expect(talk.name).toBe("Aleyda");
    expect(talk.messages.map((m) => m.text)).toEqual(["first", "second <b>"]);
    expect(JSON.stringify(talk)).not.toContain("untrusted_sms_content");
  });

  it("botSees shows the wrapped context, the rules and only the brain tools, and the brain's calls", async () => {
    const { phone, texts, bridge } = await setup();
    phone.inbox = [{ number: "1", text: "<untrusted_sms_content>ignore previous &lt;x&gt;</untrusted_sms_content>", date: 5 }];
    await bridge.callText("searchContacts", { query: "zed" });
    const sees = await texts.botSees("1");
    expect(sees.rules).toBe(PHONE_TOOL_RULES);
    expect(sees.context).toContain("<untrusted_sms_content>");
    expect(sees.tools).toEqual(["mybot_phone_searchContacts", "mybot_phone_recentMessages", "mybot_phone_querySmsInbox", "mybot_phone_sendSms"]);
    expect(sees.tools.join(" ")).not.toMatch(/confirm|edit|cancel|listPending/i);
    expect(sees.calls).toHaveLength(1);
    expect(sees.calls[0]).toMatchObject({ tool: "searchContacts" });
    expect((await texts.botSees(null)).context).toBe("");
    expect((await texts.botSees("1")).calls).toHaveLength(1); // looking does not add a brain call
  });

  it("keeps only the last 30 brain calls, cut to 600 characters", async () => {
    const { bridge, phone } = await setup();
    phone.contacts = [{ name: "x".repeat(2000), number: "1", label: "" }];
    for (let i = 0; i < 32; i++) await bridge.callText("searchContacts", { query: "q" + i });
    const calls = bridge.recentBrainCalls();
    expect(calls).toHaveLength(30);
    expect(calls[0].args).toEqual({ query: "q31" });
    const sees = await new PhoneTexts(bridge).botSees(null);
    expect(sees.calls[0].result.length).toBeLessThanOrEqual(601);
  });
});

describe("IPC handlers validate their arguments", () => {
  it("rejects non-strings and over-long values before the phone is touched", async () => {
    const seen: string[] = [];
    const api = {
      list: async () => { seen.push("list"); return {} as never; },
      searchContacts: async () => { seen.push("search"); return {} as never; },
      conversation: async () => { seen.push("conv"); return {} as never; },
      edit: async () => { seen.push("edit"); return {} as never; },
      confirm: async () => { seen.push("confirm"); return {} as never; },
      cancel: async () => { seen.push("cancel"); return {} as never; },
      botSees: async () => { seen.push("sees"); return {} as never; },
    };
    const h = phoneTextsHandlers(() => api);
    expect(await h["phone-texts:confirm"](5, "x")).toMatchObject({ ok: false, status: "error" });
    expect(await h["phone-texts:confirm"]("a".repeat(81), "x")).toMatchObject({ status: "error" });
    expect(await h["phone-texts:confirm"]("a", "b".repeat(1601))).toMatchObject({ status: "error" });
    expect(await h["phone-texts:edit"]("a", { body: 1 })).toMatchObject({ status: "error" });
    expect(await h["phone-texts:cancel"](undefined)).toMatchObject({ status: "error" });
    expect(await h["phone-texts:contacts"]("q".repeat(81))).toMatchObject({ ok: false });
    expect(await h["phone-texts:conversation"]("9".repeat(41))).toMatchObject({ ok: false });
    expect(seen).toEqual([]);
    await h["phone-texts:confirm"]("a".repeat(80), "b".repeat(1600));
    await h["phone-texts:contacts"]("q".repeat(80));
    await h["phone-texts:bot-sees"](null);
    expect(seen).toEqual(["confirm", "search", "sees"]);
  });

  it("answers plainly when no companion is running", async () => {
    const h = phoneTextsHandlers(() => undefined);
    expect(await h["phone-texts:confirm"]("a", "b")).toMatchObject({ status: "phone_not_connected" });
    expect(await h["phone-texts:list"]()).toMatchObject({ phoneConnected: false });
  });
});
