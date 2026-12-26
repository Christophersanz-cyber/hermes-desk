import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("Android workspace section swipe", () => {
  it("enables swipe only on the Android engagement workspace and leaves desktop navigation unchanged", () => {
    const android = readFileSync(path.join(root, "android/app/src/main/java/app/mybot/android/ui/ElevationScreens.kt"), "utf8");
    const swipe = readFileSync(path.join(root, "android/app/src/main/java/app/mybot/android/ui/ElevationSectionSwipe.kt"), "utf8");
    const desktop = readFileSync(path.join(root, "src/renderer/components/ElevationWorkspace.tsx"), "utf8");
    const room = readFileSync(path.join(root, "src/renderer/components/ElevationEngagementRoom.tsx"), "utf8");
    const nav = readFileSync(path.join(root, "src/renderer/elevation-nav.ts"), "utf8");

    expect(android).toContain("elevationSectionSwipe");
    expect(android).toContain("Overview, Checklist, Documents, Questions, Approvals, Halo");
    expect(swipe).toContain("ElevationSwipeNav.Next");
    expect(swipe).toContain("startX <= edgePx");
    expect(swipe).toContain("startedOnBlocked");
    expect(desktop).not.toContain("elevationSectionSwipe");
    expect(desktop).not.toContain("onTouchStart");
    expect(room).not.toContain("elevationSectionSwipe");
    expect(nav).toContain('label: "Home"');
    expect(nav).toContain('label: "Workbook & Halo"');
  });
});
