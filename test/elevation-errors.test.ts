import { describe, expect, it } from "vitest";
import { isMissingTableError, isOfflineError, missingTableName, toElevationDataErr } from "../src/elevation/errors";
import { wrapElevation } from "../src/elevation/data";

describe("elevation error handling", () => {
  it("detects missing-table and offline failures", () => {
    expect(isMissingTableError({ message: "PGRST205 could not find the table public.deals" })).toBe(true);
    expect(isOfflineError(new Error("fetch failed"))).toBe(true);
  });

  it("returns retryable signed-out and missing-table states", async () => {
    expect(toElevationDataErr(new Error("x"), true)).toMatchObject({ ok: false, code: "signed-out", retryable: false });
    const missing = { message: "PGRST205 Could not find the table 'public.portal_uploads' in the schema cache" };
    expect(toElevationDataErr(missing)).toMatchObject({ ok: false, code: "missing-table", retryable: true });
    expect(missingTableName(missing)).toBe("portal_uploads");
    expect(toElevationDataErr(missing).message).toContain("portal_uploads");
    const result = await wrapElevation(async () => { throw new Error("signed out"); });
    expect(result).toMatchObject({ ok: false, code: "signed-out" });
  });
});