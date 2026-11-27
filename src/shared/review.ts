export type ReviewStep = {
  name: string;
  action: string;
  input: string;
};

export function reviewLines(text: string): { ask: string[]; allow: string[] } {
  const ask: string[] = [];
  const allow: string[] = [];
  for (const line of text.split("\n").map((item) => item.trim()).filter(Boolean)) {
    if (/^allow\b/i.test(line)) allow.push(line.replace(/^allow\b[:\s]*/i, "").trim());
    else ask.push(line.replace(/^ask\b[:\s]*/i, "").trim());
  }
  return { ask: ask.filter(Boolean), allow: allow.filter(Boolean) };
}

function commandText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function reviewDecision(rules: string, step: ReviewStep): "allow" | "ask" | "default" {
  const command = commandText(step.input) || commandText(step.action) || commandText(step.name);
  let allowed = false;
  for (const line of rules.split("\n").map((item) => item.trim()).filter(Boolean)) {
    const allow = /^allow\b/i.test(line);
    const body = commandText(line.replace(/^(allow|ask)\b[:\s]*/i, ""));
    if (!body || !command) continue;
    if (!allow) {
      if (command === body || command.includes(body)) return "ask";
      continue;
    }
    if (command === body) allowed = true;
  }
  return allowed ? "allow" : "default";
}
