// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { SignInNotice } from "../src/renderer/components/SignInNotice";
import { signInPrompt } from "../src/shared/fallback";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

describe("signed-out sign-in action", () => {
  it("shows Sign in for a real Claude sign-out and does not render a permission error", async () => {
    const logins: string[] = [];
    window.hermesDesk = {
      subscriptionLogin: async (provider: "claude" | "chatgpt" | "grok") => {
        logins.push(provider);
        return true;
      },
    } as Window["hermesDesk"];
    await render(<SignInNotice text={signInPrompt("claude")} />);
    expect(document.body.textContent).toContain("Claude signed out — Sign in");
    const button = document.querySelector("[aria-label='Sign in to Claude']") as HTMLButtonElement | null;
    expect(button).toBeTruthy();
    expect(button?.type).toBe("button");
    await act(async () => { button?.click(); });
    expect(logins).toEqual(["claude"]);
    await render(<SignInNotice text="Permission prompt timed out. PowerShell is blocked." />);
    expect(document.querySelector("[aria-label='Sign in to Claude']")).toBeNull();
  });
});
