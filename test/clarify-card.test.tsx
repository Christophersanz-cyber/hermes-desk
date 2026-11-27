// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { QuestionCard } from "../src/renderer/components/QuestionCard";
import type { DeskApi } from "../src/shared/api";
import type { DeskMessage } from "../src/shared/types";

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function message(clarify: boolean): DeskMessage {
  return {
    id: "front-desk:req:q",
    role: clarify ? "assistant" : "approval",
    text: "What should I call you?",
    createdAt: "2026-11-27T00:00:00.000Z",
    parentId: null,
    attachments: [],
    reactions: [],
    question: { prompt: "What should I call you?", options: [], picked: "" },
    clarify: clarify ? { state: "pending", answer: "", questions: [{ qid: "q0", question: "What should I call you?", choices: [] }] } : undefined,
    approvalState: clarify ? undefined : "pending",
  };
}

describe("clarify question card", () => {
  it("asks for a typed answer instead of Once or Deny", async () => {
    const sent: Record<string, string>[] = [];
    window.hermesDesk = {
      answerClarify: async (_id, answers) => {
        sent.push(answers);
        return true;
      },
      pickQuestion: async () => undefined,
    } as DeskApi;
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(createElement(QuestionCard, { slug: "front-desk", message: message(true) }));
    });
    expect(host.textContent).toContain("What should I call you?");
    expect(host.textContent).not.toContain("Once");
    expect(host.textContent).not.toContain("Deny");
    const input = host.querySelector("input");
    expect(input).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Zed");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(sent).toEqual([{ q0: "Zed" }]);
  });
});
