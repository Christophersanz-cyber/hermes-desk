const SECRET =
  /Bearer\s+\S+|hermes-gateway-ticket\.[^\s"',}]+|\b(?:sk|crsr|fk)-[A-Za-z0-9_-]{6,}|\bgh[pousr]_[A-Za-z0-9_]{8,}|\bgithub_pat_[A-Za-z0-9_]{8,}|eyJ[A-Za-z0-9_-]{20,}|API_SERVER_KEY=\S+|XAI_API_KEY=\S+|OPENAI_API_KEY=\S+|__HERMES_SESSION_TOKEN__="[^"]+"/gi;

export function redact(value: unknown): string {
  return String(value ?? "")
    .replace(SECRET, (match) => {
      if (match.toLowerCase().startsWith("bearer")) return "Bearer [redacted]";
      if (match.startsWith("hermes-gateway-ticket.")) return "hermes-gateway-ticket.[redacted]";
      if (match.includes("=")) return match.slice(0, match.indexOf("=") + 1) + "[redacted]";
      if (match.startsWith("__HERMES")) return "__HERMES_SESSION_TOKEN__=[redacted]";
      return "[redacted]";
    })
    .slice(0, 4000);
}

export function redactSecretsInLine(line: string): string {
  if (/api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|secret|password/i.test(line) && /=|:/.test(line)) {
    return "[redacted]";
  }
  return redact(line);
}
