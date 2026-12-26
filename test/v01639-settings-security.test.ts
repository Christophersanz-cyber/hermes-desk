import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchWorkspaceSettings, postWorkspaceSettings } from "../src/elevation/workspace-settings";
import { parseWorkspaceSettings } from "../src/shared/workspace-settings";

const fixturePath = path.resolve(__dirname, "fixtures/v01639-settings-handlers.json");
const roots = [
  process.env.ELEVATE_OS_ROOT,
  "/tmp/elevate-os",
  path.resolve(__dirname, "../../Elevate-OS"),
  "/agent/repos/Elevate-OS",
].filter((value): value is string => Boolean(value));

function elevateRoot(): string | null {
  for (const root of roots) {
    if (existsSync(path.join(root, "lib/desktop/settings.ts")) && existsSync(path.join(root, "tests/unit/desktop-settings-export.test.ts"))) return root;
  }
  return null;
}

function loadHandlerPayload(): unknown {
  const recorded = JSON.parse(readFileSync(fixturePath, "utf8")) as unknown;
  const root = elevateRoot();
  if (!root) return recorded;
  const dir = mkdtempSync(path.join(os.tmpdir(), "workspace-settings-"));
  const exported = path.join(dir, "handlers.json");
  execFileSync("npx", ["vitest", "run", "tests/unit/desktop-settings-export.test.ts"], {
    cwd: root,
    env: { ...process.env, ELEVATE_SETTINGS_EXPORT: exported },
    stdio: "pipe",
  });
  return JSON.parse(readFileSync(exported, "utf8")) as unknown;
}

describe("v0.16.39 settings and security", () => {
  it("parses workspace settings from the web handler", async () => {
    const payload = loadHandlerPayload();
    const parsed = parseWorkspaceSettings(payload);
    expect(parsed?.devices[0]?.name).toBe("Example office laptop");
    expect(parsed?.memories[0]?.body).toContain("Acme HVAC");
    expect(parsed?.catalog.items.length).toBeGreaterThan(0);
    expect(parsed?.routing.map((row) => row.task)).toEqual(["extraction", "spreads", "halo_analysis"]);
    const fetchImpl = (async () => Response.json(payload)) as typeof fetch;
    const loaded = await fetchWorkspaceSettings({ token: "token", fetchImpl, origin: "https://elevate.test" });
    const saved = await postWorkspaceSettings({ token: "token", body: { action: "device", name: "Example office laptop" }, fetchImpl, origin: "https://elevate.test" });
    expect(loaded.ok && loaded.data.credit.length).toBeGreaterThan(0);
    expect(saved.ok && saved.data.layouts.length).toBeGreaterThan(0);
  });

  it("puts workspace admin and security in Elevation HFC settings", () => {
    const pane = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationWorkspaceSettings.tsx"), "utf8");
    const rail = readFileSync(path.resolve(__dirname, "../src/renderer/components/LeftRailFooter.tsx"), "utf8");
    expect(pane).toContain("Credit policy");
    expect(pane).toContain("Master checklist");
    expect(pane).toContain("Add authenticator");
    expect(pane).toContain("Change password");
    expect(pane).toContain("Send password reset");
    expect(rail).not.toContain("rail-connectors-btn");
  });
});
