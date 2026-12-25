import { describe, expect, it, vi } from "vitest";
import {
  clampLeftRailWidth,
  clampRightRailWidth,
  clampRailsForViewport,
  cleanRightRailOrder,
  LEFT_RAIL_MAX_PX,
  LEFT_RAIL_MIN_PX,
} from "../src/shared/rail-layout";
import { parseHaloWorkspaceReply, actionNeedsConfirm } from "../src/shared/halo-workspace";
import { ElevationService } from "../src/elevation/service";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { memoryCipher } from "../src/hermes/secret-box";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

describe("v0.16.1 rail layout", () => {
  it("clamps and persists left/right rail widths within bounds", () => {
    expect(clampLeftRailWidth(100)).toBe(LEFT_RAIL_MIN_PX);
    expect(clampLeftRailWidth(156)).toBe(156);
    expect(clampLeftRailWidth(999)).toBe(LEFT_RAIL_MAX_PX);
    expect(clampRightRailWidth(200)).toBe(240);
    const clamped = clampRailsForViewport(900, 300, 400, true);
    expect(clamped.left + clamped.right).toBeLessThanOrEqual(900 - 360);
  });

  it("keeps a stable default right-rail section order", () => {
    expect(cleanRightRailOrder(["mail", "calendar"])).toEqual(["mail", "calendar", "tasks", "notifications"]);
  });
});

describe("Halo workspace actions", () => {
  it("parses halo-actions blocks and flags writes for confirmation", () => {
    const body = "Done.\n\n```halo-actions\n[{\"type\":\"navigate\",\"tab\":\"checklists\",\"engagementId\":\"e1\"}]\n```";
    const parsed = parseHaloWorkspaceReply(body);
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.text).toBe("Done.");
    expect(actionNeedsConfirm({ type: "update_engagement_stage", engagementId: "e1", stage: "LOI" })).toBe(true);
    expect(actionNeedsConfirm({ type: "navigate", tab: "command-center" })).toBe(false);
  });
});

describe("elevation MFA flow", () => {
  it("requires TOTP before persisting an aal2 session", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elevation-mfa-"));
    let aalLevel: "aal1" | "aal2" = "aal1";
    const client = {
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({ data: { session: { access_token: "a", refresh_token: "r", user: { id: "u" } } }, error: null }),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockImplementation(async () => ({ data: { currentLevel: aalLevel, nextLevel: "aal2" } })),
          listFactors: vi.fn().mockResolvedValue({ data: { totp: [{ id: "factor-1", status: "verified" }] } }),
          challengeAndVerify: vi.fn().mockImplementation(async () => {
            aalLevel = "aal2";
            return { data: {}, error: null };
          }),
        },
        getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "a2", refresh_token: "r2", user: { id: "u", email: "a@test.com" } } } }),
        signOut: vi.fn().mockResolvedValue({}),
        setSession: vi.fn().mockResolvedValue({ error: null }),
      },
    };
    const service = new ElevationService(
      dir,
      memoryCipher(),
      () => ({ ...defaultElevationWorkspaceConfig(), supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "anon" }),
      {
        pickFiles: async () => [],
        pickFinancialFiles: async () => [],
        readFile: async () => Buffer.from(""),
        gdriveToken: async () => null,
        gdriveSearch: async () => [],
        gdriveDownload: async () => null,
        printHtmlToPdf: async () => undefined,
      },
    );
    (service as unknown as { buildClient: () => typeof client }).buildClient = () => client;
    (service as unknown as { client: typeof client }).client = client;
    (service as unknown as { resolveWorkspaceLink: (id: string) => Promise<string | null> }).resolveWorkspaceLink = async () => "ws-1";
    const signIn = await service.signIn("a@test.com", "secret");
    expect(signIn.ok && signIn.mfaRequired).toBe(true);
    if (signIn.ok && signIn.mfaRequired) expect(signIn.factorId).toBe("factor-1");
    const verify = await service.verifyMfa("123456", "factor-1");
    expect(verify.ok).toBe(true);
    const status = await service.authStatus();
    expect(status.signedIn).toBe(true);
    expect(client.auth.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: "factor-1", code: "123456" });
    rmSync(dir, { recursive: true, force: true });
  });
});