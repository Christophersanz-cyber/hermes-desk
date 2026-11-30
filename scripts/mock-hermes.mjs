#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const text = args.join(" ");

if (args.includes("--version") || args.includes("-V")) {
  process.stdout.write("Hermes Agent v0.23.1\n");
  process.exit(0);
}
if (args[0] === "status") {
  process.stdout.write("Model: nous-primary\nProviders: nous\n");
  process.exit(0);
}
if (text.includes("gateway") && text.includes("attach")) {
  process.stdout.write(`${JSON.stringify({
    state: "ready",
    url: "ws://127.0.0.1:9119/api/ws",
    protocol: "hermes-gateway-v1",
    protocols: ["hermes-gateway-v1"],
  })}\n`);
  process.exit(0);
}
if (text.includes("cron") && text.includes("list")) {
  process.stdout.write(`${JSON.stringify({
    jobs: [{ id: "brief1", name: "Weekday brief", schedule: "0 8 * * 1-5", paused: false, next_run: "2026-11-24T08:00:00Z" }],
  })}\n`);
  process.exit(0);
}
if (text.includes("cron") && text.includes("runs")) {
  process.stdout.write(`${JSON.stringify({ runs: [] })}\n`);
  process.exit(0);
}
if (args[0] === "profile" && args[1] === "create" && process.env.HERMES_HOME) {
  // Like `hermes profile create`: a new folder with the stock persona. Never touches an existing one.
  const slug = args[2];
  const dir = path.join(process.env.HERMES_HOME, "profiles", slug);
  if (existsSync(dir)) {
    process.stderr.write(`Profile ${slug} already exists.\n`);
    process.exit(1);
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SOUL.md"), "You are Hermes Agent, built by Nous Research.\n");
  writeFileSync(path.join(dir, "config.yaml"), "model:\n  provider: nous\n  default: nous-primary\n");
  process.stdout.write(`Created profile ${slug}.\n`);
  process.exit(0);
}
if (args[0] === "usage") {
  process.stderr.write("Hermes did not report usage.\n");
  process.exit(2);
}
process.stdout.write("\n");
process.exit(0);
