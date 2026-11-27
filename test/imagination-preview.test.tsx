// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { previewImaginationFile } from "../src/main/imagination-preview";
import { ImagineProgress } from "../src/renderer/components/DeskScreen";
import type { DeskApi } from "../src/shared/api";
import { imaginationViewUrl } from "../src/shared/imagination";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function render(node: ReactNode) {
  document.body.innerHTML = `<div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

describe("imagination pictures", () => {
  it("loads the preview from the configured port as a data URL", async () => {
    expect(imaginationViewUrl(7871, "shot.png")).toBe("http://127.0.0.1:7871/api/view?filename=shot.png");
    expect(imaginationViewUrl(7871, "shot.png")).not.toContain(":7860");
    expect(imaginationViewUrl(7871, "../secret.png")).toBe("");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const seen: string[] = [];
    const data = await previewImaginationFile(7871, "shot.png", async (url) => {
      seen.push(String(url));
      return new Response(png, { status: 200, headers: { "content-type": "image/png" } });
    });
    expect(seen).toEqual(["http://127.0.0.1:7871/api/view?filename=shot.png"]);
    expect(data.startsWith("data:image/png;base64,")).toBe(true);
    const html = readFileSync("src/renderer/index.html", "utf8");
    const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
    const img = policy.split(";").map((part) => part.trim()).find((part) => part.startsWith("img-src")) ?? "";
    expect(img).toBe("img-src 'self' data:");
    expect(img).not.toMatch(/http/);
    const main = readFileSync("src/main/index.ts", "utf8");
    expect(main).toContain("previewImaginationFile(settings.appPort");
    const screen = readFileSync("src/renderer/components/DeskScreen.tsx", "utf8");
    expect(screen).not.toContain("127.0.0.1:7860");
    window.hermesDesk = {
      imaginationPreview: async () => data,
    } as DeskApi;
    const card = "status=done pct=100 file=shot.png";
    await render(<ImagineProgress result={card} preview />);
    const image = document.querySelector(".imagine-preview") as HTMLImageElement;
    expect(image.getAttribute("src")).toBe(data);
    expect(image.getAttribute("src")).not.toContain("7860");
    expect(image.getAttribute("src")?.startsWith("data:image/")).toBe(true);
  });
});
