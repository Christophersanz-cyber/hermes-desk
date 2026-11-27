import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { estimateUsd } from "../lib/cost";
import { readEnv } from "../lib/env";
import { PROVIDER_ORDER, runProviderChain, selectProviders } from "../lib/providers";
import { anthropicStream, baseEnv, openaiStream } from "./helpers";

describe("provider chain", () => {
  it("tries Claude, then Nous, then ChatGPT, then Ollama", () => {
    expect(PROVIDER_ORDER).toEqual(["claude", "nous", "chatgpt", "ollama"]);
    expect(selectProviders({
      anthropicKey: "a",
      nousKey: "b",
      openaiKey: "c",
      laptopOllama: true,
      capReached: false,
    })).toEqual(["claude", "nous", "chatgpt", "ollama"]);
  });

  it("skips providers with no key and ignores an xAI key", () => {
    const env = readEnv({
      ANTHROPIC_API_KEY: "",
      NOUS_API_KEY: "nous",
      OPENAI_API_KEY: "",
      XAI_API_KEY: "should-not-be-read",
    } as NodeJS.ProcessEnv);
    expect(env).not.toHaveProperty("xaiKey");
    expect("XAI_API_KEY" in env).toBe(false);
    expect(selectProviders({
      anthropicKey: env.anthropicKey,
      nousKey: env.nousKey,
      openaiKey: env.openaiKey,
      laptopOllama: false,
      capReached: false,
    })).toEqual(["nous"]);
  });

  it("falls through Claude to Nous and never calls xAI", async () => {
    const calls: string[] = [];
    const events = [];
    for await (const event of runProviderChain({
      env: baseEnv({ anthropicKey: "claude-key", nousKey: "nous-key", openaiKey: "" }),
      system: "Be brief.",
      messages: [{ role: "user", text: "Hello" }],
      requestedModel: null,
      laptopOllama: false,
      capReached: false,
      signal: new AbortController().signal,
      fetchImpl: async (url) => {
        const target = String(url);
        calls.push(target);
        if (target.includes("anthropic.com")) return new Response("no", { status: 503 });
        if (target.includes("nousresearch.com")) return openaiStream("Hello from Nous");
        return new Response("unexpected", { status: 500 });
      },
      onOllama: async function* () { yield { type: "error", text: "Ollama should not run." }; },
    })) {
      events.push(event);
    }
    expect(calls.map((url) => new URL(url).host)).toEqual(["api.anthropic.com", "inference-api.nousresearch.com"]);
    expect(calls.join(" ")).not.toMatch(/x\.ai|api\.x\.ai/i);
    expect(events.some((event) => event.type === "delta" && event.text === "Hello from Nous")).toBe(true);
    expect(events.some((event) => event.type === "done" && event.text === "Hello from Nous")).toBe(true);
  });

  it("does not fall through after Claude has started speaking", async () => {
    const calls: string[] = [];
    const events = [];
    for await (const event of runProviderChain({
      env: baseEnv({ anthropicKey: "claude-key", nousKey: "nous-key" }),
      system: "",
      messages: [{ role: "user", text: "Hello" }],
      requestedModel: "grok-3",
      laptopOllama: true,
      capReached: false,
      signal: new AbortController().signal,
      fetchImpl: async (_url, init) => {
        calls.push(String(init?.body ?? ""));
        return anthropicStream("Partial");
      },
      onOllama: async function* () { yield { type: "delta", text: "local" }; },
    })) {
      events.push(event);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("claude-opus-5-5");
    expect(events.some((event) => event.type === "done" && event.text === "Partial")).toBe(true);
  });

  it("uses the contract's Claude cost estimate", () => {
    expect(estimateUsd("claude", 4000, 600)).toBeCloseTo(0.035, 6);
    expect(estimateUsd("claude", 20_000, 1000)).toBeCloseTo(0.125, 6);
    expect(estimateUsd("ollama", 4000, 600)).toBe(0);
  });

  it("stops paid providers at the cap and can still use Ollama", async () => {
    let fetched = false;
    let model = "";
    const events = [];
    for await (const event of runProviderChain({
      env: baseEnv({ anthropicKey: "claude-key", nousKey: "nous-key", openaiKey: "openai-key" }),
      system: "",
      messages: [{ role: "user", text: "Hello" }],
      requestedModel: null,
      laptopOllama: true,
      capReached: true,
      signal: new AbortController().signal,
      fetchImpl: async () => {
        fetched = true;
        return anthropicStream("nope");
      },
      onOllama: async function* (chosen) {
        model = chosen;
        yield { type: "delta", text: "from the laptop" };
        yield { type: "done", text: "from the laptop" };
      },
    })) {
      events.push(event);
    }
    expect(fetched).toBe(false);
    expect(model).toBe("llama3.2");
    expect(events.map((event) => event.type)).toContain("done");
  });

  it("says Not connected when no provider is configured", async () => {
    const events = [];
    for await (const event of runProviderChain({
      env: baseEnv(),
      system: "",
      messages: [{ role: "user", text: "Hello" }],
      requestedModel: null,
      laptopOllama: false,
      capReached: false,
      signal: new AbortController().signal,
      fetchImpl: fetch,
      onOllama: async function* () { /* unused */ },
    })) events.push(event);
    expect(events).toEqual([{ type: "error", text: "Not connected." }]);
  });

  it("does not name xAI in the app source", () => {
    const files = [
      "lib/providers.ts",
      "lib/env.ts",
      "lib/phone-api.ts",
      "lib/worker-api.ts",
    ];
    for (const file of files) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      expect(text).not.toMatch(/XAI_API_KEY/);
      expect(text).not.toMatch(/api\.x\.ai/);
    }
  });
});
