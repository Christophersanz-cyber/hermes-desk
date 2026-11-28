// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { DeskApi } from "../src/shared/api";
import { NO_TOKEN_DETAIL, UNPACKAGED_DETAIL, blankUpdate } from "../src/shared/updates";
import { AvatarFace } from "../src/renderer/components/AvatarFace";
import { UpdatePanel } from "../src/renderer/components/UpdatePanel";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

describe("update and avatar surfaces", () => {
  it("shows the missing-token sentence and does not keep a typed token", async () => {
    const saved: string[] = [];
    await render(
      <UpdatePanel
        view={blankUpdate("0.6.1", false, true, false)}
        onCheck={() => undefined}
        onInstall={() => undefined}
        onSaveToken={(secret) => saved.push(secret)}
      />,
    );
    expect(document.body.textContent).toContain(NO_TOKEN_DETAIL);
    expect(document.body.textContent).not.toContain("Restart to update");
    const input = document.querySelector<HTMLInputElement>('[aria-label="Connect GitHub for updates"]');
    expect(input?.value).toBe("");
    await act(async () => {
      const button = [...document.querySelectorAll("button")].find((node) => node.textContent === "Save token");
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(saved).toEqual([]);
    await act(async () => {
      const field = document.querySelector<HTMLInputElement>('[aria-label="Connect GitHub for updates"]');
      if (!field) throw new Error("missing token field");
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      set?.call(field, "ghp_secret_value");
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      const button = [...document.querySelectorAll("button")].find((node) => node.textContent === "Save token");
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(saved).toEqual(["ghp_secret_value"]);
    expect(document.querySelector<HTMLInputElement>('[aria-label="Connect GitHub for updates"]')?.value).toBe("");
  });

  it("shows a truthful Check now result instead of a silent no-op", async () => {
    const checks: number[] = [];
    await render(
      <UpdatePanel
        view={{ ...blankUpdate("0.9.6", true, false, false), phase: "blocked", detail: UNPACKAGED_DETAIL }}
        onCheck={() => { checks.push(1); }}
        onInstall={() => undefined}
        onSaveToken={() => undefined}
      />,
    );
    expect(document.body.textContent).toContain(UNPACKAGED_DETAIL);
    await act(async () => {
      const button = [...document.querySelectorAll("button")].find((node) => node.textContent === "Check now");
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(checks).toEqual([1]);
    expect(document.body.textContent).not.toContain("You're up to date.");
  });

  it("shows a saved avatar path as soon as the file can be read", async () => {
    window.hermesDesk = {
      readAvatar: async (relative) => {
        expect(relative).toBe("avatars/account.png");
        return "data:image/png;base64,AAAA";
      },
    } as DeskApi;
    await render(<AvatarFace value="avatars/account.png" name="Christopher" />);
    await act(async () => { await Promise.resolve(); });
    const image = document.querySelector("img");
    expect(image?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(document.body.textContent).not.toContain("avatars/account.png");
  });

  it("shows the picture error instead of dropping it", async () => {
    window.hermesDesk = {
      readAvatar: async () => { throw new Error("That picture could not be read."); },
    } as DeskApi;
    await render(<AvatarFace value="avatars/account.png" name="Christopher" />);
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".avatar")?.getAttribute("title")).toBe("That picture could not be read.");
  });
});
