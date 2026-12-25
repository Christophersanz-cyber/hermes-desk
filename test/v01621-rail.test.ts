import { describe, expect, it } from "vitest";
import {
  applyLeftRailDrag,
  collapseLeftRail,
  expandLeftRail,
  LEFT_RAIL_ICON_PX,
  visibleLeftRailWidth,
} from "../src/shared/rail-layout";
import { parseWebOsQuestionThreads } from "../src/shared/web-os-desktop";
import { fetchWebOsQuestions, replyWebOsQuestion } from "../src/elevation/web-os-desktop";

describe("v0.16.21 rail snap and client questions", () => {
  it("snaps a narrow drag to icon-only and restores labels above 170px", () => {
    const collapsed = applyLeftRailDrag({ width: 280, collapsed: false }, -130);
    expect(collapsed.collapsed).toBe(true);
    expect(visibleLeftRailWidth(collapsed)).toBe(LEFT_RAIL_ICON_PX);
    const stillIcons = applyLeftRailDrag(collapsed, 100);
    expect(stillIcons.collapsed).toBe(true);
    const expanded = applyLeftRailDrag(collapsed, 120);
    expect(expanded.collapsed).toBe(false);
    expect(expanded.width).toBeGreaterThan(170);
    expect(expandLeftRail(collapseLeftRail({ width: 240, collapsed: false })).width).toBe(240);
  });

  it("parses workspace question threads and posts an advisor reply", async () => {
    const threads = parseWebOsQuestionThreads({
      ok: true,
      threads: [{
        dealId: "deal-1",
        businessName: "Acme HVAC Services",
        contactName: "Acme Owner LLC",
        clientEmail: "owner@acmehvac.example",
        needsReply: true,
        messages: [{ id: "m1", role: "client", body: "Example question", createdAt: "2026-12-21T16:40:00.000Z" }],
      }],
    });
    expect(threads[0]?.needsReply).toBe(true);
    expect(threads[0]?.messages[0]?.body).toBe("Example question");

    const calls: { url: string; method: string; body: string | null }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), method: String(init?.method ?? "GET"), body: typeof init?.body === "string" ? init.body : null });
      if (String(init?.method) === "POST") {
        return new Response(JSON.stringify({
          ok: true,
          thread: {
            dealId: "deal-1",
            businessName: "Acme HVAC Services",
            needsReply: false,
            messages: [
              { id: "m1", role: "client", body: "Example question" },
              { id: "m2", role: "advisor", body: "Example reply" },
            ],
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ ok: true, threads }), { status: 200, headers: { "content-type": "application/json" } });
    };

    const listed = await fetchWebOsQuestions({ token: "tok-1", fetchImpl });
    const replied = await replyWebOsQuestion({ token: "tok-1", dealId: "deal-1", reply: "Example reply", fetchImpl });
    expect(listed.ok && listed.data[0]?.businessName).toBe("Acme HVAC Services");
    expect(replied.ok && replied.data.thread?.needsReply).toBe(false);
    expect(calls[0]?.url).toBe("https://elevate-web-os.vercel.app/api/desktop/questions");
    expect(calls[1]?.url).toBe("https://elevate-web-os.vercel.app/api/desktop/deals/deal-1/questions");
    expect(calls[1]?.body).toContain("Example reply");
  });
});
