export function plainError(reason: unknown, fallback: string): string {
  const raw = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "";
  const cleaned = raw
    .replace(/^Error invoking remote method ['"][^'"]+['"]:\s*/i, "")
    .replace(/^Error:\s*/, "")
    .trim();
  return cleaned || fallback;
}
