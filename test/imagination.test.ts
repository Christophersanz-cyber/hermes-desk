import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createImaginationHost } from "../src/main/imagination-host";
import { runImagination } from "../src/hermes/imagination-client";
import { assembleRegistry } from "../src/shared/registry";
import { parsePlan, routeRequest } from "../src/shared/planner";
import {
  cleanImagination,
  COMFY_EXTRA_ARGS,
  comfyArguments,
  containerComfyArguments,
  DEFAULT_IMAGINATION,
  imagineJobOptions,
  mediaHubMessage,
} from "../src/shared/imagination";
import { dockerSource } from "../src/hermes/computer";

const settings = { ...DEFAULT_IMAGINATION, runtime: "windows" as const };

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

  it("starts ComfyUI with the memory flags and without SageAttention", () => {
    const plain = containerComfyArguments(8188);
    expect(plain).toContain("0.0.0.0");
    expect(plain).toContain("--port");
    expect(plain).toContain("8188");
    expect(plain).toEqual(expect.arrayContaining([...COMFY_EXTRA_ARGS]));
    expect(plain).toContain("--disable-pinned-memory");
    expect(plain).toContain("--disable-dynamic-vram");
    expect(plain).not.toContain("--use-sage-attention");
    expect(plain).not.toContain("--windows-standalone-build");
    expect(plain.join(" ")).not.toContain("--start");
    expect(cleanImagination({}).runtime).toBe("docker");
    const compose = readFileSync("docker/imagination/docker-compose.yml", "utf8");
    const dockerfile = readFileSync("docker/imagination/Dockerfile", "utf8");
    const entry = readFileSync("docker/imagination/entrypoint.sh", "utf8");
    expect(compose).toContain("127.0.0.1:");
    expect(compose).not.toMatch(/0\.0\.0\.0:\d/);
    expect(compose).toContain("read_only: true");
    expect(compose).toContain("gpus: all");
    expect(dockerfile).not.toContain("your imagination");
    expect(entry).toContain("YI_COMFY_EXTRA_ARGS");
    expect(entry).toContain(COMFY_EXTRA_ARGS.join(" "));
    const launch = entry.slice(entry.indexOf("python ComfyUI/main.py"));
    expect(launch).not.toContain("--use-sage-attention");
    expect(launch).not.toContain("--windows-standalone-build");
    expect(entry).toContain("YI_MEDIA_HUB");
    expect(entry).toContain("YI_DATA_DIR");
    expect(entry).toContain("COMFY_MODELS");
    expect(entry).toContain("YI_HOST");
    expect(entry).not.toContain(".deps-ready");
    expect(entry).toContain("import gguf");
    expect(dockerfile).toContain("s/\\r$//");
    expect(compose).toContain("YI_COMFY_EXTRA_ARGS");
    expect(compose).toContain("--disable-pinned-memory");
    expect(compose).toContain("YI_MEDIA_HUB");
    expect(compose).toContain("custom_nodes");
    expect(compose).not.toContain("mem_limit");
    expect(entry).toContain("--listen 0.0.0.0");
    expect(entry).toContain("PYTHONPATH=\"/opt/mybot");
    expect(dockerfile).toContain("sitecustomize.py");
    expect(execFileSync("python3", ["docker/imagination/test_h3_options.py"], { encoding: "utf8" })).toContain("ok");
  });

  it("moves outputs that were written before Elevate OS opened, and ones that appear later", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "yi-watch-"));
    const staging = path.join(root, "staging");
    const hub = path.join(root, "hub");
    mkdirSync(path.join(staging, "output", "clips"), { recursive: true });
    writeFileSync(path.join(staging, "output", "clips", "early.png"), "early");
    const host = createImaginationHost(
      () => ({ ...DEFAULT_IMAGINATION, runtime: "docker" as const, stagingPath: staging, mediaHub: hub }),
      async () => { throw new Error("down"); },
    );
    host.scanOutputs();
    const landed = async (name: string) => {
      const dest = path.join(hub, "output", name);
      const deadline = Date.now() + 3000;
      while (!existsSync(dest) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return dest;
    };
    expect(readFileSync(await landed(path.join("clips", "early.png")), "utf8")).toBe("early");
    writeFileSync(path.join(staging, "output", "later.png"), "later");
    expect(readFileSync(await landed("later.png"), "utf8")).toBe("later");
    expect(existsSync(path.join(staging, "output", "later.png"))).toBe(false);
    host.closeOutputs();
  });

  it("copies a file that is already in staging once settings are ready", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "yi-start-"));
    const staging = path.join(root, "staging");
    const hub = path.join(root, "hub");
    const logDir = path.join(root, "logs");
    const source = path.join(staging, "output", "startup.png");
    const bytes = "startup-bytes";
    mkdirSync(path.dirname(source), { recursive: true });
    writeFileSync(source, bytes);
    const expectHash = createHash("sha256").update(bytes).digest("hex");
    let ready = false;
    const host = createImaginationHost(
      () => {
        if (!ready) throw new Error("desk is not ready");
        return { ...DEFAULT_IMAGINATION, runtime: "docker" as const, stagingPath: staging, mediaHub: hub };
      },
      async () => { throw new Error("down"); },
      undefined,
      { logDir, sweepMs: 40 },
    );
    expect(() => host.scanOutputs()).not.toThrow();
    const logFile = path.join(logDir, "imagination.log");
    const until = async (done: () => boolean) => {
      const deadline = Date.now() + 3000;
      while (!done() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await until(() => existsSync(logFile));
    expect(readFileSync(logFile, "utf8")).toContain("desk is not ready");
    expect(existsSync(source)).toBe(true);
    ready = true;
    const dest = path.join(hub, "output", "startup.png");
    await until(() => existsSync(dest) && !existsSync(source));
    expect(createHash("sha256").update(readFileSync(dest)).digest("hex")).toBe(expectHash);
    expect(existsSync(source)).toBe(false);
    host.closeOutputs();
  });

  it("says when the media hub drive is missing", () => {
    expect(mediaHubMessage("J:\\My Drive\\Comfyui Media Hub", () => false)).toContain("J: is not mounted");
    expect(mediaHubMessage("J:\\My Drive\\Comfyui Media Hub", () => true)).toBe("");
  });

  it("does not relaunch when the app is already listening", async () => {
    const spawned: string[] = [];
    const host = createImaginationHost(
      () => settings,
      async (url) => {
        if (url.includes(":8188")) return new Response("ok");
        if (url.includes("/api/queue")) return json({ queue_running: [], queue_pending: [] });
        if (url.includes(":7860")) return new Response("ok");
        throw new Error(url);
      },
      ((exe: string) => {
        spawned.push(exe);
        return { stdout: null, stderr: null, killed: false, kill() { return true; }, on() { return this; } };
      }) as never,
      { platform: "win32", exists: () => false },
    );
    const status = await host.start();
    expect(spawned).toEqual([]);
    expect(status.logs.join("\n")).toContain("did not start a second");
    expect(status.driveMessage).toContain("J: is not mounted");
    expect(status.error).toBe("");
  });

  it("refuses to start when the hub drive is missing", async () => {
    const spawned: string[] = [];
    const host = createImaginationHost(
      () => settings,
      async () => { throw new Error("down"); },
      ((exe: string) => {
        spawned.push(exe);
        return { stdout: null, stderr: null, killed: false, kill() { return true; }, on() { return this; } };
      }) as never,
      { platform: "win32", exists: () => false },
    );
    const status = await host.start();
    expect(spawned).toEqual([]);
    expect(status.error).toBe("");
    expect(status.driveMessage).toContain("J: is not mounted");
    expect(status.detail).not.toContain("J:");
    expect(status.logs.join("\n")).not.toContain("is not mounted");
  });

  it("runs start-windows.bat and waits until both ports are up", async () => {
    const spawned: { exe: string; args: string[]; cwd?: string; windowsHide?: boolean; detached?: boolean; hidden?: string }[] = [];
    let ticks = 0;
    const host = createImaginationHost(
      () => settings,
      async (url) => {
        ticks += 1;
        const up = ticks > 4;
        if (!up) throw new Error("down");
        if (url.includes("/api/queue") || url.endsWith("/queue")) return json({ queue_running: [], queue_pending: [] });
        return new Response("ok");
      },
      ((exe: string, args: readonly string[], init?: { cwd?: string; windowsHide?: boolean; detached?: boolean; env?: NodeJS.ProcessEnv }) => {
        spawned.push({ exe, args: [...args], cwd: init?.cwd, windowsHide: init?.windowsHide, detached: init?.detached, hidden: init?.env?.YI_HIDDEN });
        return { stdout: null, stderr: null, killed: false, kill() { return true; }, on() { return this; }, unref() { return undefined; } };
      }) as never,
      {
        platform: "win32",
        exists: (file) => file.endsWith("start-windows.bat") || file.startsWith("J:"),
        timeoutMs: 5_000,
        pollMs: 0,
      },
    );
    const status = await host.start();
    expect(spawned).toEqual([{
      exe: "cmd.exe",
      args: ["/d", "/c", "start-windows.bat"],
      cwd: settings.appPath,
      windowsHide: true,
      detached: true,
      hidden: "1",
    }]);
    expect(status.phase).toBe("idle");
    expect(status.appUp).toBe(true);
    expect(status.comfyUp).toBe(true);
    expect(status.error).toBe("");
    expect(JSON.stringify(spawned)).not.toContain("--start");
  });

  it("says when the bat file does not come up", async () => {
    const host = createImaginationHost(
      () => settings,
      async () => { throw new Error("down"); },
      (() => ({ stdout: null, stderr: null, killed: false, kill() { return true; }, on() { return this; }, unref() { return undefined; } })) as never,
      {
        platform: "win32",
        exists: (file) => file.endsWith("start-windows.bat") || file.startsWith("J:"),
        timeoutMs: 0,
        pollMs: 0,
      },
    );
    const status = await host.start();
    expect(status.error).toBe("Your Imagination did not come up in time.");
    expect(status.phase).toBe("idle");
  });

  it("is not busy from a stale progress snapshot", async () => {
    const host = createImaginationHost(() => settings, async (url) => {
      if (url.includes(":8188")) throw new Error("down");
      if (url.includes("/api/progress")) return json({ prompt_id: "job-1", pct: 40 });
      if (url.includes("/api/queue")) return json({ queue_running: [{}], queue_pending: [] });
      if (url.includes(":7860")) return new Response("ok");
      throw new Error(url);
    });
    const status = await host.status();
    expect(status.busy).toBe(false);
  });

  it("stops through the app when the queue is idle and can force a stuck job", async () => {
    const calls: string[] = [];
    let stopped = false;
    const host = createImaginationHost(() => settings, async (url, init) => {
      calls.push(`${init?.method || "GET"} ${url}`);
      if (url.endsWith("/api/shutdown")) {
        stopped = true;
        return json({ ok: true });
      }
      if (stopped) throw new Error("down");
      if (url.includes("/api/queue") || url.endsWith("/queue")) return json({ queue_running: [], queue_pending: [] });
      return new Response("ok");
    }, undefined, { timeoutMs: 0, pollMs: 0, exists: () => true });
    const idle = await host.stop();
    expect(idle.busy).toBe(false);
    expect(calls.some((line) => line.startsWith("POST ") && line.includes("/api/shutdown"))).toBe(true);
    expect(idle.logs.join("\n")).toContain("Your Imagination stopped.");
    expect(idle.appUp).toBe(false);
    expect(idle.comfyUp).toBe(false);

    let running = true;
    const stuck = createImaginationHost(() => settings, async (url, init) => {
      if (url.endsWith("/api/shutdown")) {
        running = false;
        return json({ ok: true });
      }
      if (!running) throw new Error("down");
      if (url.includes("/api/queue")) return json({ queue_running: [{}], queue_pending: [] });
      if (init?.method === "POST") throw new Error(url);
      return new Response("ok");
    }, undefined, { timeoutMs: 0, pollMs: 0, exists: () => true });
    const held = await stuck.stop();
    expect(held.busy).toBe(true);
    expect(held.error).toBe("A job is running.");
    const forced = await stuck.stop(true);
    expect(forced.appUp).toBe(false);
    expect(forced.logs.join("\n")).toContain("Shutdown was sent.");
  });

  it("keeps three imagination logs", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "yi-log-"));
    const host = createImaginationHost(() => settings, async () => { throw new Error("down"); }, undefined, { logDir: dir, maxLogBytes: 40 });
    host.log("one");
    host.log("two");
    host.log("three");
    host.log("four");
    const names = readdirSync(dir).sort();
    expect(names).toContain("imagination.log");
    expect(names.filter((name) => name.startsWith("imagination.log")).length).toBeLessThanOrEqual(3);
    expect(readFileSync(path.join(dir, "imagination.log"), "utf8")).toContain("four");
  });

  it("starts the docker computer and will not start a second ComfyUI", async () => {
    const docker = { ...DEFAULT_IMAGINATION, runtime: "docker" as const };
    const calls: { args: string[]; app?: string }[] = [];
    let up = false;
    const host = createImaginationHost(
      () => docker,
      async (url) => {
        if (!up) throw new Error("down");
        if (url.includes("/api/queue") || url.endsWith("/queue")) return json({ queue_running: [], queue_pending: [] });
        return new Response("ok");
      },
      undefined,
      {
        composeFile: "/repo/docker/imagination/docker-compose.yml",
        timeoutMs: 5_000,
        pollMs: 0,
        exists: () => false,
        run: async (_file, args, init) => {
          calls.push({ args: [...args], app: init?.env?.YI_APP });
          if (args[0] === "ps") return { code: 0, stdout: up ? "mybot-imagination 127.0.0.1:8188->8188/tcp" : "", stderr: "" };
          if (args[0] === "inspect") return { code: up ? 0 : 1, stdout: up ? "healthy" : "", stderr: "" };
          if (args.includes("up")) {
            up = true;
            return { code: 0, stdout: "", stderr: "" };
          }
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );
    const started = await host.start();
    expect(calls.some((call) => call.args.includes("up") && call.args.includes("-d"))).toBe(true);
    expect(calls.find((call) => call.args.includes("up"))?.app).toBe(dockerSource(docker.appPath));
    expect(started.detail).toBe("Docker computer is healthy.");
    expect(started.driveMessage).toContain("J: is not mounted");
    expect(started.error).toBe("");
    expect(started.logs.join("\n")).not.toContain("is not mounted");
    const again = await host.start();
    expect(again.logs.join("\n")).toContain("did not start a second");
    expect(calls.filter((call) => call.args.includes("up"))).toHaveLength(1);

    let blocked = false;
    const hostComfy = createImaginationHost(
      () => docker,
      async (url) => {
        if (url.includes(":8188")) return new Response("ok");
        if (url.includes("/api/queue")) return json({ queue_running: [], queue_pending: [] });
        throw new Error("down");
      },
      undefined,
      {
        composeFile: "/repo/docker/imagination/docker-compose.yml",
        run: async (_file, args) => {
          if (args.includes("up")) blocked = true;
          if (args[0] === "ps") return { code: 0, stdout: "", stderr: "" };
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );
    const refused = await hostComfy.start();
    expect(blocked).toBe(false);
    expect(refused.error).toContain("already running");
  });

  it("stops the docker computer only when the queue is idle", async () => {
    const docker = { ...DEFAULT_IMAGINATION, runtime: "docker" as const };
    const calls: string[] = [];
    let running = true;
    let stopped = false;
    const host = createImaginationHost(
      () => docker,
      async (url) => {
        if (stopped) throw new Error("down");
        if (url.includes("/api/queue")) return json({ queue_running: running ? [{}] : [], queue_pending: [] });
        return new Response("ok");
      },
      undefined,
      {
        composeFile: "/repo/docker/imagination/docker-compose.yml",
        timeoutMs: 0,
        pollMs: 0,
        exists: () => true,
        run: async (_file, args) => {
          calls.push(args.join(" "));
          if (args.includes("down")) stopped = true;
          if (args[0] === "ps") return { code: 0, stdout: "mybot-imagination", stderr: "" };
          if (args[0] === "inspect") return { code: 0, stdout: "healthy", stderr: "" };
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );
    const held = await host.stop();
    expect(held.busy).toBe(true);
    expect(calls.some((line) => line.includes("down"))).toBe(false);
    running = false;
    const done = await host.stop();
    expect(calls.some((line) => line.includes("down"))).toBe(true);
    expect(done.logs.join("\n")).toContain("Docker computer stopped");
    expect(done.appUp).toBe(false);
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
    expect(imagineJobOptions(prompt)).toEqual({});
    expect(seen.every((line) => line.includes("127.0.0.1:7860"))).toBe(true);
  });

  it("sends steps, width, and height with the job", async () => {
    const seen: string[] = [];
    const input = "Iris at the window steps=8 512x512";
    await runImagination({
      settings,
      action: "generate",
      input,
      delayMs: 0,
      fetchImpl: async (url, init) => {
        seen.push(`${init?.method || "GET"} ${url} ${init?.body || ""}`);
        if (url.endsWith("/api/cast")) return json({ cards: [{ name: "Iris" }] });
        if (url.endsWith("/api/jobs")) return json({ ok: true, id: "job-8", status: "done", output_paths: ["out.png"], progress: 100 });
        if (url.endsWith("/api/jobs/job-8")) return json({ status: "done", output_paths: ["out.png"], progress: 100 });
        throw new Error(url);
      },
    });
    const body = seen.find((line) => line.includes("POST") && line.includes("/api/jobs ")) || "";
    expect(body).toContain("\"steps\":8");
    expect(body).toContain("\"width\":512");
    expect(body).toContain("\"height\":512");
    expect(body).toContain("\"options\":{\"steps\":8,\"width\":512,\"height\":512}");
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
    expect(body).not.toContain("Elevate OS");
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
