import { redact } from "../hermes/redact";
import { connectorById } from "./connectors";
import type { RegistryTool, Risk } from "./registry";
import { namedCoder, t3FollowUp, t3ThreadOpen, wantsT3 } from "./t3";

export type PlanStep = {
  id: string;
  toolId: string;
  name: string;
  action: string;
  input: string;
  risky: boolean;
  risk: Risk | null;
  background: boolean;
};

export type Plan = {
  steps: PlanStep[];
  direct: string;
};

const RISK_WORDS: { risk: Risk; pattern: RegExp }[] = [
  { risk: "delete", pattern: /\b(delete|remove|erase|drop)\b/i },
  { risk: "push", pattern: /\bgit push\b|\bpush (the |this )?(commit|branch|repo)/i },
  { risk: "deploy", pattern: /\b(deploy|ship to production|publish the site)\b/i },
  { risk: "send", pattern: /\b(send|email|e-mail|mail|post|tweet)\b/i },
  { risk: "spend", pattern: /\b(spend|buy|purchase|pay|upgrade the plan)\b/i },
];

export function riskIn(text: string, tool: RegistryTool | undefined): Risk | null {
  for (const item of RISK_WORDS) {
    if (item.pattern.test(text) && (!tool || tool.risks.includes(item.risk) || item.risk === "delete" || item.risk === "push")) {
      if (tool && !tool.risks.includes(item.risk) && item.risk !== "delete" && item.risk !== "push") continue;
      return item.risk;
    }
  }
  return null;
}

export function summarizeInput(value: string): string {
  const clean = redact(value).replace(/\s+/g, " ").trim();
  return clean.length > 240 ? `${clean.slice(0, 237)}...` : clean;
}

export function mayRun(step: PlanStep, approved: boolean): boolean {
  if (step.risk === "delete") return approved;
  if (step.risky) return approved;
  return true;
}

function backgroundFor(tool: RegistryTool, action: string): boolean {
  if (tool.id === "imagine") return action === "film";
  if (!tool.runnable || tool.invoke === "webview" || tool.invoke === "hermes") return false;
  if (action === "delete" || action === "push" || action === "send" || action === "deploy") return false;
  return tool.kind === "code" || tool.kind === "task" || tool.kind === "deploy";
}

const READ_ACTIONS = new Set([
  "search", "read", "list", "labels", "test", "free", "ask", "repos", "issues", "pulls",
  "projects", "deployments", "domains", "download", "draft",
]);

function stepFor(tool: RegistryTool, action: string, input: string, index: number): PlanStep {
  const act = tool.id === "imagine" && (action === "delete" || action === "remove") ? "interrupt" : action;
  const imagineClear = tool.id === "imagine" && act === "clear";
  const imagineInterrupt = tool.id === "imagine" && act === "interrupt";
  const sendAct = (act === "send" || act === "create") && tool.risks.includes("send");
  const risk = imagineClear
    ? "delete"
    : imagineInterrupt
      ? null
      : sendAct
        ? "send"
        : READ_ACTIONS.has(act)
          ? (riskIn(`${act} ${input}`, tool) === "delete" ? "delete" : null)
          : (riskIn(`${act} ${input}`, tool) ?? (tool.risks.includes(act as Risk) ? act as Risk : null));
  return {
    id: `step-${index + 1}`,
    toolId: tool.id,
    name: tool.name,
    action: act,
    input,
    risky: risk !== null,
    risk,
    background: risk === null && backgroundFor(tool, act),
  };
}

export function parsePlan(text: string, tools: readonly RegistryTool[]): Plan | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let body: unknown;
  try {
    body = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!body || typeof body !== "object") return null;
  const record = body as { steps?: unknown; direct?: unknown };
  const direct = typeof record.direct === "string" ? record.direct.trim().slice(0, 4000) : "";
  if (!Array.isArray(record.steps)) return direct ? { steps: [], direct } : null;
  const enabled = new Map(tools.filter((tool) => tool.enabled && tool.runnable).map((tool) => [tool.id, tool]));
  const steps: PlanStep[] = [];
  for (const item of record.steps.slice(0, 6)) {
    if (!item || typeof item !== "object") continue;
    const row = item as { tool?: unknown; action?: unknown; input?: unknown };
    const tool = typeof row.tool === "string" ? enabled.get(row.tool) : undefined;
    const input = typeof row.input === "string" ? row.input.trim().slice(0, 2000) : "";
    const action = typeof row.action === "string" && row.action.trim() ? row.action.trim().slice(0, 40) : "ask";
    if (!tool || !input) continue;
    steps.push(stepFor(tool, action, input, steps.length));
  }
  return { steps, direct };
}

function mailAction(text: string): string {
  if (/\b(send|mail it|email it)\b/i.test(text)) return "send";
  if (/\bdraft\b/i.test(text)) return "draft";
  if (/\b(label|folder)\b/i.test(text)) return "labels";
  if (/\b(thread|read)\b/i.test(text)) return "read";
  return "search";
}

function calendarAction(text: string): string {
  if (/\b(create|schedule|add)\b/i.test(text) && /\bevent\b/i.test(text)) return "send";
  if (/\bfree\b/i.test(text)) return "free";
  return "list";
}

function driveAction(text: string): string {
  if (/\bupload\b/i.test(text)) return "upload";
  if (/\bdownload\b/i.test(text)) return "download";
  return "search";
}

function githubAction(text: string): string {
  if (/\bpull request\b/i.test(text)) return "pulls";
  if (/\bissue\b/i.test(text)) return "issues";
  return "repos";
}

function wants(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

export function routeRequest(text: string, tools: readonly RegistryTool[]): Plan {
  const enabled = tools.filter((tool) => tool.enabled && tool.runnable);
  const find = (id: string) => enabled.find((tool) => tool.id === id);
  const steps: PlanStep[] = [];
  const add = (tool: RegistryTool | undefined, action: string, input: string) => {
    if (!tool) return;
    steps.push(stepFor(tool, action, input, steps.length));
  };
  if (wants(text, /\b(search|look up|web)\b/i)) add(find("search"), "search", text);
  const handoff = Boolean(find("t3") && !namedCoder(text) && (wantsT3(text) || (t3ThreadOpen() && t3FollowUp(text))));
  if (handoff) add(find("t3"), "edit", text);
  if (!handoff && wants(text, /\b(claude|edit the repo|edit a repo|change the code)\b/i)) add(find("claude"), "edit", text);
  if (!handoff && wants(text, /\bcursor\b/i)) add(find("cursor"), "edit", text);
  if (!handoff && wants(text, /\bcodex\b/i)) add(find("codex"), "edit", text);
  if (wants(text, /\bchatgpt\b/i)) add(find("chatgpt"), "ask", text);
  if (find("gmail") && wants(text, /\b(gmail|google mail)\b/i)) add(find("gmail"), mailAction(text), text);
  else if (find("gmail") && wants(text, /\b(inbox|e-?mails?)\b/i) && !wants(text, /\boutlook\b/i)) add(find("gmail"), mailAction(text), text);
  if (find("gcalendar") && wants(text, /\b(google calendar|gcal)\b/i)) add(find("gcalendar"), calendarAction(text), text);
  else if (find("gcalendar") && wants(text, /\bcalendar\b/i) && !wants(text, /\boutlook\b/i)) add(find("gcalendar"), calendarAction(text), text);
  if (wants(text, /\bgoogle drive\b/i) || (find("gdrive") && wants(text, /\b(my drive|google drive)\b/i))) add(find("gdrive"), driveAction(text), text);
  if (wants(text, /\boutlook calendar\b/i)) add(find("outlook-calendar"), calendarAction(text), text);
  if (wants(text, /\boutlook\b/i)) add(find("outlook"), mailAction(text), text);
  if (wants(text, /\bonedrive\b/i)) add(find("onedrive"), driveAction(text), text);
  if (wants(text, /\bgithub\b/i)) add(find("github"), githubAction(text), text);
  if (wants(text, /\bagentmail\b/i)) add(find("agentmail"), "send", text);
  if (wants(text, /\bwix\b/i)) add(find("wix"), "ask", text);
  if (wants(text, /\btwitter\b|\bon x\b|\bx\.com\b/i)) add(find("x"), "ask", text);
  if (wants(text, /\bollama\b/i)) add(find("ollama"), "ask", text);
  if (wants(text, /\b(your imagination|comfyui|storyboard|generate an image|generate a video|make an image|make a video)\b/i)) {
    const action = /\b(storyboard|film clip|film job)\b/i.test(text)
      ? "film"
      : /\bclear the queue\b/i.test(text)
        ? "clear"
        : /\binterrupt\b/i.test(text) || (/\b(delete|remove)\b/i.test(text) && /\byour imagination\b/i.test(text))
          ? "interrupt"
          : /\b(list|show|who).{0,24}\bcast\b|\bcast cards\b/i.test(text)
            ? "cast"
            : /\blibrary\b/i.test(text)
              ? "library"
              : "generate";
    add(find("imagine"), action, text);
  }
  if (wants(text, /\bfront desk\b/i)) add(find("front-desk"), "ask", text);
  if (wants(text, /\bvercel\b|\bdeploy\b/i)) add(find("vercel"), "deploy", text);
  if (wants(text, /\bresend\b/i)) add(find("resend"), "send", text);
  else if (!find("gmail") && !find("outlook") && wants(text, /\bemail\b|\bsend (an |the )?mail\b/i)) add(find("resend") ?? find("mail"), "send", text);
  if (wants(text, /\bgit push\b/i)) add(find("claude") ?? find("cursor"), "push", text);
  if (wants(text, /\b(delete|remove)\b/i)) {
    const named = enabled.find((tool) => tool.id !== "imagine" && tool.risks.includes("delete") && text.toLowerCase().includes(tool.name.toLowerCase()));
    if (named) add(named, "delete", text);
  }
  return { steps, direct: steps.length ? "" : "" };
}

export function wantsConnector(text: string, tools: readonly RegistryTool[]): boolean {
  return routeRequest(text, tools).steps.some((step) => Boolean(connectorById(step.toolId)));
}

const TOOL_ALIASES = [
  /\b(?:e-?mails?|inbox|gmail|outlook|agentmail)\b/i,
  /\b(?:calendar|gcal)\b/i,
  /\b(?:onedrive|google drive|my drive)\b/i,
  /\bgithub\b/i,
  /\bvercel\b/i,
  /\bsupabase\b/i,
  /\bdeploy\b/i,
  /\b(?:imagine|comfyui|storyboard)\b/i,
  /\b(?:twitter|\bon x\b|x\.com)\b/i,
  /\bwix\b/i,
  /\bresend\b/i,
  /\b(?:claude|cursor|codex|chatgpt)\b/i,
  /\bcreate a bot\b/i,
  /\b(?:search the web|look up|web search)\b/i,
  /\b(?:skill|routine)\b/i,
  /\b(?:list|show|find|open|read)\b.{0,40}\b(?:files?|folders?|director(?:y|ies))\b/i,
  /\bollama\b/i,
  /\bfront desk\b/i,
  /\bgit push\b/i,
];

function mentionsName(text: string, name: string): boolean {
  const clean = name.trim();
  if (clean.length < 3) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

/**
 * True when a My Bot message should go through the planner.
 * A plain question returns false and is answered in one brain call.
 * `extra` holds routine match phrases so a routine still plans.
 */
export function needsPlanner(text: string, tools: readonly RegistryTool[], extra: readonly string[] = []): boolean {
  const enabled = tools.filter((tool) => tool.enabled && tool.runnable);
  if (routeRequest(text, enabled).steps.length > 0) return true;
  if (TOOL_ALIASES.some((pattern) => pattern.test(text))) return true;
  if (enabled.some((tool) => mentionsName(text, tool.name) || mentionsName(text, tool.id))) return true;
  const hay = text.toLowerCase();
  return extra.some((phrase) => {
    const needle = phrase.trim().toLowerCase();
    return needle.length > 0 && hay.includes(needle);
  });
}
