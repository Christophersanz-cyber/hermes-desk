import { getRuntime } from "../../../../lib/runtime";
import { heartbeatResponse } from "../../../../lib/worker-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return heartbeatResponse(getRuntime(), request);
}
