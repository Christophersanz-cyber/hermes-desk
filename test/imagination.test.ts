import { describe, expect, it } from "vitest";
import { createImaginationHost } from "../src/main/imagination-host";
import { runImagination } from "../src/hermes/imagination-client";
import { assembleRegistry } from "../src/shared/registry";
import { parsePlan, routeRequest } from "../src/shared/planner";
import {
  comfyArguments,
  DEFAULT_IMAGINATION,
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

  it("polls the job id and returns that job's paths", async () => {
    const prompt = "Iris and Nani by the river";
    const seen: string[] = [];
    const result = await runImagination({
      settings,
      action: "generate",
      input: prompt,
      delayMs: 0,
      fetchImpl: async (url, init) => {
        seen.push(`${init?.method || "GET"} ${url} ${init?.body || ""}`);
        if (url.endsWith("/api/cast")) return json({ cards: [{ name: "Iris", aliases: [] }, { name: "Nani", images: ["secret.png"] }, { name: "Zed" }] });
        if (url.endsWith("/api/jobs")) return json({ ok: true, id: "job-1", status: "queued", prompt_id: "p-1", cast: ["Iris", "Nani"], final_prompt: prompt });
        if (url.endsWith("/api/jobs/job-1")) {
          return json({
            status: "done",
            prompt_id: "p-1",
            output_paths: ["C:\\Out\\bike.png"],
            retry_notes: ["The sampler was retried."],
            retried: true,
            progress: { pct: 100 },
            final_prompt: prompt,
          });
        }
        if (url.endsWith("/api/library")) return json({ gallery: [{ filename: "newest.png", prompt }] });
        throw new Error(url);
      },
    });
    expect(result).toContain("status=done");
    expect(result).toContain("id=job-1");
    expect(result).toContain("file=bike.png");
    expect(result).toContain("paths=C:\\Out\\bike.png");
    expect(result).toContain("cast=Iris,Nani");
    expect(result).toContain("The sampler was retried.");
    expect(result).not.toContain(prompt);
    expect(result).not.toContain("newest.png");
    expect(result).not.toContain("secret.png");
    expect(seen.some((line) => line.includes("/api/generate"))).toBe(false);
    expect(seen.some((line) => line.includes("/api/film/stories"))).toBe(false);
    const body = seen.find((line) => line.includes("POST") && line.includes("/api/jobs ")) || "";
    expect(body).toContain("\"mode\":\"still\"");
    expect(body).toContain(prompt);
    expect(body).toContain("\"cast\":[\"Iris\",\"Nani\"]");
    expect(body).not.toContain("\"nsfw\":true");
    expect(seen.every((line) => line.includes("127.0.0.1:7860"))).toBe(true);
  });

  it("starts a film from clips and does not open a story", async () => {
    const seen: string[] = [];
    await runImagination({
      settings,
      action: "film",
      input: "Iris walks in\nNani looks back",
      delayMs: 0,
      fetchImpl: async (url, init) => {
        seen.push(`${init?.method || "GET"} ${url} ${init?.body || ""}`);
        if (url.endsWith("/api/cast")) return json({ cards: [{ name: "Iris" }, { name: "Nani" }] });
        if (url.endsWith("/api/jobs")) return json({ ok: true, id: "film-1", status: "queued" });
        if (url.endsWith("/api/jobs/film-1")) return json({ status: "done", output_paths: ["D:\\Films\\reel.mp4"], progress: 100 });
        throw new Error(url);
      },
    });
    const body = seen.find((line) => line.includes("POST") && line.includes("/api/jobs ")) || "";
    expect(body).toContain("\"mode\":\"film\"");
    expect(body).toContain("\"clips\":");
    expect(body).not.toContain("My Bot");
    expect(seen.some((line) => line.includes("/api/film/stories"))).toBe(false);
  });

  it("says a missing cast card in plain words", async () => {
    const result = await runImagination({
      settings,
      action: "generate",
      input: "Zed on the beach",
      fetchImpl: async (url) => {
        if (url.endsWith("/api/cast")) return json({ cards: [] });
        if (url.endsWith("/api/jobs")) return json({ error: "No cast card for: Zed" }, 400);
        throw new Error(url);
      },
    });
    expect(result).toContain("No cast card for: Zed");
    expect(result).not.toContain("400");
  });

  it("lists cast names and leaves the pictures out", async () => {
    const result = await runImagination({
      settings,
      action: "cast",
      input: "list the cast",
      fetchImpl: async (url) => {
        if (url.endsWith("/api/cast")) return json({ cards: [{ name: "Iris", images: ["a.png"] }, { name: "Nani", description: "a long note" }] });
        throw new Error(url);
      },
    });
    expect(result).toContain("cast=Iris,Nani");
    expect(result).not.toContain("a.png");
    expect(result).not.toContain("a long note");
  });

  it("stops one job without approval and still asks before clearing the queue", async () => {
    const stopped: string[] = [];
    const interrupt = await runImagination({
      settings,
      action: "interrupt",
      input: "stop the job",
      fetchImpl: async (url, init) => {
        stopped.push(`${init?.method || "GET"} ${url} ${init?.body || ""}`);
        return json({ interrupted: true, queue_kept: true });
      },
    });
    expect(interrupt).toContain("status=interrupted");
    expect(interrupt).toContain("The rest of the queue was kept.");
    expect(stopped.some((line) => line.includes("/api/interrupt"))).toBe(true);
    expect(stopped.some((line) => line.includes("/api/queue/clear"))).toBe(false);
    let cleared = false;
    const denied = await runImagination({
      settings,
      action: "clear",
      input: "clear the queue",
      fetchImpl: async () => {
        cleared = true;
        return json({});
      },
    });
    expect(denied).toContain("Denied");
    expect(cleared).toBe(false);
    const approved = await runImagination({
      settings,
      action: "clear",
      input: "clear the queue",
      approved: true,
      fetchImpl: async (_url, init) => json({ ok: true }, String(init?.body || "").includes("confirm") ? 200 : 400),
    });
    expect(approved).toContain("status=cleared");
  });

  it("sends a film job to Tasks and keeps only a queue clear waiting for approval", () => {
    const tools = assembleRegistry({});
    const film = routeRequest("Make a film clip in Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    const picture = routeRequest("Generate an image in Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    const stop = routeRequest("Interrupt Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    const clear = routeRequest("Clear the queue in Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    const cast = routeRequest("List the cast in Your Imagination", tools).steps.find((step) => step.toolId === "imagine");
    expect(film).toMatchObject({ action: "film", background: true, risky: false });
    expect(picture).toMatchObject({ action: "generate", background: false, risky: false });
    expect(stop).toMatchObject({ action: "interrupt", background: false, risk: null, risky: false });
    expect(clear).toMatchObject({ action: "clear", background: false, risk: "delete", risky: true });
    expect(cast).toMatchObject({ action: "cast", risky: false });
    const parsed = parsePlan(JSON.stringify({ steps: [{ tool: "imagine", action: "clear", input: "clear the queue" }] }), tools);
    expect(parsed?.steps[0]).toMatchObject({ risk: "delete", risky: true, background: false });
    const quiet = parsePlan(JSON.stringify({ steps: [{ tool: "imagine", action: "interrupt", input: "stop job-9" }] }), tools);
    expect(quiet?.steps[0]).toMatchObject({ action: "interrupt", risk: null, risky: false });
  });
});
