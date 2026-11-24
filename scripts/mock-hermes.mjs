#!/usr/bin/env node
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
if (args[0] === "usage") {
  process.stderr.write("Hermes did not report usage.\n");
  process.exit(2);
}
process.stdout.write("\n");
process.exit(0);
