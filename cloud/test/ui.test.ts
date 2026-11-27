import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DeskApp } from "../app/desk/desk-app";
import { SignInForm } from "../app/sign-in-form";

describe("web UI", () => {
  it("shows email, Google, and account creation", () => {
    const html = renderToStaticMarkup(createElement(SignInForm));
    expect(html).toContain("Sign in");
    expect(html).toContain("Create account");
    expect(html).toContain("Continue with Google");
    expect(html).toContain("Email");
    expect(html).toContain("Password");
  });

  it("shows chat, connectors, and Link my laptop", () => {
    const html = renderToStaticMarkup(createElement(DeskApp));
    expect(html).toContain("Link my laptop");
    expect(html).toContain("Remove this laptop");
    expect(html).toContain("Sign out");
    expect(html).toContain("Connectors");
    expect(html).toContain("Message");
    expect(html).toContain("Not connected");
  });

  it("uses black and white with a yellow accent", () => {
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    expect(css).toContain("--bg: #000000");
    expect(css).toContain("--ink: #ffffff");
    expect(css).toContain("--accent: #ffe600");
    expect(css).toContain("color: var(--accent-ink)");
    expect(css).not.toMatch(/#6e6e6e|#9e9e9e|#acacac|#888|#777/i);
  });
});
