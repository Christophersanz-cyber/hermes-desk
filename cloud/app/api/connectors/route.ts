import { connectorsResponse } from "../../../lib/phone-api";
import { getRuntime } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return connectorsResponse(getRuntime(), request);
}
