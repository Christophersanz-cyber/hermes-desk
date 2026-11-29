// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { LiveStatus } from "../src/renderer/components/LiveStatus";

let root: Root | null = null;
afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  document.body.innerHTML = "";
});

function mount(text: string | null) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root?.render(<LiveStatus text={text} />); });
  return host;
}

describe("desktop live status line", () => {
  it("shows the real step, or Thinking… when there is none", () => {
    expect(mount("Reading config.yaml…").querySelector("[data-testid=live-status]")?.textContent).toBe("Reading config.yaml…");
    act(() => { root?.unmount(); });
    root = null;
    const host = mount("");
    const line = host.querySelector("[data-testid=live-status]");
    expect(line?.textContent).toBe("Thinking…");
    expect(line?.className).toBe("shimmer-text");
    expect(host.querySelector("[role=status]")?.getAttribute("aria-live")).toBe("polite");
  });

  it("sweeps a theme-coloured gradient left to right and stops for reduced motion", () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).toMatch(/\.shimmer-text \{[^}]*background-clip: text/);
    expect(css).toMatch(/\.shimmer-text \{[^}]*var\(--text-soft\)[^}]*var\(--text\)/);
    expect(css).toMatch(/\.shimmer-text \{[^}]*animation: shimmer-sweep 1\.8s linear infinite/);
    expect(css).toContain("@keyframes shimmer-sweep { from { background-position: 100% 0; } to { background-position: 0% 0; } }");
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*\.shimmer-text \{ animation: none/);
  });

  it("is wired into the desk chat and group chats from activity events", () => {
    const desk = readFileSync("src/renderer/components/DeskScreen.tsx", "utf8");
    expect(desk).toContain("<LiveStatus text={statusLine} />");
    expect(desk).toContain('if (event.type === "activity") setStatusLine(event.text);');
    const group = readFileSync("src/renderer/components/GroupThread.tsx", "utf8");
    expect(group).toContain("<LiveStatus text={live} />");
  });
});
