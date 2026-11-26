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

export function reviewDecision(rules: string, step: ReviewStep): "allow" | "ask" | "default" {
  const hay = `${step.name}\n${step.action}\n${step.input}`.toLowerCase();
  let allowed = false;
  for (const line of rules.split("\n").map((item) => item.trim()).filter(Boolean)) {
    const allow = /^allow\b/i.test(line);
    const body = line.replace(/^(allow|ask)\b[:\s]*/i, "").trim().toLowerCase();
    if (!body || !hay.includes(body)) continue;
    if (!allow) return "ask";
    allowed = true;
  }
  return allowed ? "allow" : "default";
}
