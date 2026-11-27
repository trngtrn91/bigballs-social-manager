import type { NextRequest } from "next/server";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { queueService } from "@/server/services/queueService";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const result = await queueService.listQueues(actor, id);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
