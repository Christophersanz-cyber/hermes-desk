import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";
import { Companion } from "../src/main/mobile-server";

const idle: Runner = { async run() { return { code: 0, stdout: "", stderr: "" }; } };

let nextPort = Math.floor(Math.random() * 1000);

export type TestNode = { root: string; dataDir: string; hermesHome: string; desk: ReturnType<typeof createDesk>; companion: Companion; base: string };

/** A real desk and a real Companion on temp folders, as the laptop or the backup computer would run them. */
export async function startNode(label: string): Promise<TestNode> {
  const root = mkdtempSync(path.join(tmpdir(), `mybot-${label}-`));
  const dataDir = path.join(root, "data");
  const hermesHome = path.join(root, "hermes");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(path.join(hermesHome, "profiles"), { recursive: true });
  // A port of its own per node, so a pooled keep-alive socket from an earlier node is never reused.
  nextPort += 7;
  writeFileSync(path.join(dataDir, "mobile.json"), JSON.stringify({ schema: 1, enabled: false, port: 30_000 + ((process.pid + nextPort) % 20_000), devices: [] }));
  const desk = createDesk({ dataDir, env: { HERMES_HOME: hermesHome }, runner: idle });
  const companion = new Companion({ dataDir, staticDir: path.resolve("mobile"), version: "0.15.2", accountName: () => label, tools: () => [], desk });
  await companion.setEnabled(true);
  const base = `http://127.0.0.1:${companion.status().port}`;
  return { root, dataDir, hermesHome, desk, companion, base };
}

export async function pairingCode(node: TestNode): Promise<string> {
  await node.companion.openPairing(`${node.base}/`);
  return new URL(node.companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
}

export async function pairToken(node: TestNode): Promise<string> {
  const code = await pairingCode(node);
  const response = await fetch(`${node.base}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "Laptop sync" }) });
  return String((await response.json() as { token?: string }).token ?? "");
}

export function addBot(hermesHome: string, slug: string, files: Record<string, string>): void {
  const dir = path.join(hermesHome, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
}
