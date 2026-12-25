import { afterEach, describe, expect, it } from "vitest";
import {
  demoArchiveEngagement,
  demoCreateEngagement,
  demoDeleteEngagement,
  demoGetEngagement,
  demoListEngagements,
  demoRestoreEngagement,
  resetDemoStore,
} from "../src/elevation/demo-store";
import { engagementDeleteReady } from "../src/renderer/components/ElevationDeleteModal";
import { rowIsArchived } from "../src/elevation/engagement-lifecycle";

afterEach(() => {
  resetDemoStore();
});

describe("engagement archive and delete", () => {
  it("archives an engagement out of the Active list and restores it", () => {
    const created = demoCreateEngagement({ name: "Harborlight Manufacturing LLC", side: "sell" });
    expect(demoListEngagements("", "active").some((row) => row.id === created.id)).toBe(true);
    demoArchiveEngagement(created.id);
    expect(demoListEngagements("", "active").some((row) => row.id === created.id)).toBe(false);
    expect(demoListEngagements("", "archived").some((row) => row.id === created.id)).toBe(true);
    expect(demoGetEngagement(created.id)?.archived).toBe(true);
    demoRestoreEngagement(created.id);
    expect(demoListEngagements("", "active").some((row) => row.id === created.id)).toBe(true);
  });

  it("requires the exact engagement name before delete", () => {
    const created = demoCreateEngagement({ name: "Harborlight Manufacturing LLC" });
    expect(engagementDeleteReady("Harborlight", created.name)).toBe(false);
    expect(engagementDeleteReady("Harborlight Manufacturing LLC", created.name)).toBe(true);
    expect(() => demoDeleteEngagement(created.id, "Harborlight")).toThrow(/exact engagement name/);
    demoDeleteEngagement(created.id, "Harborlight Manufacturing LLC");
    expect(demoGetEngagement(created.id)).toBeNull();
  });

  it("treats archived_at or status archived as archived", () => {
    expect(rowIsArchived({ archived_at: "2026-12-25T00:00:00.000Z" })).toBe(true);
    expect(rowIsArchived({ status: "archived" })).toBe(true);
    expect(rowIsArchived({ stage: "Archived" })).toBe(true);
    expect(rowIsArchived({ stage: "Intake", status: "active" })).toBe(false);
  });
});
