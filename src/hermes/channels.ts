import { readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./atomic";
import type { Cipher } from "./secret-box";
import type { ChannelView } from "../shared/types";

type Saved = { slack?: string; teams?: string };

const EMAIL: ChannelView = {
  id: "email",
  name: "Email",
  state: "not-connected",
  detail: "No email channel is signed in. Gmail and Outlook stay on Connectors.",
};

function filePath(dataDir: string): string {
  return path.join(dataDir, "channel-secrets.json");
}

function readSaved(dataDir: string): Saved {
  try {
    const parsed = JSON.parse(readFileSync(filePath(dataDir), "utf8")) as Saved;
    return {
      slack: typeof parsed.slack === "string" ? parsed.slack : undefined,
      teams: typeof parsed.teams === "string" ? parsed.teams : undefined,
    };
  } catch {
    return {};
  }
}

export function channelTokenSaved(dataDir: string, id: "slack" | "teams"): boolean {
  const saved = readSaved(dataDir);
  return Boolean(saved[id]);
}

export function saveChannelToken(dataDir: string, cipher: Cipher, id: "slack" | "teams", token: string): void {
  const clean = token.trim();
  if (!clean || clean.length > 4000) throw new Error("That token was not saved.");
  const saved = readSaved(dataDir);
  saved[id] = cipher.encrypt(clean);
  atomicWrite(filePath(dataDir), JSON.stringify(saved));
}

export function clearChannelToken(dataDir: string, id: "slack" | "teams"): void {
  const saved = readSaved(dataDir);
  delete saved[id];
  atomicWrite(filePath(dataDir), JSON.stringify(saved));
}

export function readChannelToken(dataDir: string, cipher: Cipher, id: "slack" | "teams"): string {
  const sealed = readSaved(dataDir)[id];
  if (!sealed) return "";
  try {
    return cipher.decrypt(sealed);
  } catch {
    return "";
  }
}

export async function probeSlack(token: string, fetchImpl: typeof fetch): Promise<boolean> {
  if (!token) return false;
  try {
    const response = await fetchImpl("https://slack.com/api/auth.test", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json() as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  }
}

export async function probeTeams(token: string, fetchImpl: typeof fetch): Promise<boolean> {
  if (!token) return false;
  try {
    const response = await fetchImpl("https://graph.microsoft.com/v1.0/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function channelViews(
  dataDir: string,
  cipher: Cipher | null,
  fetchImpl: typeof fetch,
): Promise<ChannelView[]> {
  const slackToken = cipher ? readChannelToken(dataDir, cipher, "slack") : "";
  const teamsToken = cipher ? readChannelToken(dataDir, cipher, "teams") : "";
  const slackOk = await probeSlack(slackToken, fetchImpl);
  const teamsOk = await probeTeams(teamsToken, fetchImpl);
  const slackSaved = channelTokenSaved(dataDir, "slack");
  const teamsSaved = channelTokenSaved(dataDir, "teams");
  return [
    {
      id: "slack",
      name: "Slack",
      state: slackOk ? "connected" : "not-connected",
      detail: slackOk ? "Signed in to Slack." : slackSaved ? "The Slack token was not accepted." : "No Slack workspace is signed in.",
    },
    {
      id: "teams",
      name: "Microsoft Teams",
      state: teamsOk ? "connected" : "not-connected",
      detail: teamsOk ? "Signed in to Microsoft Teams." : teamsSaved ? "The Teams token was not accepted." : "No Teams tenant is signed in.",
    },
    EMAIL,
  ];
}
