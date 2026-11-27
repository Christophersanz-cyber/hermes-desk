import { configResponse } from "../../../lib/phone-api";
import { getRuntime } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(): Promise<Response> {
  return configResponse(getRuntime());
}
