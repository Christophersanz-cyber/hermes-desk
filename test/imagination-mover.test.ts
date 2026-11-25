import { mkdtempSync, readFileSync, symlinkSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { moveStagedFiles, stageHubInputs } from "../src/main/imagination-mover";

function tree(): { staging: string; hub: string; outside: string } {
  const root = mkdtempSync(path.join(tmpdir(), "yi-move-"));
  const staging = path.join(root, "staging");
  const hub = path.join(root, "hub");
  const outside = path.join(root, "outside");
  mkdirSync(path.join(staging, "output"), { recursive: true });
  mkdirSync(path.join(hub, "input"), { recursive: true });
  mkdirSync(outside, { recursive: true });
  return { staging, hub, outside };
}

describe("imagination mover", () => {
  it("copies a finished file, checks the hash, then deletes only the staged copy", () => {
    const { staging, hub } = tree();
    const source = path.join(staging, "output", "iris.png");
    writeFileSync(source, "iris-bytes");
    const report = moveStagedFiles(staging, hub, true);
    const dest = path.join(hub, "output", "iris.png");
    expect(report.moved).toEqual([path.join("output", "iris.png")]);
    expect(readFileSync(dest, "utf8")).toBe("iris-bytes");
    expect(existsSync(source)).toBe(false);
  });

  it("keeps the staged file when the hub copy does not match", () => {
    const { staging, hub } = tree();
    const source = path.join(staging, "output", "iris.png");
    writeFileSync(source, "iris-bytes");
    const report = moveStagedFiles(staging, hub, true, {
      copy: (_from, to) => writeFileSync(to, "different"),
    });
    expect(report.moved).toEqual([]);
    expect(report.kept).toContain(path.join("output", "iris.png"));
    expect(existsSync(source)).toBe(true);
    expect(existsSync(path.join(hub, "output", "iris.png"))).toBe(false);
  });

  it("waits in staging when the hub is offline and does not delete", () => {
    const { staging, hub } = tree();
    const source = path.join(staging, "output", "iris.png");
    writeFileSync(source, "iris-bytes");
    const report = moveStagedFiles(staging, hub, false);
    expect(report.waiting).toEqual([path.join("output", "iris.png")]);
    expect(existsSync(source)).toBe(true);
    expect(existsSync(path.join(hub, "output", "iris.png"))).toBe(false);
  });

  it("does not delete a file outside the staging folder", () => {
    const { staging, hub, outside } = tree();
    const kept = path.join(outside, "keep.png");
    writeFileSync(kept, "keep");
    writeFileSync(path.join(staging, "output", "link.png"), "staged");
    symlinkSync(kept, path.join(staging, "output", "outside.png"));
    moveStagedFiles(staging, hub, true);
    expect(existsSync(kept)).toBe(true);
    expect(readFileSync(kept, "utf8")).toBe("keep");
    expect(existsSync(path.join(staging, "output", "outside.png"))).toBe(true);
  });

  it("copies a needed input into staging and leaves the hub original", () => {
    const { staging, hub } = tree();
    writeFileSync(path.join(hub, "input", "ref.png"), "reference");
    const report = stageHubInputs(staging, hub, ["ref.png", "../keep.png", "missing.png"], true);
    expect(report.staged).toEqual(["ref.png"]);
    expect(report.missing).toEqual(["../keep.png", "missing.png"]);
    expect(readFileSync(path.join(staging, "input", "ref.png"), "utf8")).toBe("reference");
    expect(readFileSync(path.join(hub, "input", "ref.png"), "utf8")).toBe("reference");
    expect(existsSync(path.join(staging, "keep.png"))).toBe(false);
  });

  it("keeps the same subfolder and leaves staged inputs in place", () => {
    const { staging, hub } = tree();
    const source = path.join(staging, "output", "clips", "iris.png");
    mkdirSync(path.dirname(source), { recursive: true });
    mkdirSync(path.join(staging, "input"), { recursive: true });
    writeFileSync(source, "clip");
    writeFileSync(path.join(staging, "input", "ref.png"), "reference");
    const report = moveStagedFiles(staging, hub, true);
    expect(report.moved).toEqual([path.join("output", "clips", "iris.png")]);
    expect(readFileSync(path.join(hub, "output", "clips", "iris.png"), "utf8")).toBe("clip");
    expect(existsSync(source)).toBe(false);
    expect(existsSync(path.join(staging, "input", "ref.png"))).toBe(true);
    expect(existsSync(path.join(hub, "input", "ref.png"))).toBe(false);
  });

  it("retries a waiting file once the hub is back", () => {
    const { staging, hub } = tree();
    const source = path.join(staging, "output", "iris.png");
    writeFileSync(source, "iris-bytes");
    expect(moveStagedFiles(staging, hub, false).waiting).toHaveLength(1);
    const again = moveStagedFiles(staging, hub, true);
    expect(again.moved).toEqual([path.join("output", "iris.png")]);
    expect(existsSync(source)).toBe(false);
    expect(readFileSync(path.join(hub, "output", "iris.png"), "utf8")).toBe("iris-bytes");
  });
});