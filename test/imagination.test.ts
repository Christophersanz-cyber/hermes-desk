import { describe, expect, it } from "vitest";
import { createImaginationHost } from "../src/main/imagination-host";
import { runImagination } from "../src/hermes/imagination-client";
import { assembleRegistry } from "../src/shared/registry";
import { parsePlan, routeRequest } from "../src/shared/planner";
import {
  comfyArguments,
  DEFAULT_IMAGINATION,
  imagineMetadata,
  mediaHubMessage,
} from "../src/shared/imagination";

const settings = { ...DEFAULT_IMAGINATION };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("your imagination", () => {
  it("keeps the ComfyUI launch hidden and on one port", () => {
    const args = comfyArguments(settings);
    expect(args).toContain("--lowvram");
    expect(args).toContain("--use-sage-attention");
    expect(args).toContain("fp16_accumulation");
    expect(args).toContain("8188");
    expect(args).not.toContain("--start");
  });

  it("says when the media hub drive is missing", () => {
    expect(mediaHubMessage("J:\\My Drive\\Comfyui Media Hub", () => false)).toContain("J: is not mounted");
    expect(mediaHubMessage("J:\\My Drive\\Comfyui Media Hub", () => true)).toBe("");
  });

  it("does not start a second ComfyUI when the port is open", async () => {
    const spawned: string[] = [];
    const host = createImaginationHost(
      () => settings,
      async (url) => {
        if (url.includes(":8188")) return new Response("ok");
        if (url.includes("/api/queue")) return json({ queue_running: [], queue_pending: [] });
        if (url.includes("/api/progress")) return json({});
        if (url.includes(":7860")) return new Response("ok");
        throw new Error(url);
      },
      ((exe: string) => {
        spawned.push(exe);
        return { stdout: null, stderr: null, killed: false, kill() { return true; }, on() { return this; } };
      }) as never,
    );
    const status = await host.start();
    expect(spawned).toEqual([]);
    expect(status.logs.join("\n")).toContain("did not start a second");
    expect(status.driveMessage).toContain("J: is not mounted");
  });

  it("refuses to stop while a job is running", async () => {
    const host = createImaginationHost(() => settings, async (url) => {
      if (url.includes("/api/queue")) return json({ queue_running: [{}], queue_pending: [] });
      if (url.includes("/api/progress")) return json({ prompt_id: "job-1", pct: 40 });
      if (url.includes(":7860")) return new Response("ok");
      throw new Error("down");
    });
    const status = await host.stop();
    expect(status.busy).toBe(true);
    expect(status.logs.join("\n")).toContain("A job is running");
  });

  it("returns job metadata and keeps the prompt on this computer", async () => {
    const prompt = "a red bicycle by the river";
    const seen: string[] = [];
    const result = await runImagination({
      settings,
      action: "generate",
      input: prompt,
      delayMs: 0,
      fetchImpl: async (url, init) => {
        seen.push(`${init?.method || "GET"} ${url} ${init?.body || ""}`);
        if (url.endsWith("/api/generate")) return json({ ok: true, prompt_id: "job-1", graph: { secret: prompt }, prompt });
        if (url.endsWith("/api/progress")) return json({ prompt_id: "job-1", pct: 100 });
        if (url.endsWith("/api/queue")) return json({ queue_running: [], queue_pending: [] });
        if (url.endsWith("/api/library")) return json({ gallery: [{ filename: "bike.png", prompt }] });
        throw new Error(url);
      },
    });
    expect(result).toBe(imagineMetadata({ status: "done", promptId: "job-1", pct: 100, file: "bike.png" }));
    expect(result).not.toContain(prompt);
    expect(result).not.toContain("graph");
    expect(seen.some((line) => line.includes("http://127.0.0.1:7860/api/generate") && line.includes(prompt))).toBe(true);
    expect(seen.every((line) => line.includes("127.0.0.1:7860"))).toBe(true);
    const body = seen.find((line) => line.includes("/api/generate")) || "";
    expect(body).not.toContain("\"nsfw\":true");
  });

  it("does not interrupt unless the step was approved", async () => {
    let called = false;
    const result = await runImagination({
      settings,
      action: "interrupt",
      input: "stop the job",
      fetchImpl: async () => {
        called = true;
        return json({});
      },
    });
    expect(result).toContain("Denied");
    expect(called).toBe(false);
  });

  it("sends a film job to Tasks and keeps an interrupt waiting for approval", () => {
    const tools = assembleRegistry({});
    const film = routeRequest("Make a film clip in Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    const picture = routeRequest("Generate an image in Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    const stop = routeRequest("Interrupt Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    expect(film).toMatchObject({ action: "film", background: true, risky: false });
    expect(picture).toMatchObject({ action: "generate", background: false, risky: false });
    expect(stop).toMatchObject({ action: "interrupt", background: false, risk: "delete", risky: true });
    const parsed = parsePlan(JSON.stringify({ steps: [{ tool: "imagine", action: "clear", input: "clear the queue" }] }), tools);
    expect(parsed?.steps[0]).toMatchObject({ risk: "delete", risky: true, background: false });
  });
});
