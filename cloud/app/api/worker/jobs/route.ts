import { getRuntime } from "../../../../lib/runtime";
import { pollJobsResponse } from "../../../../lib/worker-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export function GET(request: Request): Promise<Response> {
  return pollJobsResponse(getRuntime(), request);
}
