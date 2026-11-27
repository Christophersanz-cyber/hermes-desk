import { revokeLaptopResponse } from "../../../../lib/phone-api";
import { getRuntime } from "../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return revokeLaptopResponse(getRuntime(), request);
}
