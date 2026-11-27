import { chatResponse } from "../../../lib/phone-api";
import { getRuntime } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function POST(request: Request): Promise<Response> {
  return chatResponse(getRuntime(), request);
}
