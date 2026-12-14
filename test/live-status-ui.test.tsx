// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { LiveStatus, WorkedStamp } from "../src/renderer/components/LiveStatus";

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
    expect(desk).toContain("<LiveStatus text={statusLine} startedAt={workStart} color={botColor(bot.slug, bot.color)} />");
    expect(desk).toContain('if (event.type === "activity") setStatusLine(event.text);');
    const group = readFileSync("src/renderer/components/GroupThread.tsx", "utf8");
    expect(group).toContain("<LiveStatus text={live} startedAt={workStart} />");
  });
});

describe("desktop thinking timer", () => {
  function render(node: React.ReactNode) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => { root?.render(node); });
    return host;
  }

  it("counts m:ss from the real start beside the line, and nothing before a start is known", () => {
    const start = "2026-11-29T17:00:00.000Z";
    const host = render(<LiveStatus text="Running: npm test…" startedAt={start} now={Date.parse(start) + 34_000} />);
    expect(host.querySelector("[data-testid=live-elapsed]")?.textContent).toBe("0:34");
    expect(host.querySelector("[data-testid=live-elapsed]")?.getAttribute("aria-hidden")).toBe("true");
    act(() => { root?.render(<LiveStatus text="Running: npm test…" startedAt={start} now={Date.parse(start) + 72_000} />); });
    expect(host.querySelector("[data-testid=live-elapsed]")?.textContent).toBe("1:12");
    act(() => { root?.render(<LiveStatus text="" startedAt={null} />); });
    expect(host.querySelector("[data-testid=live-elapsed]")).toBeNull();
  });

  it("ticks every second on its own", async () => {
    const host = render(<LiveStatus text="" startedAt={new Date(Date.now() - 5_000).toISOString()} />);
    const before = host.querySelector("[data-testid=live-elapsed]")?.textContent;
    expect(before).toMatch(/^0:0[56]$/);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1_100)); });
    expect(host.querySelector("[data-testid=live-elapsed]")?.textContent).not.toBe(before);
  });

  it("stamps a finished reply with Worked for, only from saved timestamps", () => {
    const host = render(<WorkedStamp worked={{ startedAt: "2026-11-29T17:00:00.000Z", finishedAt: "2026-11-29T17:01:12.000Z" }} />);
    expect(host.querySelector("[data-testid=worked-stamp]")?.textContent).toBe("Worked for 1m 12s");
    act(() => { root?.render(<WorkedStamp worked={undefined} />); });
    expect(host.querySelector("[data-testid=worked-stamp]")).toBeNull();
    const desk = readFileSync("src/renderer/components/DeskScreen.tsx", "utf8");
    expect(desk).toContain("<WorkedStamp worked={message.worked} />");
    const group = readFileSync("src/renderer/components/GroupThread.tsx", "utf8");
    expect(group).toContain("WorkedStamp");
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).toMatch(/\.worked-stamp \{/);
    expect(css).toMatch(/\.live-status \.elapsed \{[^}]*tabular-nums/);
  });
});
