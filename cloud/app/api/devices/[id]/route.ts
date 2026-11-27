import { revokeDeviceResponse } from "../../../../lib/phone-api";
import { getRuntime } from "../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  return revokeDeviceResponse(getRuntime(), request, id);
}
