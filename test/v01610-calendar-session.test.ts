import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ConnectorVault } from "../src/hermes/connector-store";
import { refreshConnectorAccessToken } from "../src/hermes/connector-token";
import { memoryCipher } from "../src/hermes/secret-box";
import { defaultSettings, loadSettings, patchSettings, saveSettings } from "../src/hermes/settings";
import { fetchDeskCalendarSnapshot, fetchGoogleCalendarResult } from "../src/hermes/desk-brief-calendar";
import { callConnector } from "../src/hermes/connector-api";
import { classifyCalendarHttpFailure } from "../src/shared/desk-calendar";
import { eventOccursOnDay, listEventsForView } from "../src/renderer/components/calendar-rail-utils";
import { emptyProbe } from "../src/shared/registry";
import { ElevationService } from "../src/elevation/service";
import { ElevationSessionStore } from "../src/elevation/session-store";
import { classifyElevationRestoreError } from "../src/elevation/auth-errors";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { monthCalendarWindow } from "../src/shared/desk-calendar-window";

function host() {
  return {
    pickFiles: async () => [],
    pickFinancialFiles: async () => [],
    readFile: async () => Buffer.from(""),
    gdriveToken: async () => null,
    gdriveSearch: async () => [],
    gdriveDownload: async () => null,
    printHtmlToPdf: async () => undefined,
  };
}

function jsonResponse(ok: boolean, status: number, body: unknown) {
  return {
    ok,
    status,
    text: async () => JSON.stringify(body),
  };
}

describe("v0.16.10 calendar sources and connector status", () => {
  it("keeps Outlook events when Google Calendar fails, and names the Google reason", async () => {
    const window = monthCalendarWindow(new Date("2026-12-15T12:00:00.000Z"));
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes("googleapis.com/calendar")) {
        return jsonResponse(false, 403, {
          error: {
            code: 403,
            message: "Google Calendar API has not been used in project 000 before or it is disabled.",
            errors: [{ reason: "accessNotConfigured" }],
            status: "PERMISSION_DENIED",
            details: [{ reason: "SERVICE_DISABLED" }],
          },
        });
      }
      return jsonResponse(true, 200, {
        value: [{
          id: "out-1",
          subject: "Pipeline stand-up",
          start: { dateTime: "2026-12-16T15:00:00.000Z" },
          end: { dateTime: "2026-12-16T15:30:00.000Z" },
        }],
      });
    }) as unknown as typeof fetch;

    const snap = await fetchDeskCalendarSnapshot({
      tokenForConnector: async (id) => (id === "gcalendar" ? "google-token" : "outlook-token"),
      listAccounts: async () => [
        { id: "gcalendar", connectorId: "gcalendar", label: "", identity: "advisor@example.com", status: "connected" },
        { id: "outlook-calendar", connectorId: "outlook-calendar", label: "Work", identity: "advisor@example.com", status: "connected" },
      ],
      tokenForAccount: async (id) => (id === "gcalendar" ? "google-token" : "outlook-token"),
    }, window, fetchImpl);

    expect(snap.events).toHaveLength(1);
    expect(snap.events[0]?.provider).toBe("outlook");
    expect(snap.events[0]?.title).toBe("Pipeline stand-up");
    expect(snap.failures).toHaveLength(1);
    expect(snap.failures[0]?.kind).toBe("api-disabled");
    expect(snap.failures[0]?.message).toMatch(/not turned on for the Google project/i);
    expect(JSON.stringify(snap)).not.toContain("google-token");
    expect(JSON.stringify(snap.failures)).not.toContain("000");
  });

  it("returns events from both calendars and marks Google as the default main source", async () => {
    const window = monthCalendarWindow(new Date("2026-12-15T12:00:00.000Z"));
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes("googleapis.com/calendar")) {
        return jsonResponse(true, 200, {
          items: [{
            id: "g-1",
            summary: "Lender follow-up",
            start: { dateTime: "2026-12-16T14:00:00.000Z" },
            end: { dateTime: "2026-12-16T14:45:00.000Z" },
          }],
        });
      }
      return jsonResponse(true, 200, {
        value: [{
          id: "out-1",
          subject: "Pipeline stand-up",
          start: { dateTime: "2026-12-16T16:00:00.000Z" },
          end: { dateTime: "2026-12-16T16:30:00.000Z" },
        }],
      });
    }) as unknown as typeof fetch;

    const snap = await fetchDeskCalendarSnapshot({
      tokenForConnector: async () => "token",
      listAccounts: async () => [
        { id: "gcalendar", connectorId: "gcalendar", label: "", identity: "advisor@example.com", status: "connected" },
        { id: "outlook-calendar", connectorId: "outlook-calendar", label: "Work", identity: "advisor@example.com", status: "connected" },
      ],
      tokenForAccount: async () => "token",
    }, window, fetchImpl);

    expect(snap.events.map((event) => event.provider)).toEqual(["google", "outlook"]);
    expect(snap.prefs.main).toBe("gcalendar");
    expect(snap.sources.find((source) => source.id === "gcalendar")?.main).toBe(true);
    expect(snap.failures).toEqual([]);

    const hidden = await fetchDeskCalendarSnapshot({
      tokenForConnector: async () => "token",
      listAccounts: async () => [
        { id: "gcalendar", connectorId: "gcalendar", label: "", identity: "advisor@example.com", status: "connected" },
        { id: "outlook-calendar", connectorId: "outlook-calendar", label: "Work", identity: "advisor@example.com", status: "connected" },
      ],
      tokenForAccount: async () => "token",
      prefs: { hidden: ["outlook-calendar"], main: "gcalendar" },
    }, window, fetchImpl);
    expect(hidden.events.map((event) => event.provider)).toEqual(["google"]);
  });

  it("persists calendar source visibility and the main calendar in settings", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "calendar-prefs-"));
    const saved = saveSettings(dir, patchSettings(defaultSettings(), {
      calendarRail: { hidden: ["outlook-calendar"], main: "gcalendar" },
    }));
    expect(saved.calendarRail).toEqual({ hidden: ["outlook-calendar"], main: "gcalendar" });
    expect(loadSettings(dir).calendarRail).toEqual({ hidden: ["outlook-calendar"], main: "gcalendar" });
    rmSync(dir, { recursive: true, force: true });
  });

  it("does not report Connected when the account needs sign-in", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "vault-status-"));
    const vault = new ConnectorVault(dir, memoryCipher());
    vault.saveToken("gcalendar", {
      token: "stored-token",
      refresh: "stored-refresh",
      expiresAt: Date.now() + 60_000,
      tokenEndpoint: "https://oauth2.googleapis.com/token",
      clientId: "client",
    });
    vault.patchAccount("gcalendar", { status: "needs-sign-in", lastError: "Sign in again." });
    const view = vault.views(emptyProbe()).find((item) => item.id === "gcalendar");
    expect(view?.status).toBe("needs-sign-in");
    expect(view?.status).not.toBe("connected");
    rmSync(dir, { recursive: true, force: true });
  });

  it("does not mark an account as needing sign-in after a temporary network failure", async () => {
    const saved = {
      token: "live-token",
      refresh: "live-refresh",
      expiresAt: Date.now() - 1000,
      tokenEndpoint: "https://oauth2.googleapis.com/token",
      clientId: "client",
    };
    const fetchImpl = vi.fn(async () => {
      throw new Error("fetch failed");
    }) as unknown as typeof fetch;
    const result = await refreshConnectorAccessToken(saved, { fetchImpl });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.kind).toBe("transient");
    const denied = await refreshConnectorAccessToken(saved, {
      fetchImpl: vi.fn(async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: "invalid_grant" }),
      })) as unknown as typeof fetch,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.kind).toBe("sign-in");
  });

  it("classifies Google permission and offline failures without using response bodies as UI text", () => {
    expect(classifyCalendarHttpFailure("gcalendar", 403, { error: { errors: [{ reason: "insufficientPermissions" }] } })).toBe("permission");
    expect(classifyCalendarHttpFailure("gcalendar", 503, { error: { message: "backend" } })).toBe("offline");
  });

  it("reads every Google Calendar account instead of skipping when several are connected", async () => {
    const window = monthCalendarWindow(new Date("2026-12-15T12:00:00.000Z"));
    const seenTokens: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenTokens.push(headers.get("authorization") ?? "");
      return jsonResponse(true, 200, {
        items: [{
          id: "g-1",
          summary: "Primary hold",
          start: { dateTime: "2026-12-16T14:00:00.000Z" },
          end: { dateTime: "2026-12-16T14:45:00.000Z" },
        }],
      });
    }) as unknown as typeof fetch;

    const snap = await fetchDeskCalendarSnapshot({
      tokenForConnector: async () => "",
      listAccounts: async () => [
        { id: "gcalendar", connectorId: "gcalendar", label: "Home", identity: "home@example.com", status: "connected" },
        { id: "gcalendar-2", connectorId: "gcalendar", label: "Work", identity: "work@example.com", status: "connected" },
      ],
      tokenForAccount: async (id) => (id === "gcalendar" ? "token-home" : "token-work"),
    }, window, fetchImpl);

    expect(seenTokens).toEqual(expect.arrayContaining(["Bearer token-home", "Bearer token-work"]));
    expect(snap.events).toHaveLength(2);
    expect(snap.events.map((event) => event.sourceId).sort()).toEqual(["gcalendar", "gcalendar-2"]);
  });

  it("follows Google nextPageToken so later events in the rail window are not dropped", async () => {
    const window = monthCalendarWindow(new Date("2026-12-15T12:00:00.000Z"));
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes("pageToken=page-2")) {
        return jsonResponse(true, 200, {
          items: [{
            id: "later",
            summary: "Today on Google",
            start: { dateTime: "2026-12-22T16:00:00.000Z" },
            end: { dateTime: "2026-12-22T16:30:00.000Z" },
          }],
        });
      }
      return jsonResponse(true, 200, {
        nextPageToken: "page-2",
        items: [{
          id: "early",
          summary: "Earlier in the window",
          start: { dateTime: "2026-12-01T16:00:00.000Z" },
          end: { dateTime: "2026-12-01T16:30:00.000Z" },
        }],
      });
    }) as unknown as typeof fetch;

    const result = await fetchGoogleCalendarResult("token", window, fetchImpl);
    expect(result.failure).toBeNull();
    expect(result.events.map((event) => event.title)).toEqual(["Earlier in the window", "Today on Google"]);
    expect(String((fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0]?.[0])).toContain("timeMax=");
    expect(String((fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0]?.[0])).toContain("calendars/primary/events");
  });

  it("makes the Google Calendar Test read the same primary-calendar window as the rail", async () => {
    const calls: string[] = [];
    const text = await callConnector({
      connectorId: "gcalendar",
      action: "test",
      input: "",
      token: "token-value",
      fetchImpl: async (url) => {
        calls.push(String(url));
        return jsonResponse(true, 200, {
          items: [{
            id: "g-1",
            summary: "Lender follow-up",
            start: { dateTime: "2026-12-22T14:00:00.000Z" },
            end: { dateTime: "2026-12-22T14:45:00.000Z" },
          }],
        }) as unknown as Response;
      },
    });
    expect(calls[0]).toContain("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    expect(calls[0]).toContain("timeMin=");
    expect(calls[0]).toContain("timeMax=");
    expect(calls[0]).toContain("singleEvents=true");
    expect(text).toContain("Read the primary calendar");
    expect(text).toContain("Lender follow-up");
    expect(text).not.toContain("token-value");
  });

  it("places Google all-day events on the local calendar day", () => {
    const previous = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      const day = new Date(2026, 11, 22);
      const event = {
        id: "google:gcalendar:all-day",
        title: "All-day hold",
        start: "2026-12-22",
        end: "2026-12-23",
        provider: "google" as const,
      };
      expect(new Date("2026-12-22").getDate()).toBe(21);
      expect(eventOccursOnDay(event, day)).toBe(true);
      expect(listEventsForView("month", day, day, [event])).toHaveLength(1);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});

describe("v0.16.10 Elevation session restore", () => {
  function fakeClient(handlers: {
    setSession: (tokens: { access_token: string; refresh_token: string }) => Promise<{ data: { session: unknown }; error: unknown }>;
    getSession: () => Promise<{ data: { session: unknown } }>;
    onAuthStateChange?: (cb: (event: string, session: unknown) => void) => void;
  }) {
    return {
      auth: {
        signInWithPassword: vi.fn(),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({ data: { currentLevel: "aal2", nextLevel: "aal2" } }),
          listFactors: vi.fn().mockResolvedValue({ data: { totp: [{ id: "factor-1", status: "verified" }] } }),
          challengeAndVerify: vi.fn(),
        },
        getSession: vi.fn(handlers.getSession),
        signOut: vi.fn().mockResolvedValue({}),
        setSession: vi.fn(handlers.setSession),
        onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
          handlers.onAuthStateChange?.(cb);
          return { data: { subscription: { unsubscribe() { /* no-op */ } } } };
        }),
      },
      from: vi.fn(() => ({ select: vi.fn(() => ({ limit: vi.fn().mockResolvedValue({ data: [], error: null }) })) })),
    };
  }

  function makeService(dir: string, client: ReturnType<typeof fakeClient>, cipher = memoryCipher()) {
    const service = new ElevationService(
      dir,
      cipher,
      () => ({ ...defaultElevationWorkspaceConfig(), supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "anon" }),
      host(),
    );
    (service as unknown as { buildClient: () => typeof client }).buildClient = () => client;
    (service as unknown as { client: typeof client }).client = client;
    (service as unknown as { resolveWorkspaceLink: (id: string) => Promise<string | null> }).resolveWorkspaceLink = async () => "ws-1";
    return service;
  }

  it("saves rotated tokens and restores them in a new service instance", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elev-rotate-"));
    const cipher = memoryCipher();
    const store = new ElevationSessionStore(dir, cipher);
    let current = {
      access_token: "access-old",
      refresh_token: "refresh-old",
      user: { id: "user-1", email: "advisor@example.com" },
    };
    const first = fakeClient({
      setSession: async () => {
        current = { access_token: "access-new", refresh_token: "refresh-new", user: current.user };
        return { data: { session: current }, error: null };
      },
      getSession: async () => ({ data: { session: current } }),
    });
    const service = makeService(dir, first, cipher);
    store.write({
      access_token: "access-old",
      refresh_token: "refresh-old",
      user: { id: "user-1", email: "advisor@example.com" },
      aal: "aal2",
    });
    await (service as unknown as { restoreSession: () => Promise<void> }).restoreSession();
    await service.authStatus();
    const saved = new ElevationSessionStore(dir, cipher).read();
    expect(saved?.refresh_token).toBe("refresh-new");
    expect(saved?.access_token).toBe("access-new");
    const raw = readFileSync(path.join(dir, "elevation", "session.bin"), "utf8");
    expect(raw.includes("refresh-new")).toBe(false);

    let restoredWith = "";
    const second = fakeClient({
      setSession: async (tokens) => {
        restoredWith = tokens.refresh_token;
        current = { access_token: "access-newer", refresh_token: "refresh-newer", user: current.user };
        return { data: { session: current }, error: null };
      },
      getSession: async () => ({ data: { session: current } }),
    });
    const next = makeService(dir, second, cipher);
    await (next as unknown as { restoreSession: () => Promise<void> }).restoreSession();
    const status = await next.authStatus();
    expect(restoredWith).toBe("refresh-new");
    expect(status.signedIn).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps the saved session after a transient restore failure", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elev-transient-"));
    const cipher = memoryCipher();
    const client = fakeClient({
      setSession: async () => ({
        data: { session: null },
        error: { name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 },
      }),
      getSession: async () => ({ data: { session: null } }),
    });
    const service = makeService(dir, client, cipher);
    new ElevationSessionStore(dir, cipher).write({
      access_token: "access",
      refresh_token: "refresh",
      user: { id: "user-1", email: "advisor@example.com" },
      aal: "aal2",
    });
    await (service as unknown as { restoreSession: () => Promise<void> }).restoreSession();
    const status = await service.authStatus();
    expect(new ElevationSessionStore(dir, cipher).read()?.refresh_token).toBe("refresh");
    expect(status.signedIn).toBe(true);
    expect(classifyElevationRestoreError({ name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 })).toBe("transient");
    rmSync(dir, { recursive: true, force: true });
  });

  it("clears the saved session after a definitive auth rejection", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elev-reject-"));
    const cipher = memoryCipher();
    const client = fakeClient({
      setSession: async () => ({
        data: { session: null },
        error: { name: "AuthApiError", message: "Invalid Refresh Token", status: 400, code: "refresh_token_not_found" },
      }),
      getSession: async () => ({ data: { session: null } }),
    });
    const service = makeService(dir, client, cipher);
    new ElevationSessionStore(dir, cipher).write({
      access_token: "access",
      refresh_token: "refresh",
      user: { id: "user-1", email: "advisor@example.com" },
      aal: "aal2",
    });
    await (service as unknown as { restoreSession: () => Promise<void> }).restoreSession();
    const status = await service.authStatus();
    expect(new ElevationSessionStore(dir, cipher).read()).toBeNull();
    expect(status.signedIn).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it("clears the saved session on explicit sign out", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elev-signout-"));
    const cipher = memoryCipher();
    const session = {
      access_token: "access",
      refresh_token: "refresh",
      user: { id: "user-1", email: "advisor@example.com" },
    };
    const client = fakeClient({
      setSession: async () => ({ data: { session }, error: null }),
      getSession: async () => ({ data: { session } }),
    });
    const service = makeService(dir, client, cipher);
    new ElevationSessionStore(dir, cipher).write({
      access_token: "access",
      refresh_token: "refresh",
      user: { id: "user-1", email: "advisor@example.com" },
      aal: "aal2",
    });
    await (service as unknown as { restoreSession: () => Promise<void> }).restoreSession();
    await service.authStatus();
    await service.signOut();
    expect(new ElevationSessionStore(dir, cipher).read()).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });
});
