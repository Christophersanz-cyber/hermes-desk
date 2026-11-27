export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

export function jsonError(status: number, error: string): Response {
  return json({ error }, status);
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

export async function readJson(request: Request, limit = 80_000): Promise<Record<string, unknown> | Response> {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return jsonError(400, "My Bot could not read that.");
  }
  if (Buffer.byteLength(raw) > limit) return jsonError(413, "That update is too large.");
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonError(400, "My Bot could not read that.");
    }
    return parsed as Record<string, unknown>;
  } catch {
    return jsonError(400, "My Bot could not read that.");
  }
}
