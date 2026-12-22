import type { BrainId } from "../shared/brain";
import { parsePlan, routeRequest, mayRun, summarizeInput, type PlanStep } from "../shared/planner";
import type { RegistryTool } from "../shared/registry";
import { redact } from "./redact";

export type BrainReply = { ok: true; text: string; model: string } | { ok: false; error: string; stop?: boolean };

export type StepView = {
  tool: string;
  input: string;
  result: string;
  state: "running" | "done" | "denied";
};

export async function orchestrate(options: {
  text: string;
  memory: string;
  tools: RegistryTool[];
  order: BrainId[];
  ask: (brain: BrainId, prompt: string, purpose?: "plan" | "summary") => Promise<BrainReply>;
  invoke: (step: PlanStep) => Promise<string>;
  approve: (step: PlanStep) => Promise<boolean>;
  requiresAsk?: (step: PlanStep) => boolean;
  onStep: (step: StepView) => void;
  onBackground: (step: PlanStep) => void;
}): Promise<{ text: string; model: string }> {
  const catalog = options.tools.filter((tool) => tool.enabled && tool.runnable);
  const plannerPrompt = [
    "You are Elevate OS, the orchestrator. Choose tools from this list and return JSON only.",
    "Shape: {\"steps\":[{\"tool\":\"id\",\"action\":\"search|read|labels|draft|send|list|free|create|ask|edit|deploy|delete|push|library|generate|film|progress|cast|interrupt|clear\",\"input\":\"short task\"}],\"direct\":\"\"}",
    "For imagine, use library, generate, film, progress, cast, interrupt, or clear. film runs in Tasks. cast lists card names. interrupt stops one job and is not risky. clear empties the queue and is risk delete. Imagine results stay as job id, status, and the file path. Do not ask for image bytes.",
    "When gmail is in the list, use it for inbox and Gmail asks: search, read, labels, draft, or send. send waits for Approve. Same for outlook. Use gcalendar or outlook-calendar for calendar. Use gdrive or onedrive for files.",
    "For coding jobs that edit a repo or files, use t3 when it is listed; otherwise use claude, codex or cursor.",
    "Use direct when you can answer with no tool. Do not invent tool results. Do not call xAI.",
    `Memory: ${options.memory || "none"}`,
    `Tools: ${catalog.map((tool) => `${tool.id} (${tool.kind}, ${tool.invoke}, risks ${tool.risks.join(",") || "none"})`).join("; ")}`,
    `User: ${options.text}`,
  ].join("\n");
  let planText = "";
  let model = "";
  for (const brain of options.order) {
    const reply = await options.ask(brain, plannerPrompt, "plan");
    if (!reply.ok && reply.stop) throw new Error(reply.error);
    if (reply.ok && reply.text.trim()) {
      planText = reply.text;
      model = reply.model;
      break;
    }
  }
  const parsed = planText ? parsePlan(planText, catalog) : null;
  const routed = routeRequest(options.text, catalog);
  if (!parsed && !routed.steps.length && planText.trim()) {
    return { text: redact(planText), model };
  }
  const plan = parsed || routed;
  if (!plan.steps.length && plan.direct) {
    return { text: redact(plan.direct), model };
  }
  const notes: string[] = [];
  for (const step of plan.steps) {
    const input = summarizeInput(step.input);
    const mustAsk = options.requiresAsk?.(step) === true;
    if (!mayRun(step, false) || mustAsk) {
      options.onStep({ tool: step.name, input, result: "Waiting for approval.", state: "running" });
      const approved = await options.approve(step);
      if (!mayRun(step, approved) || (mustAsk && !approved)) {
        options.onStep({ tool: step.name, input, result: "Denied. This step did not run.", state: "denied" });
        notes.push(`${step.name}: denied`);
        continue;
      }
    }
    if (step.background) {
      options.onBackground(step);
      options.onStep({ tool: step.name, input, result: "Running in Tasks.", state: "running" });
      notes.push(`${step.name}: started in Tasks`);
      continue;
    }
    const result = redact(await options.invoke(step));
    options.onStep({ tool: step.name, input, result, state: "done" });
    notes.push(`${step.name}: ${result}`);
  }
  if (!notes.length && plan.direct) return { text: redact(plan.direct), model };
  const summaryPrompt = [
    "Write the final answer for the user.",
    "Use only the step results below. If a step was denied or is still running, say that. Do not invent results.",
    `User: ${options.text}`,
    notes.join("\n") || "No steps ran.",
  ].join("\n");
  for (const brain of options.order) {
    const reply = await options.ask(brain, summaryPrompt, "summary");
    if (!reply.ok && reply.stop) throw new Error(reply.error);
    if (reply.ok && reply.text.trim()) return { text: redact(reply.text), model: reply.model };
  }
  return { text: redact(notes.join("\n") || plan.direct || "No tool returned a result."), model };
}
