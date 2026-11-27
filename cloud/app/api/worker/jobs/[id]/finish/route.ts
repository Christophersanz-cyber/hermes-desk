import { getRuntime } from "../../../../../../lib/runtime";
import { finishJobResponse } from "../../../../../../lib/worker-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  return finishJobResponse(getRuntime(), request, id);
}
