import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ElevationSessionStore } from "../src/elevation/session-store";
import { memoryCipher } from "../src/hermes/secret-box";

describe("elevation session storage", () => {
  it("encrypts and restores a Supabase session outside Hermes state.db", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elevation-session-"));
    const store = new ElevationSessionStore(dir, memoryCipher());
    store.write({
      access_token: "access",
      refresh_token: "refresh",
      user: { id: "user-1", email: "advisor@elevationhfc.com" },
    });
    const file = path.join(dir, "elevation", "session.bin");
    const raw = readFileSync(file, "utf8");
    expect(raw.includes("access")).toBe(false);
    expect(store.read()?.user.email).toBe("advisor@elevationhfc.com");
    store.clear();
    expect(store.read()).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });
});